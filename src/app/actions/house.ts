"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { daysBetween, isDay, longDay, rangeLabel, weekday } from "@/lib/dates";
import { actionContext, withMessage } from "@/lib/page";
import { logActivity } from "@/lib/settings";
import { acceptTrade, assignmentLabel, createTrade, declineTrade, getAssignment, spinTrade, type TradeKind } from "@/lib/trades";
import { pushToUser } from "@/lib/push";
import { canStillFix, castVote, createProposal } from "@/lib/votes";
import type { FormState } from "./auth";

const num = (fd: FormData, key: string) => Number(fd.get(key)) || 0;
const text = (fd: FormData, key: string, max = 200) => String(fd.get(key) ?? "").trim().slice(0, max);

// ---------- trades ----------

export async function requestTrade(fd: FormData) {
  const { user, today } = await actionContext({ role: "member" });
  const kind = String(fd.get("kind")) as TradeKind;
  if (!["swap", "cover", "spin"].includes(kind)) redirect("/week");
  const error = await db.tx((q) =>
    createTrade(q, kind, user.id, num(fd, "to_user"), num(fd, "assignment"), num(fd, "to_assignment") || null, today),
  );
  if (error) redirect(withMessage(`/a/${num(fd, "assignment")}`, error));
  redirect(withMessage("/trades", kind === "spin" ? "Challenge sent. If they say yes, the wheel decides." : "Request sent."));
}

export async function respondTrade(fd: FormData) {
  const { user, today } = await actionContext({ role: "member" });
  const tradeId = num(fd, "trade");
  if (fd.get("answer") === "yes") {
    const [t] = await db.query<{ kind: string }>("SELECT kind FROM trades WHERE id = $1", [tradeId]);
    const error = await db.tx((q) => acceptTrade(q, tradeId, user.id, today));
    if (error) redirect(withMessage("/trades", error));
    if (t?.kind === "spin") redirect(`/wheel/${tradeId}`);
    redirect(withMessage("/trades", "Done. The week is updated."));
  }
  await db.tx((q) => declineTrade(q, tradeId, user.id));
  refresh();
}

export async function spin(tradeId: number): Promise<{ loser: number } | { error: string }> {
  const { user, today } = await actionContext({ role: "member" });
  return db.tx((q) => spinTrade(q, tradeId, user.id, today));
}

// ---------- votes ----------

export async function proposeDayOff(_prev: FormState, fd: FormData): Promise<FormState> {
  const { user, today } = await actionContext({ role: "member" });
  const from = String(fd.get("from") ?? "");
  const to = String(fd.get("to") ?? "") || from;
  if (!isDay(from) || !isDay(to)) return { error: "Pick the first and last day." };
  if (from < today) return { error: "Days off can't be in the past." };
  if (to < from) return { error: "The last day is before the first." };
  if (daysBetween(from, to) > 30) return { error: "Keep it to a month at most." };
  const reason = text(fd, "reason");

  const result = await db.tx((q) =>
    createProposal(q, user.id, { kind: "day_off", from, to, reason }, `Day off · ${rangeLabel(from, to)}`, reason),
  );
  redirect(withMessage("/votes", result === "passed" ? "Passed. Enjoy the day off." : "Sent. Everyone has to say yes."));
}

export async function proposeAway(_prev: FormState, fd: FormData): Promise<FormState> {
  const { user, today } = await actionContext({ role: "member" });
  const from = String(fd.get("from") ?? "");
  const to = String(fd.get("to") ?? "") || from;
  if (!isDay(from) || !isDay(to)) return { error: "Pick the day you leave and the day you're back." };
  if (from < today) return { error: "That's already in the past." };
  if (to < from) return { error: "The last day is before the first." };
  if (daysBetween(from, to) > 60) return { error: "Keep it to two months at most." };
  const reason = text(fd, "reason");

  const result = await db.tx((q) =>
    createProposal(q, user.id, { kind: "away", userId: user.id, from, to, reason }, `${user.name} away · ${rangeLabel(from, to)}`, reason),
  );
  redirect(
    withMessage("/votes", result === "passed" ? "Approved. Your chores for those days went to the others." : "Sent. Once the others agree, your chores are handed out."),
  );
}

