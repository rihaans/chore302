import type { Q } from "./db";
import { addDays, cycleStart, mondayOf, weekday } from "./dates";
import { setSetting } from "./settings";

/*
 * How turns are handed out
 * ------------------------
 * Each day is planned as a whole: every way of handing out that day's slots
 * to the people who are around is scored, and the best one wins. In order of
 * importance:
 *
 *   1. Hard rules: nobody over the daily limit (1 by default), no "never give
 *      with" clashes. (Only broken if there's truly nobody else.)
 *   2. Variety: nobody does the same slot two days running. If you had lunch
 *      dishes yesterday you get dinner (or something else) today.
 *   3. Rare chores (fewer slots a week than people, e.g. cleaning twice a
 *      week) go to whoever has had the fewest turns of them, so they rotate
 *      evenly.
 *   4. Everyone ends each 3-week cycle with the same number of chores.
 *   5. Frequent chores (e.g. dishes) are shared evenly by turn count.
 *   6. Otherwise it walks each chore's order.
 *
 * Per-chore turn counts start from a "base" set when someone joins, so
 * newcomers start level. Someone who's away is credited their share of each
 * slot they miss, so they aren't handed a pile of chores when they're back.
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
  existing: PlanExisting[]; // assignments already made (the day before `from` onwards) that we keep
  history: Map<string, number>; // `${choreId}:${userId}` -> rotation turns before `from`
  /** First Monday of the house's first 3-week cycle (cycles repeat from here). */
  cycleAnchor?: string;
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

