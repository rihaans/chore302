import type { Q } from "./db";
import { addDays, eachDay, horizonFor, todayIn } from "./dates";
import { loadChores, loadOverrides, replanFrom, slotCount } from "./scheduler";
import type { ChoreDraft } from "./chore-types";
import { getSettings, logActivity } from "./settings";

export { ICONS, type ChoreDraft, type ChoreIcon } from "./chore-types";

export type Payload =
  | { kind: "day_off"; from: string; to: string; reason: string }
  | { kind: "day_change"; day: string; counts: Record<string, number>; awayUserId: number | null; note: string }
  | { kind: "chore_save"; chore: ChoreDraft }
  | { kind: "chore_delete"; choreId: number }
  | { kind: "away"; userId: number; from: string; to: string; reason: string }
  | { kind: "mark_done"; assignmentId: number; userId: number };

/**
 * Days off and "I did it, forgot to tick" need everyone; everything else
 * needs a majority.
 */
export const needsEveryone = (kind: Payload["kind"]) => kind === "day_off" || kind === "mark_done";

export const VOTE_DAYS = 3;

/** A missed chore can be fixed for 48 hours after it was missed, i.e. up to two days after its day. */
export const FIX_WINDOW_DAYS = 2;
export const canStillFix = (choreDay: string, today: string) => choreDay >= addDays(today, -FIX_WINDOW_DAYS);
/** The last day a missed chore can still be fixed. */
export const lastFixDay = (choreDay: string) => addDays(choreDay, FIX_WINDOW_DAYS);

export function required(kind: Payload["kind"], voters: number) {
  return needsEveryone(kind) ? voters : Math.floor(voters / 2) + 1;
}

export async function createProposal(q: Q, userId: number, payload: Payload, summary: string, reason: string) {
  const rows = await q<{ id: number }>(
    `INSERT INTO proposals (kind, payload, summary, reason, created_by, closes_at)
     VALUES ($1, $2::jsonb, $3, $4, $5, now() + make_interval(hours => $6::int)) RETURNING id`,
    // "Forgot to tick" has to be settled within 48 hours; everything else gets 3 days.
    [payload.kind, JSON.stringify(payload), summary, reason, userId, payload.kind === "mark_done" ? 48 : VOTE_DAYS * 24],
  );
  const id = rows[0].id;
  await q("INSERT INTO votes (proposal_id, user_id, yes) VALUES ($1, $2, TRUE)", [id, userId]);
  await logActivity(q, userId, `asked for a vote: ${summary}`);
  return evaluate(q, id);
}

export async function castVote(q: Q, proposalId: number, userId: number, yes: boolean) {
  await q(
    `INSERT INTO votes (proposal_id, user_id, yes) VALUES ($1, $2, $3)
     ON CONFLICT (proposal_id, user_id) DO UPDATE SET yes = EXCLUDED.yes, at = now()`,
    [proposalId, userId, yes],
  );
  return evaluate(q, proposalId);
}

/** Decides a proposal as soon as the outcome is certain. */
export async function evaluate(q: Q, proposalId: number): Promise<"open" | "passed" | "failed"> {
  const [p] = await q<{ id: number; kind: Payload["kind"]; payload: Payload; summary: string; status: string }>(
    "SELECT id, kind, payload, summary, status FROM proposals WHERE id = $1 FOR UPDATE",
    [proposalId],
  );
  if (!p || p.status !== "open") return (p?.status as "passed" | "failed") ?? "failed";

  const [tally] = await q<{ voters: number; yes: number; no: number }>(
    `SELECT COUNT(*)::int AS voters,
            COUNT(*) FILTER (WHERE v.yes)::int AS yes,
            COUNT(*) FILTER (WHERE v.yes = FALSE)::int AS no
       FROM users u LEFT JOIN votes v ON v.user_id = u.id AND v.proposal_id = $1
      WHERE u.active AND u.role = 'member'`,
    [proposalId],
  );
  const need = required(p.kind, tally.voters);

  if (tally.yes >= need) {
    await q("UPDATE proposals SET status = 'passed', decided_at = now() WHERE id = $1", [proposalId]);
    await applyPayload(q, p.payload);
    await logActivity(q, null, `Vote passed: ${p.summary}`);
    return "passed";
  }
  const cantPass = needsEveryone(p.kind) ? tally.no > 0 : tally.voters - tally.no < need;
  if (cantPass) {
    await q("UPDATE proposals SET status = 'failed', decided_at = now() WHERE id = $1", [proposalId]);
    await logActivity(q, null, `Vote didn't pass: ${p.summary}`);
    return "failed";
  }
  return "open";
}

