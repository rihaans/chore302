import { randomInt } from "crypto";
import type { Q } from "./db";
import { shortDay } from "./dates";
import { logActivity } from "./settings";

export type Assignment = {
  id: number;
  day: string;
  slot: number;
  status: "pending" | "done" | "missed";
  origin: string;
  is_penalty: boolean;
  user_id: number | null;
  chore_id: number;
  chore_name: string;
  icon: string;
  slot_names: string[];
  user_name: string | null;
  user_color: string | null;
};

export const ASSIGNMENT_SELECT = `
  SELECT a.id, a.day, a.slot, a.status, a.origin, a.is_penalty, a.user_id,
         c.id AS chore_id, c.name AS chore_name, c.icon, c.slot_names,
         u.name AS user_name, u.color AS user_color
    FROM assignments a
    JOIN chores c ON c.id = a.chore_id
    LEFT JOIN users u ON u.id = a.user_id`;

export async function getAssignment(q: Q, id: number) {
  const rows = await q<Assignment>(`${ASSIGNMENT_SELECT} WHERE a.id = $1`, [id]);
  return rows[0] ?? null;
}

export function slotName(a: Pick<Assignment, "slot_names" | "slot">) {
  return a.slot_names[a.slot]?.trim() || "";
}

/** "Sat 5 · Dishes · Lunch" */
export function assignmentLabel(a: Pick<Assignment, "day" | "chore_name" | "slot_names" | "slot">) {
  const name = slotName(a);
  return `${shortDay(a.day)} · ${a.chore_name}${name ? ` · ${name}` : ""}`;
}

export type TradeKind = "swap" | "cover" | "spin";

export async function openTradeFor(q: Q, assignmentId: number) {
  const rows = await q<{ id: number }>(
    `SELECT id FROM trades WHERE status IN ('pending', 'accepted')
        AND (from_assignment = $1 OR to_assignment = $1) LIMIT 1`,
    [assignmentId],
  );
  return rows[0]?.id ?? null;
}

const stillValid = (a: Assignment | null, userId: number, today: string) =>
  !!a && a.user_id === userId && a.status === "pending" && a.day >= today;