export async function proposeDayChange(_prev: FormState, fd: FormData): Promise<FormState> {
  const { user, today } = await actionContext({ role: "member" });
  const day = String(fd.get("day") ?? "");
  if (!isDay(day) || day < today) return { error: "That day has already passed." };

  const chores = await db.query<{ id: number; name: string; counts: number[] }>(
    "SELECT id, name, counts FROM chores WHERE active ORDER BY sort, id",
  );
  const overrides = new Map(
    (await db.query<{ chore_id: number; count: number }>("SELECT chore_id, count FROM day_overrides WHERE day = $1", [day])).map(
      (r) => [r.chore_id, r.count],
    ),
  );
  const weekdayIdx = weekday(day);

  const counts: Record<string, number> = {};
  const changes: string[] = [];
  for (const c of chores) {
    const raw = fd.get(`count_${c.id}`);
    if (raw === null) continue;
    const value = Math.max(0, Math.min(6, Math.floor(Number(raw) || 0)));
    const current = overrides.get(c.id) ?? c.counts[weekdayIdx] ?? 0;
    if (value !== current) {
      counts[c.id] = value;
      changes.push(`${c.name} ${current} → ${value}`);
    }
  }
  if (!changes.length) return { error: "Nothing changed yet. Use + and − to change the chores." };

  const reason = text(fd, "reason");
  const result = await db.tx((q) =>
    createProposal(
      q,
      user.id,
      { kind: "day_change", day, counts, awayUserId: null, note: reason },
      `${longDay(day)}: ${changes.join(", ")}`,
      reason,
    ),
  );
  redirect(withMessage("/votes", result === "passed" ? "Passed. The day is updated." : "Sent for a vote."));
}

/** "I did it, I just forgot to tick it": everyone else has to agree. */
export async function proposeMarkDone(fd: FormData) {
  const { user, today } = await actionContext({ role: "member" });
  const a = await getAssignment(db.query, num(fd, "assignment"));
  const back = `/a/${num(fd, "assignment")}`;
  if (!a || a.user_id !== user.id || a.status !== "missed") redirect(withMessage(back, "Only your own missed chores can be fixed."));
  const open = await db.query(
    "SELECT 1 FROM proposals WHERE status = 'open' AND kind = 'mark_done' AND (payload->>'assignmentId')::int = $1",
    [a.id],
  );
  if (open.length) redirect(withMessage(back, "There's already a vote for this one."));
  if (!canStillFix(a.day, today)) redirect(withMessage(back, "It's been more than 48 hours, so this one can't be changed."));

  const result = await db.tx((q) =>
    createProposal(
      q,
      user.id,
      { kind: "mark_done", assignmentId: a.id, userId: user.id },
      `${user.name} did ${assignmentLabel(a)}`,
      text(fd, "reason"),
    ),
  );
  if (result === "open") {
    // Ask the others straight away: they have 48 hours to confirm.
    const others = await db.query<{ id: number }>(
      "SELECT id FROM users WHERE active AND role = 'member' AND id <> $1",
      [user.id],
    );
    await Promise.all(
      others.map((o) =>
        pushToUser(o.id, {
          title: `${user.name} forgot to tick a chore`,
          body: `They say they did ${assignmentLabel(a)}. Can you confirm? You have 48 hours.`,
          url: "/votes",
          tag: `fix-${a.id}`,
        }).catch(() => 0),
      ),
    );
  }
  redirect(
    withMessage(
      "/votes",
      result === "passed" ? "Fixed. It's marked done and the extra turn is gone." : "Sent. The others have 48 hours to confirm.",
    ),
  );
}

export async function vote(fd: FormData) {
  const { user } = await actionContext({ role: "member" });
  const proposalId = num(fd, "proposal");
  const result = await db.tx((q) => castVote(q, proposalId, user.id, fd.get("answer") === "yes"));
  if (result !== "open") {
    // Let whoever asked about a forgotten tick know how it went.
    const [p] = await db.query<{ kind: string; created_by: number | null; summary: string }>(
      "SELECT kind, created_by, summary FROM proposals WHERE id = $1",
      [proposalId],
    );
    if (p?.kind === "mark_done" && p.created_by) {
      await pushToUser(
        p.created_by,
        result === "passed"
          ? { title: "Confirmed: marked as done", body: "Everyone agreed. No extra turn for you.", url: "/week", tag: `fixed-${proposalId}` }
          : { title: "Not confirmed", body: "Someone said no, so it stays missed.", url: "/votes", tag: `fixed-${proposalId}` },
      ).catch(() => 0);
    }
  }
  redirect(
    withMessage(
      "/votes",
      result === "passed" ? "That did it. The vote passed." : result === "failed" ? "The vote didn't pass." : "Vote counted.",
    ),
  );
}

export async function cancelProposal(fd: FormData) {
  const { user } = await actionContext({ role: "member" });
  await db.query(
    "UPDATE proposals SET status = 'cancelled', decided_at = now() WHERE id = $1 AND created_by = $2 AND status = 'open'",
    [num(fd, "proposal"), user.id],
  );
  refresh();
}

// ---------- feedback ----------

export async function sendFeedback(_prev: FormState, fd: FormData): Promise<FormState> {
  const { user } = await actionContext();
  const kind = ["feedback", "idea", "problem"].includes(String(fd.get("kind"))) ? String(fd.get("kind")) : "feedback";
  const message = text(fd, "message", 2000);
  if (!message) return { error: "Write something first." };
  await db.query("INSERT INTO feedback (user_id, kind, message) VALUES ($1, $2, $3)", [user.id, kind, message]);
  await logActivity(db.query, user.id, kind === "idea" ? "suggested a new idea" : kind === "problem" ? "reported a problem" : "sent feedback");
  return { ok: "Sent to the admin. Thanks!" };
}
