// All "days" are 'YYYY-MM-DD' strings in the house timezone. Arithmetic is
// done in UTC so it never shifts across daylight-saving changes.

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DOW_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const WEEKDAYS = DOW;
export const WEEKDAYS_LONG = DOW_LONG;

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);

export function safeTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

export function todayIn(tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTimezone(tz),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function isDay(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = toDate(s);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(day: string, n: number): string {
  const d = toDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday = 0 … Sunday = 6 */
export function weekday(day: string): number {
  return (toDate(day).getUTCDay() + 6) % 7;
}

export function mondayOf(day: string): string {
  return addDays(day, -weekday(day));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** The scheduler always plans three weeks: this week and the two after it. */
export function horizonFor(today: string): string {
  return addDays(mondayOf(today), 20);
}

export const CYCLE_DAYS = 21;

/** First day of the 3-week cycle `day` falls in. Cycles start on `anchor` (a Monday). */
export function cycleStart(day: string, anchor: string): string {
  const weeks = Math.floor(daysBetween(anchor, mondayOf(day)) / 7);
  return addDays(anchor, Math.floor(weeks / 3) * CYCLE_DAYS);
}

const dayNum = (day: string) => toDate(day).getUTCDate();
const month = (day: string) => toDate(day).getUTCMonth();

/** "Mon 30" */
export function shortDay(day: string) {
  return `${DOW[weekday(day)]} ${dayNum(day)}`;
}

/** "Friday, Dec 4" */
export function longDay(day: string) {
  return `${DOW_LONG[weekday(day)]}, ${MONTHS[month(day)]} ${dayNum(day)}`;
}

/** "Sat 12 Dec" */
export function dayMonth(day: string) {
  return `${DOW[weekday(day)]} ${dayNum(day)} ${MONTHS[month(day)]}`;
}

/** "Nov 30 – Dec 6" */
export function weekLabel(monday: string) {
  const sunday = addDays(monday, 6);
  const a = `${MONTHS[month(monday)]} ${dayNum(monday)}`;
  const b = month(sunday) === month(monday) ? `${dayNum(sunday)}` : `${MONTHS[month(sunday)]} ${dayNum(sunday)}`;
  return `${a} – ${b}`;
}

/** "Sat 12 – Sun 13 Dec" or "Sat 12 Dec" */
export function rangeLabel(from: string, to: string) {
  if (from === to) return dayMonth(from);
  const sameMonth = month(from) === month(to);
  return `${DOW[weekday(from)]} ${dayNum(from)}${sameMonth ? "" : ` ${MONTHS[month(from)]}`} – ${dayMonth(to)}`;
}

export function monthLabel(year: number, monthIndex: number) {
  return `${MONTHS_LONG[monthIndex]} ${year}`;
}

function timeIn(date: Date, tz: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: safeTimezone(tz),
    hour: "numeric",
    minute: "2-digit",
  })
    .format(date)
    .toLowerCase();
}

function dayOfDate(date: Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTimezone(tz),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** "Active now", "Today, 2:05 pm", "Yesterday", "12 days ago", "Never" */
export function lastSeenLabel(date: Date | null, tz: string, today: string) {
  if (!date) return "Never";
  if (Date.now() - date.getTime() < 5 * 60_000) return "Active now";
  const d = dayOfDate(date, tz);
  const ago = daysBetween(d, today);
  if (ago <= 0) return `Today, ${timeIn(date, tz)}`;
  if (ago === 1) return "Yesterday";
  return `${ago} days ago`;
}

/** Short stamp for activity lists: "2:05 pm", "Yesterday", "Mon", "Nov 12" */
export function stampLabel(date: Date, tz: string, today: string) {
  const d = dayOfDate(date, tz);
  const ago = daysBetween(d, today);
  if (ago <= 0) return timeIn(date, tz);
  if (ago === 1) return "Yesterday";
  if (ago < 7) return DOW[weekday(d)];
  return `${MONTHS[month(d)]} ${dayNum(d)}`;
}
