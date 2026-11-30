import type { Q } from "./db";
import { addDays, weekday } from "./dates";
import { setSetting } from "./settings";

/*
 * How turns are handed out
 * ------------------------
 * Each chore keeps a turn count per person (turns the rotation gave them,
 * plus a "base" set when they joined so newcomers start level). Every slot
 * goes to the eligible member with the fewest turns; ties go to whoever comes
 * next in the chore's order after the last person who had it. So with equal
 * counts it simply walks the order, and anyone who was skipped (away, already
 * has a chore that day, a "never give with" clash) has fewer turns and gets
 * the next one they can take.
 *
 * Swaps, covers and wheel results change who does a slot but not whose turn
 * it was (rotation_user_id), so they never skew the rotation. A missed chore
 * creates a penalty: from the following Monday, the person takes over one
 * slot someone else was due to do. That someone still gets the turn counted,
 * so the penalty is genuinely an extra chore.
 */

export type PlanChore = { id: number; counts: number[]; startDay: string; sort: number };
export type PlanMember = { userId: number; position: number; base: number };
export type PlanExisting = {
  day: string;
  choreId: number;
  slot: number;
  userId: number | null;
  rotationUserId: number | null;
};
export type PlanPenalty = { id: number; userId: number; choreId: number | null; earliestDay: string };

export type PlanInput = {
  from: string;
  to: string;
  chores: PlanChore[];
  members: Map<number, PlanMember[]>; // by chore, in rotation order
  conflicts: Map<number, Set<number>>; // chore -> chores it can't share a person with
  activeUsers: Set<number>;
  daysOff: Set<string>;
  overrides: Map<string, number>; // `${day}:${choreId}` -> count
  away: Set<string>; // `${day}:${userId}`
  existing: PlanExisting[]; // assignments already in [from, to] that we keep
  history: Map<string, number>; // `${choreId}:${userId}` -> rotation turns before `from`
  lastRotation: Map<number, number>; // chore -> last rotation user before `from`
  penalties: PlanPenalty[]; // not yet applied
  maxPerDay: number;
};

export type PlannedSlot = {
  day: string;
  choreId: number;
  slot: number;
  userId: number | null;
  rotationUserId: number | null;
  isPenalty: boolean;
  penaltyId: number | null;
};

export function slotCount(chore: PlanChore, day: string, overrides: Map<string, number>) {
  return overrides.get(`${day}:${chore.id}`) ?? chore.counts[weekday(day)] ?? 0;
}