/** How much each rule weighs when comparing ways to hand out a day. */
const COST = { hardRule: 1000, sameSlotAsYesterday: 5, rareChoreTurn: 4, cycleTotal: 3, choreTurn: 1, order: 0.01 };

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
  // Who actually does each slot, for the "not the same slot two days running" rule.
  const doerOf = new Map<string, number>();
  for (const e of input.existing) if (e.userId != null) doerOf.set(`${e.day}:${e.choreId}:${e.slot}`, e.userId);
  const penalties = input.penalties.map((p) => ({ ...p, used: false }));
  const perWeek = (c: PlanChore) => c.counts.reduce((sum, n) => sum + n, 0);
  const rare = new Set(
    input.chores
      .filter((c) => perWeek(c) < (input.members.get(c.id) ?? []).filter((m) => input.activeUsers.has(m.userId)).length)
      .map((c) => c.id),
  );
  const chores = [...input.chores].sort((a, b) => a.sort - b.sort || a.id - b.id);

  // Chores per person in each 3-week cycle (counted for whose turn it was).
  const anchor = input.cycleAnchor ?? mondayOf(input.from);
  const cycleLoad = new Map<string, number>();
  const cycleTotal = (day: string, userId: number) => cycleLoad.get(`${cycleStart(day, anchor)}:${userId}`) ?? 0;
  const creditCycle = (day: string, userId: number, amount: number) => {
    const k = `${cycleStart(day, anchor)}:${userId}`;
    cycleLoad.set(k, (cycleLoad.get(k) ?? 0) + amount);
  };
  /** People away that day get their share of the slot, so they don't owe it later. */
  const creditAway = (choreId: number, day: string) => {
    const members = (input.members.get(choreId) ?? []).filter((m) => input.activeUsers.has(m.userId));
    const awayIds = members.filter((m) => input.away.has(`${day}:${m.userId}`)).map((m) => m.userId);
    const present = members.length - awayIds.length;
    if (!awayIds.length || !present) return;
    for (const u of awayIds) creditCycle(day, u, 1 / present);
  };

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

  /** Picks whose turn each open slot of the day is, by trying the combinations. */
  const planDay = (day: string, open: { chore: PlanChore; slot: number }[]): (number | null)[] => {
    const yesterday = addDays(day, -1);
    const candidates = open.map(({ chore }) =>
      (input.members.get(chore.id) ?? []).filter((m) => available(m.userId, day)).map((m) => m.userId),
    );
    const minTurns = new Map<number, number>();
    for (const [i, { chore }] of open.entries()) {
      const ts = candidates[i].map((u) => turns.get(`${chore.id}:${u}`) ?? 0);
      if (ts.length) minTurns.set(chore.id, Math.min(...ts));
    }
    const everyone = [...new Set(candidates.flat())];
    const minCycle = everyone.length ? Math.min(...everyone.map((u) => cycleTotal(day, u))) : 0;

    const addedLoad = new Map<number, number>();
    const addedTurns = new Map<string, number>();
    const addedChores = new Map<number, number[]>();

    const cost = (i: number, u: number) => {
      const { chore, slot } = open[i];
      let c = 0;
      const today = (load.get(`${day}:${u}`) ?? 0) + (addedLoad.get(u) ?? 0);
      if (today >= input.maxPerDay) c += COST.hardRule * (today - input.maxPerDay + 1);
      const clashes = input.conflicts.get(chore.id);
      if (clashes) {
        const mine = [...(dayChores.get(`${day}:${u}`) ?? []), ...(addedChores.get(u) ?? [])];
        if (mine.some((x) => clashes.has(x))) c += COST.hardRule;
      }
      if (doerOf.get(`${yesterday}:${chore.id}:${slot}`) === u) c += COST.sameSlotAsYesterday;
      const extraTurns =
        (turns.get(`${chore.id}:${u}`) ?? 0) + (addedTurns.get(`${chore.id}:${u}`) ?? 0) - (minTurns.get(chore.id) ?? 0);
      c += (rare.has(chore.id) ? COST.rareChoreTurn : COST.choreTurn) * extraTurns;
      c += COST.cycleTotal * (cycleTotal(day, u) + (addedLoad.get(u) ?? 0) - minCycle);
      const members = input.members.get(chore.id) ?? [];
      const lastIndex = members.findIndex((m) => m.userId === last.get(chore.id));
      const index = members.findIndex((m) => m.userId === u);
      c += COST.order * ((index - lastIndex - 1 + members.length) % members.length); // walks the order on ties
      return c;
    };

    let best = Infinity;
    let bestPick: (number | null)[] = open.map(() => null);
    const pick: (number | null)[] = [];
    const search = (i: number, total: number) => {
      if (total >= best) return;
      if (i === open.length) {
        best = total;
        bestPick = [...pick];
        return;
      }
      if (!candidates[i].length) {
        pick[i] = null;
        search(i + 1, total);
        return;
      }
      const choreId = open[i].chore.id;
      const options = candidates[i].map((u) => ({ u, c: cost(i, u) })).sort((a, b) => a.c - b.c);
      for (const { u, c } of options) {
        pick[i] = u;
        addedLoad.set(u, (addedLoad.get(u) ?? 0) + 1);
        addedTurns.set(`${choreId}:${u}`, (addedTurns.get(`${choreId}:${u}`) ?? 0) + 1);
        addedChores.set(u, [...(addedChores.get(u) ?? []), choreId]);
        search(i + 1, total + c);
        addedLoad.set(u, addedLoad.get(u)! - 1);
        addedTurns.set(`${choreId}:${u}`, addedTurns.get(`${choreId}:${u}`)! - 1);
        addedChores.set(u, addedChores.get(u)!.slice(0, -1));
      }
    };
    search(0, 0);
    return bestPick;
  };

  const takePenalty = (choreId: number, slot: number, day: string, rotationUser: number, busyToday: Set<number>) => {
    const members = new Set((input.members.get(choreId) ?? []).map((m) => m.userId));
    const yesterdaysDoer = doerOf.get(`${addDays(day, -1)}:${choreId}:${slot}`);
    const candidates = penalties
      .filter(
        (p) =>
          !p.used &&
          p.earliestDay <= day &&
          p.userId !== rotationUser &&
          p.userId !== yesterdaysDoer &&
          !busyToday.has(p.userId) &&
          members.has(p.userId) &&
          available(p.userId, day) &&
          canTake(p.userId, day, choreId),
      )
      .sort((a, b) => Number(b.choreId === choreId) - Number(a.choreId === choreId) || a.id - b.id);
    const p = candidates[0];
    if (p) p.used = true;
    return p ?? null;
  };

  // Earlier days of the current cycle: they only count towards its totals.
  for (let day = cycleStart(input.from, anchor); day < input.from; day = addDays(day, 1)) {
    if (input.daysOff.has(day)) continue;
    for (const chore of chores) {
      if (chore.startDay > day) continue;
      const n = slotCount(chore, day, input.overrides);
      for (let slot = 0; slot < n; slot++) {
        const e = existing.get(`${day}:${chore.id}:${slot}`);
        if (e?.rotationUserId != null) creditCycle(day, e.rotationUserId, 1);
        creditAway(chore.id, day);
      }
    }
  }

  for (let day = input.from; day <= input.to; day = addDays(day, 1)) {
    if (input.daysOff.has(day)) continue;
    for (const e of input.existing) if (e.day === day && e.userId != null) addLoad(day, e.userId, e.choreId);

    const open: { chore: PlanChore; slot: number }[] = [];
    for (const chore of chores) {
      if (chore.startDay > day) continue;
      const n = slotCount(chore, day, input.overrides);
      for (let slot = 0; slot < n; slot++) {
        creditAway(chore.id, day);
        const kept = existing.get(`${day}:${chore.id}:${slot}`);
        if (kept) {
          if (kept.rotationUserId != null) {
            bump(chore.id, kept.rotationUserId);
            creditCycle(day, kept.rotationUserId, 1);
          }
        } else {
          open.push({ chore, slot });
        }
      }
    }

    const picks = planDay(day, open);
    const busyToday = new Set(picks.filter((u): u is number => u != null));
    for (const [i, { chore, slot }] of open.entries()) {
      const rotationUser = picks[i];
      if (rotationUser == null) {
        out.push({ day, choreId: chore.id, slot, userId: null, rotationUserId: null, isPenalty: false, penaltyId: null });
        continue;
      }
      const penalty = takePenalty(chore.id, slot, day, rotationUser, busyToday);
      const doer = penalty ? penalty.userId : rotationUser;
      bump(chore.id, rotationUser);
      // Totals follow whose turn it was, so a penalty stays a genuine extra chore.
      creditCycle(day, rotationUser, 1);
      addLoad(day, doer, chore.id);
      doerOf.set(`${day}:${chore.id}:${slot}`, doer);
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
  // Cycles start on the Monday of the house's first chore. Totals need the
  // days of the current cycle that are already planned or done.
  const [first] = await q<{ start: string | null }>("SELECT MIN(start_day) AS start FROM chores");
  const cycleAnchor = mondayOf(first?.start ?? from);
  // Also the day before `from`, so "not the same slot two days running" sees it.
  const cycleFrom = cycleStart(from, cycleAnchor);
  const dayBefore = addDays(from, -1);
  const periodStart = dayBefore < cycleFrom ? dayBefore : cycleFrom;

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
    (await q<{ day: string }>("SELECT day FROM days_off WHERE day BETWEEN $1 AND $2", [periodStart, to])).map((r) => r.day),
  );
  const overrides = await loadOverrides(q, periodStart, to);
  const away = new Set(
    (await q<{ day: string; user_id: number }>("SELECT day, user_id FROM away WHERE day BETWEEN $1 AND $2", [periodStart, to])).map(
      (r) => `${r.day}:${r.user_id}`,
    ),
  );
  const existing = (
    await q<{ day: string; chore_id: number; slot: number; user_id: number | null; rotation_user_id: number | null }>(
      "SELECT day, chore_id, slot, user_id, rotation_user_id FROM assignments WHERE day BETWEEN $1 AND $2",
      [periodStart, to],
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
    cycleAnchor, from, to, chores, members, conflicts, activeUsers, daysOff, overrides, away,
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
