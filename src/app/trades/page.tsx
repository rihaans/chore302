import Link from "next/link";
import { respondTrade } from "@/app/actions/house";
import { SubmitButton } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Avatar, SectionTitle, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { shortDay, stampLabel } from "@/lib/dates";
import { pageContext } from "@/lib/page";
import { ASSIGNMENT_SELECT, slotName, type Assignment } from "@/lib/trades";

export const metadata = { title: "Trades · chorbros" };

type TradeView = {
  id: number;
  kind: "swap" | "cover" | "spin";
  status: string;
  from_user: number;
  to_user: number;
  from_label: string;
  to_label: string;
  from_name: string;
  from_color: string;
  to_name: string;
  to_color: string;
  loser_name: string | null;
  resolved_at: Date | null;
};

const TRADE_SELECT = `
  SELECT t.id, t.kind, t.status, t.from_user, t.to_user, t.from_label, t.to_label, t.resolved_at,
         f.name AS from_name, f.color AS from_color, o.name AS to_name, o.color AS to_color, l.name AS loser_name
    FROM trades t
    JOIN users f ON f.id = t.from_user
    JOIN users o ON o.id = t.to_user
    LEFT JOIN users l ON l.id = t.loser`;

function Choice({ label, who, text }: { label: string; who: string; text: string }) {
  const [day, ...rest] = text.split(" · ");
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 2 }}>
      <span className="tiny muted" style={{ fontWeight: 600 }}>{label === "you" ? "You do" : `${who} does`}</span>
      <span style={{ fontSize: 15, fontWeight: 700 }}>{day}</span>
      <span className="tiny muted">{rest.join(" · ")}</span>
    </div>
  );
}