export async function applyPayload(q: Q, payload: Payload) {
  const settings = await getSettings(q);
  const today = todayIn(settings.timezone);
  const horizon = horizonFor(today);

  switch (payload.kind) {
    case "day_off": {
      for (const day of eachDay(payload.from, payload.to)) {
        await q("INSERT INTO days_off (day, reason) VALUES ($1, $2) ON CONFLICT (day) DO UPDATE SET reason = EXCLUDED.reason", [
          day,
          payload.reason,
        ]);
      }
      const from = payload.from > today ? payload.from : today;
      await replanFrom(q, from, horizon, settings.maxPerDay);
      return;
    }
    case "day_change": {
      for (const [choreId, count] of Object.entries(payload.counts)) {
        await q(
          `INSERT INTO day_overrides (day, chore_id, count) VALUES ($1, $2, $3)
           ON CONFLICT (day, chore_id) DO UPDATE SET count = EXCLUDED.count`,
          [payload.day, Number(choreId), count],
        );
      }
      if (payload.note) {
        await q("INSERT INTO day_notes (day, note) VALUES ($1, $2) ON CONFLICT (day) DO UPDATE SET note = EXCLUDED.note", [
          payload.day,
          payload.note,
        ]);
      }
      if (payload.awayUserId) {
        await q("INSERT INTO away (user_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING", [
          payload.awayUserId,
          payload.day,
        ]);
      }
      const from = payload.day > today ? payload.day : today;
      await replanFrom(q, from, horizon, settings.maxPerDay);
      return;
    }
    case "chore_save": {
      await saveChore(q, payload.chore, today, horizon, settings.maxPerDay);
      return;
    }
    case "chore_delete": {
      await q("UPDATE chores SET active = FALSE WHERE id = $1", [payload.choreId]);
      await replanFrom(q, addDays(today, 1), horizon, settings.maxPerDay);
      return;
    }
    case "mark_done": {
      await forgiveMissed(q, payload.assignmentId, today);
      return;
    }
    case "away": {
      const from = payload.from > today ? payload.from : today;
      if (from > payload.to) return;
      await markAway(q, payload.userId, from, payload.to);
      await replanFrom(q, from, horizon, settings.maxPerDay);
      return;
    }
  }
}

/**
 * Turns a missed chore into a done one and drops the extra turn it caused.
 * If that extra turn was already put on the plan (and nobody traded it),
 * the slot goes back to whoever it originally belonged to.
 */
async function forgiveMissed(q: Q, assignmentId: number, today: string) {
  const fixed = await q<{ id: number }>(
    "UPDATE assignments SET status = 'done', done_at = now() WHERE id = $1 AND status = 'missed' RETURNING id",
    [assignmentId],
  );
  if (!fixed.length) return;
  const penalties = await q<{ id: number; applied_assignment_id: number | null }>(
    "SELECT id, applied_assignment_id FROM penalties WHERE source_assignment_id = $1",
    [assignmentId],
  );
  for (const p of penalties) {
    if (p.applied_assignment_id) {
      await q(
        `UPDATE assignments SET user_id = rotation_user_id, is_penalty = FALSE, origin = 'auto'
          WHERE id = $1 AND status = 'pending' AND is_penalty AND day >= $2
            AND NOT EXISTS (SELECT 1 FROM trades t WHERE t.status IN ('pending', 'accepted')
                             AND (t.from_assignment = $1 OR t.to_assignment = $1))`,
        [p.applied_assignment_id, today],
      );
    }
    await q("DELETE FROM penalties WHERE id = $1", [p.id]);
  }
}

/**
 * Takes someone out of the rotation for [from, to]. Their planned chores go
 * back into the pool, and they're credited with their usual share of turns
 * for those days, so they don't owe a pile of catch-up chores when they're
 * back (they weren't home making dishes either).
 */
