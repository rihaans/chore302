import Link from "next/link";
import { cancelProposal, vote } from "@/app/actions/house";
import { SubmitButton } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Avatar, SectionTitle, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { needsEveryone, required, type Payload } from "@/lib/votes";

export const metadata = { title: "Votes · chorbros" };

type Proposal = {
  id: number;
  kind: Payload["kind"];
  summary: string;
  reason: string;
  status: string;
  created_by: number | null;
  creator: string | null;
  closes_at: Date;
};

const KIND_LABEL: Record<Payload["kind"], string> = {
  day_off: "Day off",
  day_change: "Change a day",
  chore_save: "Change a chore",
  chore_delete: "Remove a chore",
  away: "Going away",
  mark_done: "Forgot to tick",
};

function closesIn(date: Date) {
  const hours = Math.max(0, Math.round((date.getTime() - Date.now()) / 3_600_000));
  if (hours < 24) return `Closes in ${Math.max(1, hours)} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `Closes in ${days} day${days === 1 ? "" : "s"}`;
}

export default async function VotesPage() {
  const ctx = await pageContext();
  const { user } = ctx;
  const isMember = user.role === "member";

  const [open, decided, voters, votes] = await Promise.all([
    db.query<Proposal>(
      `SELECT p.id, p.kind, p.summary, p.reason, p.status, p.created_by, u.name AS creator, p.closes_at
         FROM proposals p LEFT JOIN users u ON u.id = p.created_by
        WHERE p.status = 'open' ORDER BY p.created_at`,
    ),
    db.query<Proposal & { yes: number; no: number }>(
      `SELECT p.id, p.kind, p.summary, p.reason, p.status, p.created_by, u.name AS creator, p.closes_at,
              (SELECT COUNT(*)::int FROM votes v WHERE v.proposal_id = p.id AND v.yes) AS yes,
              (SELECT COUNT(*)::int FROM votes v WHERE v.proposal_id = p.id AND NOT v.yes) AS no
         FROM proposals p LEFT JOIN users u ON u.id = p.created_by
        WHERE p.status <> 'open' ORDER BY p.decided_at DESC NULLS LAST LIMIT 8`,
    ),
    db.query<{ id: number; name: string; color: string }>(
      "SELECT id, name, color FROM users WHERE active AND role = 'member' ORDER BY name",
    ),
    db.query<{ proposal_id: number; user_id: number; yes: boolean }>(
      "SELECT v.proposal_id, v.user_id, v.yes FROM votes v JOIN proposals p ON p.id = v.proposal_id WHERE p.status = 'open'",
    ),
  ]);
  const voteOf = (p: number, u: number) => votes.find((v) => v.proposal_id === p && v.user_id === u);
  const needsMe = open.filter((p) => isMember && !voteOf(p.id, user.id));
  const waiting = open.filter((p) => !needsMe.includes(p));

  const card = (p: Proposal, mine: boolean) => {
    const yes = votes.filter((v) => v.proposal_id === p.id && v.yes).length;
    const need = required(p.kind, voters.length);
    const everyone = needsEveryone(p.kind);
    return (
      <article key={p.id} className={`card pad ${mine ? "strong" : ""}`}>
        <div className="stack" style={{ gap: 2 }}>
          <span className="tiny muted" style={{ fontWeight: 700, textTransform: "uppercase" }}>
            {KIND_LABEL[p.kind]} · from {p.created_by === user.id ? "you" : (p.creator ?? "someone")}
          </span>
          <span style={{ fontFamily: "var(--display)", fontSize: 20, fontWeight: 750, lineHeight: 1.2 }}>{p.summary}</span>
          {p.reason && <span className="muted">&ldquo;{p.reason}&rdquo;</span>}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {voters.map((v) => {
            const cast = voteOf(p.id, v.id);
            const you = v.id === user.id;
            return (
              <span key={v.id} className={`chip-btn ${!cast ? "wait" : cast.yes ? "" : "no"}`}>
                <Avatar name={v.name} color={v.color} />
                {you && !cast ? "You?" : cast ? (cast.yes ? "Yes" : "No") : "…"}
              </span>
            );
          })}
        </div>
        <span className="small muted">
          {everyone ? <b style={{ color: "var(--ink)" }}>Needs everyone.</b> : <b style={{ color: "var(--ink)" }}>Needs {need} yes.</b>}{" "}
          {yes} so far · {closesIn(new Date(p.closes_at))}
        </span>
        {mine && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,2fr)", gap: 8 }}>
            <form action={vote}>
              <input type="hidden" name="proposal" value={p.id} />
              <input type="hidden" name="answer" value="no" />
              <SubmitButton className="btn block">No</SubmitButton>
            </form>
            <form action={vote}>
              <input type="hidden" name="proposal" value={p.id} />
              <input type="hidden" name="answer" value="yes" />
              <SubmitButton className="btn primary block" pendingText="…">
                {p.kind === "day_off" ? "Yes, day off" : p.kind === "mark_done" ? "Yes, they did it" : "Yes"}
              </SubmitButton>
            </form>
          </div>
        )}
        {!mine && p.created_by === user.id && (
          <form action={cancelProposal} style={{ alignSelf: "flex-end" }}>
            <input type="hidden" name="proposal" value={p.id} />
            <button className="btn ghost sm" style={{ color: "var(--red)" }}>Cancel it</button>
          </form>
        )}
      </article>
    );
  };

  return (
    <Shell user={user} badges={ctx.badges} topBar>
      <div className="stack" style={{ gap: 4 }}>
        <h1 className="h1">Votes</h1>
        <span className="muted">Changes to the plan, agreed together.</span>
      </div>

      {isMember && (
        <div className="card">
          {[
            { href: "/votes/away", icon: "logout", title: "I'm going away", sub: "Your chores go to the others · majority" },
            { href: "/votes/day-off", icon: "home", title: "Day off for everyone", sub: "No chores at all · everyone must agree" },
            { href: "/chores", icon: "list", title: "Change a chore", sub: "Days, times or people · majority" },
          ].map((o) => (
            <Link key={o.href} href={o.href} className="list-row link" style={{ minHeight: 64 }}>
              <Icon name={o.icon} size={22} />
              <span className="grow">
                <span style={{ display: "block", fontWeight: 700 }}>{o.title}</span>
                <span className="tiny muted">{o.sub}</span>
              </span>
              <Icon name="right" size={18} color="var(--muted)" />
            </Link>
          ))}
        </div>
      )}

      {needsMe.length > 0 && (
        <section className="stack">
          <SectionTitle>Needs your vote</SectionTitle>
          {needsMe.map((p) => card(p, true))}
        </section>
      )}

      <section className="stack">
        <SectionTitle>{isMember ? "Waiting on others" : "Open votes"}</SectionTitle>
        {waiting.length ? waiting.map((p) => card(p, false)) : <p className="lead">Nothing open right now.</p>}
      </section>

      {decided.length > 0 && (
        <section className="stack">
          <SectionTitle>Decided</SectionTitle>
          <div className="card">
            {decided.map((p) => (
              <div key={p.id} className="list-row">
                <span className="grow">
                  <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>{p.summary}</span>
                  <span className="tiny muted">
                    {p.yes} yes{p.no ? ` · ${p.no} no` : ""}
                    {p.status === "failed" && !p.no ? " · ran out of time" : ""}
                  </span>
                </span>
                <span
                  className="tiny"
                  style={{ fontWeight: 700, color: p.status === "passed" ? "var(--green)" : p.status === "cancelled" ? "var(--muted)" : "var(--red)" }}
                >
                  {p.status === "passed" ? "Passed" : p.status === "cancelled" ? "Cancelled" : "Didn't pass"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </Shell>
  );
}