export default async function TradesPage() {
  const ctx = await pageContext({ role: "member" });
  const { user, today, settings } = ctx;

  const [mine, incoming, ready, outgoing, covers, history] = await Promise.all([
    db.query<Assignment>(
      `${ASSIGNMENT_SELECT}
        WHERE a.user_id = $1 AND a.status = 'pending' AND a.day >= $2
          AND NOT EXISTS (SELECT 1 FROM trades t WHERE t.status IN ('pending', 'accepted')
                           AND (t.from_assignment = a.id OR t.to_assignment = a.id))
        ORDER BY a.day, c.sort, a.slot LIMIT 10`,
      [user.id, today],
    ),
    db.query<TradeView>(`${TRADE_SELECT} WHERE t.status = 'pending' AND t.to_user = $1 ORDER BY t.created_at`, [user.id]),
    db.query<TradeView>(
      `${TRADE_SELECT} WHERE t.kind = 'spin' AND t.status = 'accepted' AND t.loser IS NULL AND (t.from_user = $1 OR t.to_user = $1)`,
      [user.id],
    ),
    db.query<TradeView>(`${TRADE_SELECT} WHERE t.status = 'pending' AND t.from_user = $1 ORDER BY t.created_at`, [user.id]),
    db.query<{ from_user: number; to_user: number; n: number }>(
      `SELECT from_user, to_user, COUNT(*)::int AS n FROM trades
        WHERE kind = 'cover' AND status = 'done' AND (from_user = $1 OR to_user = $1)
        GROUP BY from_user, to_user`,
      [user.id],
    ),
    db.query<TradeView>(`${TRADE_SELECT} WHERE t.kind = 'spin' AND t.status = 'done' ORDER BY t.resolved_at DESC LIMIT 5`),
  ]);

  // Positive = they owe you, negative = you owe them.
  const balance = new Map<number, number>();
  for (const c of covers) {
    if (c.to_user === user.id) balance.set(c.from_user, (balance.get(c.from_user) ?? 0) + c.n);
    else balance.set(c.to_user, (balance.get(c.to_user) ?? 0) - c.n);
  }
  const others = await db.query<{ id: number; name: string; color: string }>(
    "SELECT id, name, color FROM users WHERE role = 'member' AND id <> $1",
    [user.id],
  );
  const owes = others
    .map((o) => ({ ...o, n: balance.get(o.id) ?? 0 }))
    .filter((o) => o.n !== 0);

  return (
    <Shell user={user} badges={ctx.badges} topBar>
      <h1 className="h1">Trades</h1>

      {ready.length > 0 && (
        <section className="stack">
          <SectionTitle>Ready to spin</SectionTitle>
          {ready.map((t) => (
            <Link key={t.id} href={`/wheel/${t.id}`} className="option dark">
              <Icon name="wheel" size={24} />
              <span>
                <span className="t">{t.from_name} vs {t.to_name}</span>
                <span className="s">Both said yes. Tap to spin.</span>
              </span>
            </Link>
          ))}
        </section>
      )}

      <section className="stack">
        <SectionTitle>Waiting for you</SectionTitle>
        {incoming.length === 0 && <p className="lead">Nothing waiting. When someone asks for a swap, a cover or a spin, it shows up here.</p>}
        {incoming.map((t) => (
          <article key={t.id} className={`card pad ${t.kind === "spin" ? "strong" : ""}`}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Avatar name={t.from_name} color={t.from_color} size="md" />
              <span>
                <b>{t.from_name}</b>{" "}
                {t.kind === "swap" ? "wants to swap" : t.kind === "cover" ? "asks you to cover" : "challenged you to a spin"}
              </span>
            </div>
            {t.kind === "swap" && (
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 28px minmax(0,1fr)", alignItems: "center", gap: 6 }}>
                <Choice label="you" who="" text={t.from_label} />
                <Icon name="swap" size={28} color="var(--muted)" />
                <Choice label="them" who={t.from_name} text={t.to_label} />
              </div>
            )}
            {t.kind === "cover" && <Choice label="you" who="" text={t.from_label} />}
            {t.kind === "spin" && (
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>
                Their <b>{t.from_label}</b> vs your <b>{t.to_label}</b>. Whoever loses does both.
              </p>
            )}
            <div className="grid-2">
              <form action={respondTrade}>
                <input type="hidden" name="trade" value={t.id} />
                <input type="hidden" name="answer" value="no" />
                <SubmitButton className="btn block">{t.kind === "spin" ? "Not today" : "No thanks"}</SubmitButton>
              </form>
              <form action={respondTrade}>
                <input type="hidden" name="trade" value={t.id} />
                <input type="hidden" name="answer" value="yes" />
                <SubmitButton className="btn primary block" pendingText="…">
                  {t.kind === "swap" ? "Accept swap" : t.kind === "cover" ? "I'll do it" : "I'm in"}
                </SubmitButton>
              </form>
            </div>
          </article>
        ))}
      </section>

      <section className="stack">
        <div className="stack" style={{ gap: 2 }}>
          <SectionTitle>Swap, cover or spin one of yours</SectionTitle>
          <span className="small muted">Tap a chore to trade it.</span>
        </div>
        <div className="card">
          {mine.map((a) => (
            <Link key={a.id} href={`/a/${a.id}`} className="list-row link">
              <Icon name={a.icon} />
              <span className="grow">
                <span style={{ display: "block", fontWeight: 600 }}>
                  {a.day === today ? "Today" : shortDay(a.day)} · {a.chore_name}
                </span>
                {slotName(a) && <span className="tiny muted">{slotName(a)}</span>}
              </span>
              <span className="tiny muted" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                <Icon name="swap" size={16} /> <Icon name="userPlus" size={16} /> <Icon name="wheel" size={16} />
              </span>
              <Icon name="right" size={18} color="var(--muted)" />
            </Link>
          ))}
          {!mine.length && <div className="quiet-row">No upcoming chores to trade.</div>}
        </div>
      </section>

      {outgoing.length > 0 && (
        <section className="stack">
          <SectionTitle>You asked</SectionTitle>
          <div className="card">
            {outgoing.map((t) => (
              <div key={t.id} className="list-row">
                <span className="grow small">
                  {t.kind === "cover" ? (
                    <>{t.to_name} to cover <b>{t.from_label}</b></>
                  ) : t.kind === "swap" ? (
                    <>{t.to_name}: your <b>{t.from_label}</b> for their <b>{t.to_label}</b></>
                  ) : (
                    <>Spin vs {t.to_name}: <b>{t.from_label}</b> / <b>{t.to_label}</b></>
                  )}
                </span>
                <form action={respondTrade}>
                  <input type="hidden" name="trade" value={t.id} />
                  <input type="hidden" name="answer" value="no" />
                  <button className="btn ghost sm" style={{ color: "var(--red)" }}>Cancel</button>
                </form>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="stack">
        <SectionTitle>Who owes who</SectionTitle>
        <div className="card">
          {owes.map((o) => (
            <div key={o.id} className="list-row">
              <Avatar name={o.name} color={o.color} />
              <span className="grow">{o.n > 0 ? `${o.name} owes you` : `You owe ${o.name}`}</span>
              <span className="num" style={{ fontSize: 18 }}>{Math.abs(o.n)}</span>
            </div>
          ))}
          {!owes.length && <div className="quiet-row">All square.</div>}
        </div>
      </section>

      {history.length > 0 && (
        <section className="stack">
          <SectionTitle>Wheel history</SectionTitle>
          <div className="card">
            {history.map((t) => {
              const winner = t.loser_name === t.from_name ? t.to_name : t.from_name;
              return (
                <Link key={t.id} href={`/wheel/${t.id}`} className="list-row link">
                  <span className="grow">
                    <span style={{ display: "block", fontSize: 15 }}><b>{t.loser_name}</b> lost to {winner} · did both days</span>
                    <span className="tiny muted">{t.resolved_at ? stampLabel(t.resolved_at, settings.timezone, today) : ""}</span>
                  </span>
                  <Icon name="right" size={18} color="var(--muted)" />
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </Shell>
  );
}