export function plan(input: PlanInput): PlannedSlot[] {
  const out: PlannedSlot[] = [];
  const turns = new Map<string, number>();
  for (const [choreId, members] of input.members) {
    for (const m of members) {
      const k = `${choreId}:${m.userId}`;
      turns.set(k, m.base + (input.history.get(k) ?? 0));
    }
  }
  const last = new Map(input.lastRotation);
  const load = new Map<string, number>();
  const dayChores = new Map<string, Set<number>>();
  const existing = new Map(input.existing.map((e) => [`${e.day}:${e.choreId}:${e.slot}`, e]));
  const penalties = input.penalties.map((p) => ({ ...p, used: false }));
  const chores = [...input.chores].sort((a, b) => a.sort - b.sort || a.id - b.id);

  const addLoad = (day: string, userId: number, choreId: number) => {
    const k = `${day}:${userId}`;
    load.set(k, (load.get(k) ?? 0) + 1);
    if (!dayChores.has(k)) dayChores.set(k, new Set());
    dayChores.get(k)!.add(choreId);
  };
  const bump = (choreId: number, userId: number) => {
    const k = `${choreId}:${userId}`;
    turns.set(k, (turns.get(k) ?? 0) + 1);
    last.set(choreId, userId);
  };
  const canTake = (userId: number, day: string, choreId: number) => {
    const k = `${day}:${userId}`;
    if ((load.get(k) ?? 0) >= input.maxPerDay) return false;
    const mine = dayChores.get(k);
    const clashes = input.conflicts.get(choreId);
    if (mine && clashes) for (const c of mine) if (clashes.has(c)) return false;
    return true;
  };
  const available = (userId: number, day: string) =>
    input.activeUsers.has(userId) && !input.away.has(`${day}:${userId}`);

  const choose = (choreId: number, day: string, strict: boolean): number | null => {
    const members = input.members.get(choreId) ?? [];
    const lastUser = last.get(choreId);
    const lastIndex = members.findIndex((m) => m.userId === lastUser);
    const ranked = members
      .map((m, index) => ({
        userId: m.userId,
        turns: turns.get(`${choreId}:${m.userId}`) ?? 0,
        // 0 = right after the last person, so ties walk the order
        distance: (index - lastIndex - 1 + members.length) % members.length,
        load: load.get(`${day}:${m.userId}`) ?? 0,
      }))
      .filter((m) => available(m.userId, day) && (!strict || canTake(m.userId, day, choreId)))
      .sort((a, b) =>
        strict
          ? a.turns - b.turns || a.distance - b.distance
          : a.load - b.load || a.turns - b.turns || a.distance - b.distance,
      );
    return ranked[0]?.userId ?? null;
  };

  const takePenalty = (choreId: number, day: string, rotationUser: number) => {
    const members = new Set((input.members.get(choreId) ?? []).map((m) => m.userId));
    const candidates = penalties
      .filter(
        (p) =>
          !p.used &&
          p.earliestDay <= day &&
          p.userId !== rotationUser &&
          members.has(p.userId) &&
          available(p.userId, day) &&
          canTake(p.userId, day, choreId),
      )
      .sort((a, b) => Number(b.choreId === choreId) - Number(a.choreId === choreId) || a.id - b.id);
    const p = candidates[0];
    if (p) p.used = true;
    return p ?? null;
  };

  for (let day = input.from; day <= input.to; day = addDays(day, 1)) {
    if (input.daysOff.has(day)) continue;
    for (const e of input.existing) if (e.day === day && e.userId != null) addLoad(day, e.userId, e.choreId);

    for (const chore of chores) {
      if (chore.startDay > day) continue;
      const n = slotCount(chore, day, input.overrides);
      for (let slot = 0; slot < n; slot++) {
        const kept = existing.get(`${day}:${chore.id}:${slot}`);
        if (kept) {
          if (kept.rotationUserId != null) bump(chore.id, kept.rotationUserId);
          continue;
        }
        const rotationUser = choose(chore.id, day, true) ?? choose(chore.id, day, false);
        if (rotationUser == null) {
          out.push({ day, choreId: chore.id, slot, userId: null, rotationUserId: null, isPenalty: false, penaltyId: null });
          continue;
        }
        const penalty = takePenalty(chore.id, day, rotationUser);
        const doer = penalty ? penalty.userId : rotationUser;
        bump(chore.id, rotationUser);
        addLoad(day, doer, chore.id);
        out.push({
          day,
          choreId: chore.id,
          slot,
          userId: doer,
          rotationUserId: rotationUser,
          isPenalty: !!penalty,
          penaltyId: penalty?.id ?? null,
        });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Database side

type ChoreRow = { id: number; counts: number[]; start_day: string; sort: number };

export async function loadChores(q: Q): Promise<PlanChore[]> {
  const rows = await q<ChoreRow>("SELECT id, counts, start_day, sort FROM chores WHERE active");
  return rows.map((r) => ({ id: r.id, counts: r.counts, startDay: r.start_day, sort: r.sort }));
}

export async function loadOverrides(q: Q, from: string, to: string) {
  const rows = await q<{ day: string; chore_id: number; count: number }>(
    "SELECT day, chore_id, count FROM day_overrides WHERE day BETWEEN $1 AND $2",
    [from, to],
  );
  return new Map(rows.map((r) => [`${r.day}:${r.chore_id}`, r.count]));
}

async function loadPlanInput(q: Q, from: string, to: string, maxPerDay: number): Promise<PlanInput> {
  const chores = await loadChores(q);

  const memberRows = await q<{ chore_id: number; user_id: number; position: number; base: number }>(
    `SELECT cm.chore_id, cm.user_id, cm.position, cm.base
       FROM chore_members cm JOIN chores c ON c.id = cm.chore_id
      WHERE c.active ORDER BY cm.chore_id, cm.position`,
  );
  const members = new Map<number, PlanMember[]>();
  for (const r of memberRows) {
    if (!members.has(r.chore_id)) members.set(r.chore_id, []);
    members.get(r.chore_id)!.push({ userId: r.user_id, position: r.position, base: r.base });
  }

  const conflicts = new Map<number, Set<number>>();
  for (const r of await q<{ a: number; b: number }>("SELECT a, b FROM chore_conflicts")) {
    if (!conflicts.has(r.a)) conflicts.set(r.a, new Set());
    if (!conflicts.has(r.b)) conflicts.set(r.b, new Set());
    conflicts.get(r.a)!.add(r.b);
    conflicts.get(r.b)!.add(r.a);
  }

  const activeUsers = new Set(
    (await q<{ id: number }>("SELECT id FROM users WHERE active AND role = 'member'")).map((r) => r.id),
  );
  const daysOff = new Set(
    (await q<{ day: string }>("SELECT day FROM days_off WHERE day BETWEEN $1 AND $2", [from, to])).map((r) => r.day),
  );
  const overrides = await loadOverrides(q, from, to);
  const away = new Set(
    (await q<{ day: string; user_id: number }>("SELECT day, user_id FROM away WHERE day BETWEEN $1 AND $2", [from, to])).map(
      (r) => `${r.day}:${r.user_id}`,
    ),
  );
  const existing = (
    await q<{ day: string; chore_id: number; slot: number; user_id: number | null; rotation_user_id: number | null }>(
      "SELECT day, chore_id, slot, user_id, rotation_user_id FROM assignments WHERE day BETWEEN $1 AND $2",
      [from, to],
    )
  ).map((r) => ({ day: r.day, choreId: r.chore_id, slot: r.slot, userId: r.user_id, rotationUserId: r.rotation_user_id }));

  const history = new Map(
    (
      await q<{ chore_id: number; rotation_user_id: number; n: number }>(
        `SELECT chore_id, rotation_user_id, COUNT(*)::int AS n FROM assignments
          WHERE day < $1 AND rotation_user_id IS NOT NULL GROUP BY chore_id, rotation_user_id`,
        [from],
      )
    ).map((r) => [`${r.chore_id}:${r.rotation_user_id}`, r.n]),
  );
  const lastRotation = new Map(
    (
      await q<{ chore_id: number; rotation_user_id: number }>(
        `SELECT DISTINCT ON (chore_id) chore_id, rotation_user_id FROM assignments
          WHERE day < $1 AND rotation_user_id IS NOT NULL
          ORDER BY chore_id, day DESC, slot DESC`,
        [from],
      )
    ).map((r) => [r.chore_id, r.rotation_user_id]),
  );
  const penalties = (
    await q<{ id: number; user_id: number; chore_id: number | null; earliest_day: string }>(
      `SELECT p.id, p.user_id, p.chore_id, p.earliest_day FROM penalties p JOIN users u ON u.id = p.user_id
        WHERE p.applied_assignment_id IS NULL AND u.active AND p.earliest_day <= $1`,
      [to],
    )
  ).map((r) => ({ id: r.id, userId: r.user_id, choreId: r.chore_id, earliestDay: r.earliest_day }));

  return {
    from, to, chores, members, conflicts, activeUsers, daysOff, overrides, away,
    existing, history, lastRotation, penalties, maxPerDay,
  };
}

/** Fills every empty slot in [from, to]. Never touches assignments that exist. */
export async function generate(q: Q, from: string, to: string, maxPerDay: number) {
  if (from > to) return;
  const slots = plan(await loadPlanInput(q, from, to, maxPerDay));
  if (slots.length) {
    const inserted = await q<{ id: number; day: string; chore_id: number; slot: number }>(
      `INSERT INTO assignments (day, chore_id, slot, user_id, rotation_user_id, is_penalty, origin)
       SELECT x.day, x.chore_id, x.slot, x.user_id, x.rotation_user_id, x.is_penalty,
              CASE WHEN x.is_penalty THEN 'penalty' ELSE 'auto' END
         FROM jsonb_to_recordset($1::jsonb)
           AS x(day text, chore_id int, slot int, user_id int, rotation_user_id int, is_penalty boolean)
       ON CONFLICT (day, chore_id, slot) DO NOTHING
       RETURNING id, day, chore_id, slot`,
      [
        JSON.stringify(
          slots.map((s) => ({
            day: s.day,
            chore_id: s.choreId,
            slot: s.slot,
            user_id: s.userId,
            rotation_user_id: s.rotationUserId,
            is_penalty: s.isPenalty,
          })),
        ),
      ],
    );
    const ids = new Map(inserted.map((r) => [`${r.day}:${r.chore_id}:${r.slot}`, r.id]));
    for (const s of slots) {
      const id = ids.get(`${s.day}:${s.choreId}:${s.slot}`);
      if (s.penaltyId && id) {
        await q("UPDATE penalties SET applied_assignment_id = $1 WHERE id = $2", [id, s.penaltyId]);
      }
    }
  }
}

/**
 * Re-plans everything from `from` onwards after the plan changed (a chore was
 * edited, a day off passed, someone left). Pending slots the rotation made are
 * thrown away and planned again; slots people traded are kept unless the day
 * or chore no longer exists.
 */
export async function replanFrom(q: Q, from: string, horizon: string, maxPerDay: number) {
  const untouched = `SELECT id FROM assignments WHERE day >= $1 AND status = 'pending' AND origin IN ('auto', 'penalty')`;
  await q(
    `UPDATE trades SET status = 'cancelled', resolved_at = now()
      WHERE status IN ('pending', 'accepted')
        AND (from_assignment IN (${untouched}) OR to_assignment IN (${untouched}))`,
    [from],
  );
  await q(`DELETE FROM assignments WHERE id IN (${untouched})`, [from]);

  // Traded slots survive only if their day and chore still exist.
  const chores = new Map((await loadChores(q)).map((c) => [c.id, c]));
  const traded = await q<{ id: number; day: string; chore_id: number; slot: number }>(
    "SELECT id, day, chore_id, slot FROM assignments WHERE day >= $1 AND status = 'pending'",
    [from],
  );
  if (traded.length) {
    const lastDay = traded.reduce((m, t) => (t.day > m ? t.day : m), from);
    const overrides = await loadOverrides(q, from, lastDay);
    const daysOff = new Set(
      (await q<{ day: string }>("SELECT day FROM days_off WHERE day >= $1", [from])).map((r) => r.day),
    );
    const gone = traded
      .filter((t) => {
        const chore = chores.get(t.chore_id);
        return !chore || daysOff.has(t.day) || t.slot >= slotCount(chore, t.day, overrides);
      })
      .map((t) => t.id);
    if (gone.length) {
      const list = JSON.stringify(gone);
      const inList = `(SELECT value::int FROM jsonb_array_elements_text($1::jsonb))`;
      await q(
        `UPDATE trades SET status = 'cancelled', resolved_at = now()
          WHERE status IN ('pending', 'accepted') AND (from_assignment IN ${inList} OR to_assignment IN ${inList})`,
        [list],
      );
      await q(`DELETE FROM assignments WHERE id IN ${inList}`, [list]);
    }
  }

  await generate(q, from, horizon, maxPerDay);
  await setSetting(q, "generated_through", horizon);
}

/**
 * Puts waiting penalties onto slots that were already planned (a miss is
 * only noticed after next week's plan exists).
 */
export async function applyPendingPenalties(q: Q, today: string, maxPerDay: number) {
  const pending = await q<{ id: number; user_id: number; chore_id: number | null; earliest_day: string }>(
    `SELECT p.id, p.user_id, p.chore_id, p.earliest_day FROM penalties p JOIN users u ON u.id = p.user_id
      WHERE p.applied_assignment_id IS NULL AND u.active ORDER BY p.id`,
  );
  for (const p of pending) {
    const start = p.earliest_day > today ? p.earliest_day : today;
    const target = await q<{ id: number }>(
      `SELECT a.id FROM assignments a
         JOIN chore_members cm ON cm.chore_id = a.chore_id AND cm.user_id = $1
        WHERE a.day >= $2 AND a.status = 'pending' AND a.origin = 'auto'
          AND a.user_id IS DISTINCT FROM $1
          AND NOT EXISTS (SELECT 1 FROM away w WHERE w.user_id = $1 AND w.day = a.day)
          AND NOT EXISTS (SELECT 1 FROM days_off d WHERE d.day = a.day)
          AND (SELECT COUNT(*) FROM assignments b WHERE b.day = a.day AND b.user_id = $1) < $3
          AND NOT EXISTS (
            SELECT 1 FROM assignments b
              JOIN chore_conflicts cc ON (cc.a = b.chore_id AND cc.b = a.chore_id) OR (cc.b = b.chore_id AND cc.a = a.chore_id)
             WHERE b.day = a.day AND b.user_id = $1)
          AND NOT EXISTS (
            SELECT 1 FROM trades t WHERE t.status IN ('pending', 'accepted')
               AND (t.from_assignment = a.id OR t.to_assignment = a.id))
        ORDER BY (a.chore_id = $4) DESC, a.day, a.slot
        LIMIT 1`,
      [p.user_id, start, maxPerDay, p.chore_id ?? -1],
    );
    if (!target[0]) continue;
    await q("UPDATE assignments SET user_id = $1, is_penalty = TRUE, origin = 'penalty' WHERE id = $2", [
      p.user_id,
      target[0].id,
    ]);
    await q("UPDATE penalties SET applied_assignment_id = $1 WHERE id = $2", [target[0].id, p.id]);
  }
}
