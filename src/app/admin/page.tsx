import Link from "next/link";
import { markFeedback, saveRules } from "@/app/actions/admin";
import { Stepper, SubmitButton } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Avatar, SectionTitle, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { addDays, daysBetween, eachDay, lastSeenLabel, stampLabel } from "@/lib/dates";
import { pageContext } from "@/lib/page";
import { required, type Payload } from "@/lib/votes";

export const metadata = { title: "Admin · chorbros" };

const FEEDBACK_KIND: Record<string, { label: string; cls: string }> = {
  feedback: { label: "Feedback", cls: "" },
  idea: { label: "New idea", cls: "" },
  problem: { label: "Problem", cls: "red" },
};

export default async function AdminPage() {
  const ctx = await pageContext({ role: "admin" });
  const { user, settings, today } = ctx;
  const tz = settings.timezone;
  const monthStart = `${today.slice(0, 7)}-01`;
  const fortnight = eachDay(addDays(today, -13), today);

  const [people, visits, stats, feedback, open, activity, reminders] = await Promise.all([
    db.query<{ id: number; name: string; color: string; active: boolean; last_seen_at: Date | null }>(
      "SELECT id, name, color, active, last_seen_at FROM users WHERE role = 'member' ORDER BY active DESC, created_at, id",
    ),
    db.query<{ user_id: number; day: string; count: number }>(
      "SELECT user_id, day, count FROM visits WHERE day >= $1",
      [fortnight[0]],
    ),
    db.query<{ user_id: number; done: number; missed: number }>(
      `SELECT user_id,
              COUNT(*) FILTER (WHERE status = 'done')::int AS done,
              COUNT(*) FILTER (WHERE status = 'missed')::int AS missed
         FROM assignments WHERE day >= $1 AND day <= $2 AND user_id IS NOT NULL GROUP BY user_id`,
      [monthStart, today],
    ),
    db.query<{ id: number; kind: string; message: string; status: string; created_at: Date; name: string | null; color: string | null }>(
      `SELECT f.id, f.kind, f.message, f.status, f.created_at, u.name, u.color
         FROM feedback f LEFT JOIN users u ON u.id = f.user_id
        WHERE f.status <> 'done' ORDER BY f.created_at DESC LIMIT 20`,
    ),
    db.query<{ id: number; kind: Payload["kind"]; summary: string; yes: number; voted: number }>(
      `SELECT p.id, p.kind, p.summary,
              (SELECT COUNT(*)::int FROM votes v WHERE v.proposal_id = p.id AND v.yes) AS yes,
              (SELECT COUNT(*)::int FROM votes v WHERE v.proposal_id = p.id) AS voted
         FROM proposals p WHERE p.status = 'open' ORDER BY p.created_at`,
    ),
    db.query<{ at: Date; text: string; name: string | null }>(
      "SELECT a.at, a.text, u.name FROM activity a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.at DESC LIMIT 15",
    ),
    db.query<{ user_id: number }>("SELECT DISTINCT user_id FROM push_subscriptions"),
  ]);
  const remindersOn = new Set(reminders.map((r) => r.user_id));
  const withReminders = people.filter((p) => p.active && remindersOn.has(p.id));
  const withoutReminders = people.filter((p) => p.active && !remindersOn.has(p.id));

  const active = people.filter((p) => p.active);
  const openedToday = new Set(visits.filter((v) => v.day === today).map((v) => v.user_id));
  const totalDone = stats.reduce((s, r) => s + r.done, 0);
  const totalMissed = stats.reduce((s, r) => s + r.missed, 0);
  const pct = totalDone + totalMissed ? Math.round((100 * totalDone) / (totalDone + totalMissed)) : null;

  const statusColor = (d: Date | null) => {
    if (!d) return "var(--red)";
    const ago = daysBetween(new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d), today);
    return ago <= 0 ? "var(--green)" : ago <= 3 ? "var(--amber)" : "var(--red)";
  };

  return (
    <Shell user={user} badges={ctx.badges} topBar>
      <div className="stack" style={{ gap: 4 }}>
        <h1 className="h1">Admin</h1>
        <span className="muted">How the flat is doing. The roommates handle the rest.</span>
      </div>

      <div className="grid-3">
        <div className="stat">
          <span className="num">{[...openedToday].filter((id) => active.some((p) => p.id === id)).length}/{active.length}</span>
          <span className="tiny">opened the app today</span>
        </div>
        <div className="stat">
          <span className="num">{pct === null ? "–" : `${pct}%`}</span>
          <span className="tiny">chores done this month</span>
        </div>
        <div className="stat">
          <span className="num" style={{ color: totalMissed ? "var(--red)" : undefined }}>{totalMissed}</span>
          <span className="tiny">missed this month</span>
        </div>
      </div>

      <section className="stack">
        <SectionTitle>Who&apos;s using it · last 14 days</SectionTitle>
        {people.some((p) => p.active) && (
          <div className="card pad" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Icon name="bell" size={22} />
            <span className="grow small">
              <b>
                Reminders on for {withReminders.length} of {withReminders.length + withoutReminders.length}
              </b>
              {withReminders.length > 0 && <>: {withReminders.map((p) => p.name).join(", ")}</>}
              {withoutReminders.length > 0 && (
                <span className="muted" style={{ display: "block" }}>
                  Off: {withoutReminders.map((p) => p.name).join(", ")}. They can turn it on under their name → Reminders.
                </span>
              )}
            </span>
          </div>
        )}
        <div className="card">
          {people.map((p) => {
            const s = stats.find((r) => r.user_id === p.id);
            const days = fortnight.map((d) => visits.find((v) => v.user_id === p.id && v.day === d)?.count ?? 0);
            const opened = days.filter(Boolean).length;
            return (
              <div key={p.id} className="list-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10, opacity: p.active ? 1 : 0.55 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Avatar name={p.name} color={p.color} size="lg" />
                  <span className="grow">
                    <span style={{ display: "block", fontWeight: 700 }}>{p.name}{p.active ? "" : " (removed)"}</span>
                    <span className="tiny" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, color: statusColor(p.last_seen_at) }}>
                      <span className="status-dot" />
                      {lastSeenLabel(p.last_seen_at, tz, today)}
                    </span>
                    {p.active && (
                      <span
                        className={`tag ${remindersOn.has(p.id) ? "green" : ""}`}
                        style={{ marginTop: 6, width: "fit-content" }}
                      >
                        <Icon name="bell" size={13} strokeWidth={2.2} />
                        Reminders {remindersOn.has(p.id) ? "on" : "off"}
                      </span>
                    )}
                  </span>
                  <span className="tiny muted" style={{ textAlign: "right" }}>
                    <b style={{ color: "var(--ink)" }}>{s?.done ?? 0}</b> done
                    <br />
                    <b style={{ color: s?.missed ? "var(--red)" : "var(--ink)" }}>{s?.missed ?? 0}</b> missed
                  </span>
                  <Link href={`/admin/people/${p.id}`} className="icon-btn ghost" aria-label={`Manage ${p.name}`}>
                    <Icon name="more" />
                  </Link>
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 12 }}>
                  <div className="bars" role="img" aria-label={`Opened the app on ${opened} of the last 14 days`}>
                    {days.map((n, i) => (
                      <span key={i} className={n ? "on" : ""} style={{ height: n ? Math.min(32, 6 + n * 5) : 3 }} />
                    ))}
                  </div>
                  <span className="tiny muted" style={{ width: 96, textAlign: "right" }}>Opened {opened} of 14 days</span>
                </div>
              </div>
            );
          })}
          {!people.length && <div className="quiet-row">Nobody yet. Add the roommates below.</div>}
        </div>
      </section>

      <section className="stack">
        <SectionTitle>
          Feedback &amp; ideas {feedback.filter((f) => f.status === "new").length > 0 && (
            <span className="badge" style={{ marginLeft: 4, verticalAlign: 1 }}>{feedback.filter((f) => f.status === "new").length}</span>
          )}
        </SectionTitle>
        <div className="card">
          {feedback.map((f) => (
            <article key={f.id} className="list-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Avatar name={f.name} color={f.color} />
                <b className="small">{f.name ?? "Someone"}</b>
                <span className={`tag ${FEEDBACK_KIND[f.kind]?.cls ?? ""}`}>{FEEDBACK_KIND[f.kind]?.label ?? f.kind}</span>
                <span className="tiny muted" style={{ marginLeft: "auto" }}>{stampLabel(f.created_at, tz, today)}</span>
              </div>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>{f.message}</p>
              <div style={{ display: "flex", gap: 8 }}>
                {f.status === "new" && (
                  <form action={markFeedback}>
                    <input type="hidden" name="feedback" value={f.id} />
                    <input type="hidden" name="status" value="seen" />
                    <button className="btn sm">Mark seen</button>
                  </form>
                )}
                <form action={markFeedback}>
                  <input type="hidden" name="feedback" value={f.id} />
                  <input type="hidden" name="status" value="done" />
                  <button className="btn primary sm">Mark done</button>
                </form>
              </div>
            </article>
          ))}
          {!feedback.length && <div className="quiet-row">Nothing new.</div>}
        </div>
      </section>

      <section className="stack">
        <SectionTitle>Open votes</SectionTitle>
        <div className="card">
          {open.map((p) => (
            <Link key={p.id} href="/votes" className="list-row link">
              <span className="grow">
                <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>{p.summary}</span>
                <span className="tiny muted">Needs {required(p.kind, active.length)} yes · {active.length - p.voted} still to vote</span>
              </span>
              <span className="num">{p.yes}/{active.length}</span>
            </Link>
          ))}
          {!open.length && <div className="quiet-row">No open votes.</div>}
        </div>
      </section>

      <section className="stack">
        <div className="stack" style={{ gap: 2 }}>
          <SectionTitle>Big changes</SectionTitle>
          <span className="small muted">Only you can do these.</span>
        </div>
        <div className="card">
          <Link href="/admin/people/new" className="list-row link" style={{ minHeight: 56 }}>
            <Icon name="userPlus" size={22} />
            <span className="grow" style={{ fontWeight: 600 }}>Add a person</span>
            <Icon name="right" size={18} color="var(--muted)" />
          </Link>
          <Link href="/chores" className="list-row link" style={{ minHeight: 56 }}>
            <Icon name="list" size={22} />
            <span className="grow" style={{ fontWeight: 600 }}>Set up chores</span>
            <Icon name="right" size={18} color="var(--muted)" />
          </Link>
          <Link href="/account" className="list-row link" style={{ minHeight: 56 }}>
            <Icon name="lock" size={22} />
            <span className="grow" style={{ fontWeight: 600 }}>My password &amp; sign out</span>
            <Icon name="right" size={18} color="var(--muted)" />
          </Link>
        </div>
        <form action={saveRules} className="card">
          <Stepper name="max_per_day" label="Most chores a day" sub="Per person" initial={settings.maxPerDay} min={1} max={4} />
          <label className="check-row">
            <span className="grow" style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontWeight: 600 }}>Missed chore penalty</span>
              <span className="tiny muted">1 extra turn the next week</span>
            </span>
            <input type="checkbox" name="penalty_on" defaultChecked={settings.penaltyOn} />
          </label>
          <div className="list-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
            <label htmlFor="timezone" className="label">House timezone</label>
            <input id="timezone" name="timezone" className="input" defaultValue={settings.timezone} style={{ height: 48, fontSize: 16 }} />
          </div>
          <div className="list-row">
            <SubmitButton pendingText="Saving…">Save house rules</SubmitButton>
          </div>
        </form>
      </section>

      <section className="stack">
        <SectionTitle>Recent activity</SectionTitle>
        <div className="card">
          {activity.map((a, i) => (
            <div key={i} className="list-row small" style={{ alignItems: "flex-start" }}>
              <span className="muted" style={{ width: 72, flex: "none" }}>{stampLabel(a.at, tz, today)}</span>
              <span>{a.name && <b>{a.name} </b>}{a.text}</span>
            </div>
          ))}
          {!activity.length && <div className="quiet-row">Nothing yet.</div>}
        </div>
      </section>
    </Shell>
  );
}
