import Link from "next/link";
import { dismissNudges, markDone, nudge } from "@/app/actions/chores";
import { Icon } from "@/components/Icon";
import { Person, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { addDays, eachDay, isDay, mondayOf, shortDay, weekLabel } from "@/lib/dates";
import { pageContext } from "@/lib/page";
import { canStillFix } from "@/lib/votes";
import { vapidKeys } from "@/lib/push";
import { RemindersBanner } from "@/components/Reminders";
import { ASSIGNMENT_SELECT, slotName, type Assignment } from "@/lib/trades";

export const metadata = { title: "Week · chorbros" };

const ORIGIN_NOTE: Record<string, string> = { swap: "Swapped", cover: "Covering", wheel: "Wheel" };

export default async function WeekPage(props: PageProps<"/week">) {
  const ctx = await pageContext();
  const { user, today, settings } = ctx;
  const params = await props.searchParams;
  const w = typeof params.w === "string" && isDay(params.w) ? params.w : today;
  const mine = params.mine === "1" && user.role === "member";
  const monday = mondayOf(w);
  const sunday = addDays(monday, 6);
  const isMember = user.role === "member";

  const [rows, daysOff, notes, nudges, aways, fixVotes] = await Promise.all([
    db.query<Assignment>(`${ASSIGNMENT_SELECT} WHERE a.day BETWEEN $1 AND $2 ORDER BY a.day, c.sort, c.id, a.slot`, [monday, sunday]),
    db.query<{ day: string; reason: string }>("SELECT day, reason FROM days_off WHERE day BETWEEN $1 AND $2", [monday, sunday]),
    db.query<{ day: string; note: string }>("SELECT day, note FROM day_notes WHERE day BETWEEN $1 AND $2", [monday, sunday]),
    db.query<{ from_name: string; chore: string; slot_names: string[]; slot: number; day: string }>(
      `SELECT DISTINCT ON (n.assignment_id) u.name AS from_name, c.name AS chore, c.slot_names, a.slot, a.day
         FROM nudges n JOIN users u ON u.id = n.from_user
         JOIN assignments a ON a.id = n.assignment_id JOIN chores c ON c.id = a.chore_id
        WHERE n.to_user = $1 AND NOT n.seen AND a.status = 'pending'
        ORDER BY n.assignment_id, n.created_at DESC`,
      [user.id],
    ),
    db.query<{ day: string; name: string }>(
      "SELECT w.day, u.name FROM away w JOIN users u ON u.id = w.user_id WHERE w.day BETWEEN $1 AND $2 AND u.active ORDER BY u.name",
      [monday, sunday],
    ),
    db.query<{ id: number }>(
      "SELECT (payload->>'assignmentId')::int AS id FROM proposals WHERE status = 'open' AND kind = 'mark_done'",
    ),
  ]);
  const fixPending = new Set(fixVotes.map((v) => v.id));
  const awayOn = (day: string) => aways.filter((w) => w.day === day).map((w) => (w.name === user.name ? "You" : w.name));
  const offMap = new Map(daysOff.map((d) => [d.day, d.reason]));
  const noteMap = new Map(notes.map((n) => [n.day, n.note]));
  const planned = settings.generatedThrough ?? today;
  const qs = (next: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { w: monday === mondayOf(today) ? null : monday, mine: mine ? "1" : null, ...next };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/week?${s}` : "/week";
  };
  const here = qs({});

  return (
    <Shell user={user} badges={ctx.badges} topBar>
      <div className="stack" style={{ gap: 14 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
          <div className="stack" style={{ gap: 2 }}>
            <span className="kicker">{monday === mondayOf(today) ? "This week" : monday < today ? "Earlier" : "Coming up"}</span>
            <h1 className="h1">{weekLabel(monday)}</h1>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {isMember && (
              <Link href="/feedback" className="icon-btn" aria-label="Send feedback or request a feature">
                <Icon name="chat" />
              </Link>
            )}
            <Link href={qs({ w: addDays(monday, -7) })} className="icon-btn" aria-label="Previous week">
              <Icon name="left" strokeWidth={2} />
            </Link>
            <Link href={qs({ w: addDays(monday, 7) })} className="icon-btn" aria-label="Next week">
              <Icon name="right" strokeWidth={2} />
            </Link>
          </div>
        </div>
        {isMember && (
          <div className="segmented" role="group" aria-label="Show">
            <Link href={qs({ mine: null })} className={mine ? "" : "on"}>Everyone</Link>
            <Link href={qs({ mine: "1" })} className={mine ? "on" : ""}>Only mine</Link>
          </div>
        )}
      </div>

      {isMember && <RemindersBanner publicKey={(await vapidKeys()).publicKey} />}

      {nudges.length > 0 && (
        <div className="banner" role="status">
          <Icon name="bell" size={22} />
          <span className="grow">
            {nudges.map((n, i) => (
              <span key={i} style={{ display: "block" }}>
                <b>{n.from_name}</b> nudged you: {n.chore}
                {n.slot_names[n.slot] ? ` · ${n.slot_names[n.slot]}` : ""}
                {n.day === today ? "" : ` (${shortDay(n.day)})`}
              </span>
            ))}
          </span>
          <form action={dismissNudges}>
            <button className="btn sm">OK</button>
          </form>
        </div>
      )}

      <div className="stack">
        {eachDay(monday, sunday).map((day) => {
          const all = rows.filter((r) => r.day === day);
          const items = mine ? all.filter((r) => r.user_id === user.id) : all;
          const isToday = day === today;
          const past = day < today;
          const off = offMap.get(day);
          const note = noteMap.get(day);
          const doneCount = all.filter((r) => r.status === "done").length;
          const canChange = isMember && day >= today && off === undefined;

          if (off !== undefined && !items.length) {
            return (
              <section key={day} className="card">
                <div className="card-head">
                  <span>{shortDay(day)}{isToday ? " · Today" : ""}</span>
                  <span className="tag dark">Day off</span>
                </div>
                <div className="quiet-row" style={{ borderTop: "1px dashed var(--line)" }}>
                  No chores for anyone{off ? ` · ${off}` : ""}
                </div>
              </section>
            );
          }

          if (past && items.length && items.every((r) => r.status === "done")) {
            return (
              <section key={day} className="card quiet-row" style={{ fontFamily: "var(--display)", fontWeight: 700, fontSize: 16 }}>
                <span>{shortDay(day)}</span>
                <span className="person" style={{ color: "var(--green)", fontFamily: "var(--body)" }}>
                  <Icon name="check" size={18} strokeWidth={2.2} />
                  All done
                </span>
              </section>
            );
          }

          return (
            <section key={day} className={`card ${isToday ? "strong" : ""}`} style={isToday ? { borderWidth: 2 } : undefined}>
              <div className={`card-head ${isToday ? "today" : ""}`} style={past ? { color: "var(--muted)" } : undefined}>
                <span>{shortDay(day)}{isToday ? " · Today" : ""}</span>
                {isToday && all.length > 0 ? (
                  <span className="meta">{doneCount} of {all.length} done</span>
                ) : canChange ? (
                  <Link href={`/day/${day}`} className="meta" style={{ minHeight: 44, display: "grid", placeItems: "center" }}>
                    Change
                  </Link>
                ) : null}
              </div>
              {awayOn(day).length > 0 && (
                <div className="away-line">Away: {awayOn(day).join(", ")}</div>
              )}
              {!items.length && (
                <div className="quiet-row" style={{ borderTop: "1px dashed var(--line)" }}>
                  {day > planned
                    ? "Not planned yet. Plans appear 3 weeks ahead."
                    : mine && all.length
                      ? "Nothing for you"
                      : `No chores${note ? ` · ${note}` : ""}`}
                </div>
              )}
              {items.map((a) => {
                const isMine = a.user_id === user.id;
                const name = slotName(a);
                const sub =
                  a.status === "missed"
                    ? `Missed${settings.penaltyOn && a.user_id ? " · +1 next week" : ""}`
                    : [name, ORIGIN_NOTE[a.origin]].filter(Boolean).join(" · ");
                return (
                  <div key={a.id} className={`row ${isMine && a.status !== "missed" ? "mine" : ""}`}>
                    <Link href={`/a/${a.id}`} className="row-link">
                      <Icon name={a.icon} />
                      <span className="grow">
                        <span className="row-title" style={{ display: "block" }}>{a.chore_name}</span>
                        {sub && <span className={`row-sub ${a.status === "missed" ? "bad" : ""}`}>{sub}</span>}
                      </span>
                      {a.is_penalty && a.status === "pending" && <span className="tag red">Extra turn</span>}
                      <Person name={a.user_name} color={a.user_color} you={isMine} />
                    </Link>
                    {a.status === "done" ? (
                      <span className="check" aria-label="Done"><Icon name="check" strokeWidth={2.2} /></span>
                    ) : a.status === "missed" && isMine && fixPending.has(a.id) ? (
                      <span className="tag">Vote sent</span>
                    ) : a.status === "missed" && isMine && isMember && canStillFix(a.day, today) ? (
                      <Link href={`/a/${a.id}`} className="btn sm" style={{ minHeight: 40, padding: "0 10px" }}>I did it</Link>
                    ) : a.status === "missed" ? (
                      <span className="check bad" aria-label="Missed"><Icon name="alert" strokeWidth={2} /></span>
                    ) : isMine && day <= today ? (
                      <form action={markDone}>
                        <input type="hidden" name="assignment" value={a.id} />
                        <input type="hidden" name="back" value={here} />
                        <button className="done-btn"><Icon name="check" size={18} strokeWidth={2.4} />Done</button>
                      </form>
                    ) : isMember && !isMine && a.user_id && day <= today ? (
                      <form action={nudge}>
                        <input type="hidden" name="assignment" value={a.id} />
                        <input type="hidden" name="back" value={here} />
                        <button className="icon-btn" aria-label={`Nudge ${a.user_name}`}><Icon name="bell" /></button>
                      </form>
                    ) : null}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </Shell>
  );
}
