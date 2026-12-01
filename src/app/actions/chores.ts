"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { horizonFor, WEEKDAYS } from "@/lib/dates";
import { actionContext, withMessage } from "@/lib/page";
import { pushToUser } from "@/lib/push";
import { logActivity } from "@/lib/settings";
import { assignmentLabel, getAssignment } from "@/lib/trades";
import { applyPayload, createProposal, ICONS, saveChore, type ChoreDraft, type ChoreIcon } from "@/lib/votes";
import type { FormState } from "./auth";

const id = (fd: FormData, key: string) => Number(fd.get(key)) || 0;
const back = (fd: FormData) => {
  const to = String(fd.get("back") ?? "/week");
  return to.startsWith("/") && !to.startsWith("//") ? to : "/week";
};

export async function markDone(fd: FormData) {
  const { user, today } = await actionContext({ role: "member" });
  const a = await getAssignment(db.query, id(fd, "assignment"));
  if (!a || a.user_id !== user.id || a.status !== "pending" || a.day > today) {
    redirect(withMessage(back(fd), "You can only tick off your own chores, on the day or after."));
  }
  await db.tx(async (q) => {
    await q("UPDATE assignments SET status = 'done', done_at = now() WHERE id = $1 AND status = 'pending'", [a.id]);
    await q("UPDATE nudges SET seen = TRUE WHERE assignment_id = $1", [a.id]);
    await logActivity(q, user.id, `finished ${assignmentLabel(a)}`);
  });
  refresh();
}

export async function undoDone(fd: FormData) {
  const { user, today } = await actionContext({ role: "member" });
  const a = await getAssignment(db.query, id(fd, "assignment"));
  if (!a || a.user_id !== user.id || a.status !== "done" || a.day !== today) return;
  await db.query("UPDATE assignments SET status = 'pending', done_at = NULL WHERE id = $1", [a.id]);
  refresh();
}

export async function nudge(fd: FormData) {
  const { user, today } = await actionContext({ role: "member" });
  const a = await getAssignment(db.query, id(fd, "assignment"));
  if (!a || !a.user_id || a.user_id === user.id || a.status !== "pending" || a.day > today) {
    redirect(withMessage(back(fd), "There's nothing to nudge there."));
  }
  const recent = await db.query<{ id: number }>(
    "SELECT id FROM nudges WHERE from_user = $1 AND assignment_id = $2 AND created_at > now() - interval '2 hours'",
    [user.id, a.id],
  );
  if (recent.length) redirect(withMessage(back(fd), `You already nudged ${a.user_name}. Give them a minute.`));
  await db.query("INSERT INTO nudges (from_user, to_user, assignment_id) VALUES ($1, $2, $3)", [user.id, a.user_id, a.id]);
  await logActivity(db.query, user.id, `nudged ${a.user_name} about ${assignmentLabel(a)}`);
  await pushToUser(a.user_id, {
    title: `${user.name} nudged you`,
    body: `${assignmentLabel(a)} isn't done yet.`,
    url: `/a/${a.id}`,
    tag: `nudge-${a.id}`,
  }).catch(() => 0);
  redirect(withMessage(back(fd), `Nudged ${a.user_name}.`));
}

export async function dismissNudges() {
  const { user } = await actionContext();
  await db.query("UPDATE nudges SET seen = TRUE WHERE to_user = $1", [user.id]);
  refresh();
}

function readDraft(fd: FormData): ChoreDraft | string {
  let raw: unknown;
  try {
    raw = JSON.parse(String(fd.get("draft") ?? ""));
  } catch {
    return "Something went wrong reading the form.";
  }
  const d = raw as Partial<ChoreDraft>;
  const name = String(d.name ?? "").trim().slice(0, 40);
  if (!name) return "Give the chore a name.";
  const counts = Array.isArray(d.counts) ? d.counts.slice(0, 7).map((n) => Math.max(0, Math.min(6, Math.floor(Number(n) || 0)))) : [];
  if (counts.length !== 7) return "Something went wrong with the days.";
  if (counts.every((n) => n === 0)) return "Set at least one day above 0.";
  const memberIds = Array.isArray(d.memberIds) ? [...new Set(d.memberIds.map(Number).filter(Boolean))] : [];
  if (!memberIds.length) return "Add at least one person.";
  return {
    id: d.id ? Number(d.id) : null,
    name,
    icon: ICONS.includes(d.icon as ChoreIcon) ? (d.icon as ChoreIcon) : "plate",
    counts,
    slotNames: Array.isArray(d.slotNames) ? d.slotNames.slice(0, 6).map((s) => String(s ?? "").trim().slice(0, 20)) : [],
    memberIds,
    conflictIds: Array.isArray(d.conflictIds) ? [...new Set(d.conflictIds.map(Number).filter(Boolean))] : [],
  };
}

function countsSummary(draft: ChoreDraft) {
  return draft.counts.map((n, i) => `${WEEKDAYS[i]} ${n}`).join(", ");
}

export async function submitChore(_prev: FormState, fd: FormData): Promise<FormState> {
  const { user, settings, today } = await actionContext();
  const draft = readDraft(fd);
  if (typeof draft === "string") return { error: draft };

  const validMembers = await db.query<{ id: number }>("SELECT id FROM users WHERE active AND role = 'member'");
  const allowed = new Set(validMembers.map((r) => r.id));
  draft.memberIds = draft.memberIds.filter((m) => allowed.has(m));
  if (!draft.memberIds.length) return { error: "Add at least one person." };

  let existingName = "";
  if (draft.id) {
    const [row] = await db.query<{ name: string; counts: number[] }>("SELECT name, counts FROM chores WHERE id = $1 AND active", [draft.id]);
    if (!row) return { error: "That chore doesn't exist any more." };
    existingName = row.name;
  }

  if (user.role === "admin") {
    await db.tx(async (q) => {
      await saveChore(q, draft, today, horizonFor(today), settings.maxPerDay);
      await logActivity(q, user.id, `${draft.id ? "changed" : "added"} the chore ${draft.name}`);
    });
    redirect(withMessage("/chores", draft.id ? "Saved. Changes start tomorrow." : "Chore added. It starts today."));
  }

  const summary = draft.id
    ? `Change ${existingName}${existingName !== draft.name ? ` → ${draft.name}` : ""} (${countsSummary(draft)})`
    : `New chore: ${draft.name} (${countsSummary(draft)})`;
  const result = await db.tx((q) => createProposal(q, user.id, { kind: "chore_save", chore: draft }, summary, String(fd.get("reason") ?? "").trim()));
  redirect(withMessage("/votes", result === "passed" ? "Passed straight away. The plan is updated." : "Sent for a vote."));
}

export async function removeChore(fd: FormData) {
  const { user } = await actionContext();
  const choreId = id(fd, "chore");
  const [row] = await db.query<{ name: string }>("SELECT name FROM chores WHERE id = $1 AND active", [choreId]);
  if (!row) redirect("/chores");

  if (user.role === "admin") {
    await db.tx(async (q) => {
      await applyPayload(q, { kind: "chore_delete", choreId });
      await logActivity(q, user.id, `removed the chore ${row.name}`);
    });
    redirect(withMessage("/chores", `${row.name} removed from tomorrow.`));
  }
  await db.tx((q) => createProposal(q, user.id, { kind: "chore_delete", choreId }, `Remove ${row.name}`, ""));
  redirect(withMessage("/votes", "Sent for a vote."));
}