async function markAway(q: Q, userId: number, from: string, to: string) {
  for (const day of eachDay(from, to)) {
    await q("INSERT INTO away (user_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING", [userId, day]);
  }

  const theirs = `SELECT id FROM assignments WHERE user_id = $1 AND day BETWEEN $2 AND $3 AND status = 'pending'`;
  await q(
    `UPDATE trades SET status = 'cancelled', resolved_at = now()
      WHERE status IN ('pending', 'accepted') AND (from_assignment IN (${theirs}) OR to_assignment IN (${theirs}))`,
    [userId, from, to],
  );
  await q(`DELETE FROM assignments WHERE id IN (${theirs})`, [userId, from, to]);

  const chores = (await loadChores(q)).filter((c) => c.startDay <= to);
  const overrides = await loadOverrides(q, from, to);
  const daysOff = new Set(
    (await q<{ day: string }>("SELECT day FROM days_off WHERE day BETWEEN $1 AND $2", [from, to])).map((r) => r.day),
  );
  for (const chore of chores) {
    const [{ n, member }] = await q<{ n: number; member: boolean }>(
      `SELECT COUNT(*)::int AS n, bool_or(cm.user_id = $2) AS member
         FROM chore_members cm JOIN users u ON u.id = cm.user_id
        WHERE cm.chore_id = $1 AND u.active AND u.role = 'member'`,
      [chore.id, userId],
    );
    if (!member || !n) continue;
    const slots = eachDay(from, to)
      .filter((d) => d >= chore.startDay && !daysOff.has(d))
      .reduce((sum, d) => sum + slotCount(chore, d, overrides), 0);
    const share = Math.round(slots / n);
    if (share) {
      await q("UPDATE chore_members SET base = base + $1 WHERE chore_id = $2 AND user_id = $3", [share, chore.id, userId]);
    }
  }
}

/**
 * Creates or updates a chore. A new chore starts today; changes to an
 * existing one start tomorrow so nobody's plan for today shifts under them.
 */
export async function saveChore(q: Q, draft: ChoreDraft, today: string, horizon: string, maxPerDay: number) {
  let id = draft.id;
  const from = id ? addDays(today, 1) : today;

  if (id) {
    await q("UPDATE chores SET name = $1, icon = $2, counts = $3::jsonb, slot_names = $4::jsonb, active = TRUE WHERE id = $5", [
      draft.name, draft.icon, JSON.stringify(draft.counts), JSON.stringify(draft.slotNames), id,
    ]);
  } else {
    const rows = await q<{ id: number }>(
      `INSERT INTO chores (name, icon, counts, slot_names, start_day, sort)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, (SELECT COALESCE(MAX(sort), 0) + 1 FROM chores))
       RETURNING id`,
      [draft.name, draft.icon, JSON.stringify(draft.counts), JSON.stringify(draft.slotNames), today],
    );
    id = rows[0].id;
  }

  // Newcomers start level with whoever has had the fewest turns, so they
  // aren't handed every slot until they "catch up".
  const current = await q<{ user_id: number; base: number }>(
    "SELECT user_id, base FROM chore_members WHERE chore_id = $1",
    [id],
  );
  const history = new Map(
    (
      await q<{ user_id: number; n: number }>(
        `SELECT rotation_user_id AS user_id, COUNT(*)::int AS n FROM assignments
          WHERE chore_id = $1 AND day < $2 AND rotation_user_id IS NOT NULL GROUP BY rotation_user_id`,
        [id, from],
      )
    ).map((r) => [r.user_id, r.n]),
  );
  const staying = current.filter((m) => draft.memberIds.includes(m.user_id));
  const level = staying.length
    ? Math.min(...staying.map((m) => m.base + (history.get(m.user_id) ?? 0)))
    : 0;
  const bases = new Map(current.map((m) => [m.user_id, m.base]));

  await q("DELETE FROM chore_members WHERE chore_id = $1", [id]);
  for (const [position, userId] of draft.memberIds.entries()) {
    const base = bases.has(userId) ? bases.get(userId)! : level - (history.get(userId) ?? 0);
    await q("INSERT INTO chore_members (chore_id, user_id, position, base) VALUES ($1, $2, $3, $4)", [
      id, userId, position, base,
    ]);
  }

  await q("DELETE FROM chore_conflicts WHERE a = $1 OR b = $1", [id]);
  for (const other of draft.conflictIds) {
    if (other === id) continue;
    await q("INSERT INTO chore_conflicts (a, b) VALUES ($1, $2) ON CONFLICT DO NOTHING", [
      Math.min(id, other),
      Math.max(id, other),
    ]);
  }

  await replanFrom(q, from, horizon, maxPerDay);
  return id;
}
