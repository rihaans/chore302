import { db, type Q } from "./db";
import { addDays, horizonFor, mondayOf, shortDay } from "./dates";
import { applyPendingPenalties, generate } from "./scheduler";
import { getSettings, logActivity, setSetting } from "./settings";

/**
 * Brings the house up to date, so there's no need for a cron job: missed
 * chores get flagged after midnight, expired votes close, and the plan always
 * reaches the end of next week. Called on every page load and action, but
 * the real work runs at most once a day (or when a vote has expired); the
 * rest of the time it's a single quick check.
 */
export async function runMaintenance(today: string) {
  const [check] = await db.query<{ due: boolean }>(
    `SELECT COALESCE((SELECT value FROM settings WHERE key = 'maint_day'), '') <> $1
         OR COALESCE((SELECT value FROM settings WHERE key = 'generated_through'), '') < $2
         OR EXISTS (SELECT 1 FROM proposals WHERE status = 'open' AND closes_at < now()) AS due`,
    [today, horizonFor(today)],
  );
  if (!check.due) return;

  await db.tx(async (q) => {
    await q("SELECT pg_advisory_xact_lock(30202)");
    const settings = await getSettings(q);

    await closeExpiredProposals(q);
    await flagMissed(q, today, settings.penaltyOn);

    const horizon = horizonFor(today);
    const through = settings.generatedThrough;
    if (!through || through < horizon) {
      const from = through && addDays(through, 1) > today ? addDays(through, 1) : today;
      await generate(q, from, horizon, settings.maxPerDay);
      await setSetting(q, "generated_through", horizon);
    }
    await applyPendingPenalties(q, today, settings.maxPerDay);
    await setSetting(q, "maint_day", today);
  });
}

async function closeExpiredProposals(q: Q) {
  const closed = await q<{ summary: string }>(
    `UPDATE proposals SET status = 'failed', decided_at = now()
      WHERE status = 'open' AND closes_at < now() RETURNING summary`,
  );
  for (const p of closed) await logActivity(q, null, `Vote ran out of time: ${p.summary}`);
}

async function flagMissed(q: Q, today: string, penaltyOn: boolean) {
  const missed = await q<{ id: number; day: string; chore_id: number; user_id: number | null; name: string }>(
    `UPDATE assignments a SET status = 'missed'
       FROM chores c
      WHERE c.id = a.chore_id AND a.day < $1 AND a.status = 'pending'
      RETURNING a.id, a.day, a.chore_id, a.user_id, c.name`,
    [today],
  );
  for (const m of missed) {
    if (m.user_id == null) continue;
    if (penaltyOn) {
      await q(
        "INSERT INTO penalties (user_id, chore_id, source_assignment_id, earliest_day) VALUES ($1, $2, $3, $4)",
        [m.user_id, m.chore_id, m.id, addDays(mondayOf(m.day), 7)],
      );
    }
    await logActivity(q, m.user_id, `missed ${m.name} on ${shortDay(m.day)}${penaltyOn ? " · +1 next week" : ""}`);
  }
}
