import { db } from "./db";
import { safeTimezone, todayIn } from "./dates";
import { runMaintenance } from "./maintenance";
import { pushToUser } from "./push";
import { getSettings, setSetting } from "./settings";

export type ReminderKind = "morning" | "evening";

/** Local hours each reminder is allowed to go out, so a stray call can't wake anyone up. */
const WINDOW: Record<ReminderKind, [number, number]> = { morning: [6, 13], evening: [16, 23] };

function localHour(tz: string) {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: safeTimezone(tz), hour: "2-digit", hour12: false }).format(new Date()),
  );
}

function list(items: string[]) {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Morning: "Today you're on Dishes · Lunch". Evening: a nudge for anything
 * still not ticked off. Sent at most once a day each, only to people who
 * turned reminders on.
 */
export async function sendDailyReminders(kind: ReminderKind) {
  const settings = await getSettings();
  const today = todayIn(settings.timezone);
  const hour = localHour(settings.timezone);
  const [from, to] = WINDOW[kind];
  if (hour < from || hour > to) return { kind, skipped: `outside ${from}:00–${to}:59 house time`, hour };

  const claimed = await db.tx(async (q) => {
    await q("SELECT pg_advisory_xact_lock(30205)");
    const [row] = await q<{ value: string }>("SELECT value FROM settings WHERE key = $1", [`reminded_${kind}`]);
    if (row?.value === today) return false;
    await setSetting(q, `reminded_${kind}`, today);
    return true;
  });
  if (!claimed) return { kind, skipped: "already sent today" };

  await runMaintenance(today);
  const rows = await db.query<{ user_id: number; chore: string; slot_names: string[]; slot: number }>(
    `SELECT a.user_id, c.name AS chore, c.slot_names, a.slot
       FROM assignments a JOIN chores c ON c.id = a.chore_id JOIN users u ON u.id = a.user_id
      WHERE a.day = $1 AND a.status = 'pending' AND u.active
        AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = a.user_id)
      ORDER BY a.user_id, c.sort, a.slot`,
    [today],
  );
  const byUser = new Map<number, string[]>();
  for (const r of rows) {
    const label = r.slot_names[r.slot]?.trim() ? `${r.chore} · ${r.slot_names[r.slot].trim()}` : r.chore;
    byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), label]);
  }

  let sent = 0;
  for (const [userId, chores] of byUser) {
    sent += await pushToUser(
      userId,
      kind === "morning"
        ? { title: "Today you're on", body: `${list(chores)}. Tick it off in chorbros when it's done.`, url: "/week", tag: "daily" }
        : {
            title: "Don't forget your chore",
            body: `${list(chores)} ${chores.length > 1 ? "aren't" : "isn't"} ticked off yet.`,
            url: "/week",
            tag: "daily",
          },
    );
  }
  return { kind, people: byUser.size, sent };
}