/** Returns an error message, or null when the request was created. */
export async function createTrade(
  q: Q,
  kind: TradeKind,
  fromUser: number,
  toUser: number,
  fromAssignmentId: number,
  toAssignmentId: number | null,
  today: string,
): Promise<string | null> {
  if (fromUser === toUser) return "Pick someone else.";
  const mine = await getAssignment(q, fromAssignmentId);
  if (!stillValid(mine, fromUser, today)) return "That chore isn't yours to trade any more.";
  if (await openTradeFor(q, fromAssignmentId)) return "There's already a trade waiting on that chore.";

  const [other] = await q<{ id: number; name: string }>(
    "SELECT id, name FROM users WHERE id = $1 AND active AND role = 'member'",
    [toUser],
  );
  if (!other) return "That person isn't in the house.";

  let theirs: Assignment | null = null;
  if (kind !== "cover") {
    theirs = toAssignmentId ? await getAssignment(q, toAssignmentId) : null;
    if (!stillValid(theirs, toUser, today)) return "That day isn't theirs any more.";
    if (await openTradeFor(q, theirs!.id)) return "They already have a trade waiting on that day.";
  }

  await q(
    `INSERT INTO trades (kind, from_user, to_user, from_assignment, to_assignment, from_label, to_label)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [kind, fromUser, toUser, mine!.id, theirs?.id ?? null, assignmentLabel(mine!), theirs ? assignmentLabel(theirs) : ""],
  );
  const what =
    kind === "swap"
      ? `asked ${other.name} to swap ${assignmentLabel(mine!)}`
      : kind === "cover"
        ? `asked ${other.name} to cover ${assignmentLabel(mine!)}`
        : `challenged ${other.name} to a spin`;
  await logActivity(q, fromUser, what);
  return null;
}

type TradeRow = {
  id: number;
  kind: TradeKind;
  from_user: number;
  to_user: number;
  from_assignment: number | null;
  to_assignment: number | null;
  status: string;
  loser: number | null;
};

async function lockTrade(q: Q, id: number) {
  const rows = await q<TradeRow>("SELECT * FROM trades WHERE id = $1 FOR UPDATE", [id]);
  return rows[0] ?? null;
}

async function cancel(q: Q, id: number) {
  await q("UPDATE trades SET status = 'cancelled', resolved_at = now() WHERE id = $1", [id]);
}

export async function acceptTrade(q: Q, id: number, userId: number, today: string): Promise<string | null> {
  const t = await lockTrade(q, id);
  if (!t || t.status !== "pending" || t.to_user !== userId) return "That request is no longer open.";

  const a = t.from_assignment ? await getAssignment(q, t.from_assignment) : null;
  const b = t.to_assignment ? await getAssignment(q, t.to_assignment) : null;
  if (!stillValid(a, t.from_user, today) || (t.kind !== "cover" && !stillValid(b, t.to_user, today))) {
    await cancel(q, id);
    return "The plan changed since they asked, so this request was cancelled.";
  }

  if (t.kind === "spin") {
    await q("UPDATE trades SET status = 'accepted' WHERE id = $1", [id]);
    await logActivity(q, userId, "accepted a spin. Wheel time.");
    return null;
  }
  if (t.kind === "cover") {
    await q("UPDATE assignments SET user_id = $1, origin = 'cover', is_penalty = FALSE WHERE id = $2", [userId, a!.id]);
  } else {
    await q("UPDATE assignments SET user_id = $1, origin = 'swap', is_penalty = FALSE WHERE id = $2", [t.to_user, a!.id]);
    await q("UPDATE assignments SET user_id = $1, origin = 'swap', is_penalty = FALSE WHERE id = $2", [t.from_user, b!.id]);
  }
  await q("UPDATE trades SET status = 'done', resolved_at = now() WHERE id = $1", [id]);
  await logActivity(q, userId, t.kind === "cover" ? `is covering ${assignmentLabel(a!)}` : `swapped ${assignmentLabel(a!)} for ${assignmentLabel(b!)}`);
  return null;
}

export async function declineTrade(q: Q, id: number, userId: number) {
  const t = await lockTrade(q, id);
  if (!t || !["pending", "accepted"].includes(t.status)) return;
  if (t.to_user === userId) {
    await q("UPDATE trades SET status = 'declined', resolved_at = now() WHERE id = $1", [id]);
  } else if (t.from_user === userId) {
    await cancel(q, id);
  }
}

/** Spins once. The result is stored, so everyone sees the same outcome. */
export async function spinTrade(
  q: Q,
  id: number,
  userId: number,
  today: string,
): Promise<{ loser: number } | { error: string }> {
  const t = await lockTrade(q, id);
  if (!t || (t.from_user !== userId && t.to_user !== userId)) return { error: "This isn't your spin." };
  if (t.loser) return { loser: t.loser };
  if (t.status !== "accepted") return { error: "This spin isn't ready." };

  const a = t.from_assignment ? await getAssignment(q, t.from_assignment) : null;
  const b = t.to_assignment ? await getAssignment(q, t.to_assignment) : null;
  if (!stillValid(a, t.from_user, today) || !stillValid(b, t.to_user, today)) {
    await cancel(q, id);
    return { error: "The plan changed, so this spin was cancelled." };
  }

  const loser = randomInt(2) === 0 ? t.from_user : t.to_user;
  await q("UPDATE assignments SET user_id = $1, origin = 'wheel', is_penalty = FALSE WHERE id = ANY(ARRAY[$2::int, $3::int])", [
    loser,
    a!.id,
    b!.id,
  ]);
  await q("UPDATE trades SET status = 'done', loser = $1, resolved_at = now() WHERE id = $2", [loser, id]);
  await logActivity(q, loser, `lost the wheel · does ${assignmentLabel(a!)} and ${assignmentLabel(b!)}`);
  return { loser };
}
