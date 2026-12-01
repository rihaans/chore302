import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Avatar, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { countsSummary } from "@/lib/format";
import { pageContext } from "@/lib/page";

export const metadata = { title: "Chores · chorbros" };

export default async function ChoresPage() {
  const ctx = await pageContext();
  const { user } = ctx;
  const isAdmin = user.role === "admin";

  const chores = await db.query<{ id: number; name: string; icon: string; counts: number[]; effort: number }>(
    "SELECT id, name, icon, counts, effort FROM chores WHERE active ORDER BY sort, id",
  );
  const members = await db.query<{ chore_id: number; name: string; color: string }>(
    `SELECT cm.chore_id, u.name, u.color FROM chore_members cm JOIN users u ON u.id = cm.user_id
      WHERE u.active ORDER BY cm.chore_id, cm.position`,
  );
  const [{ people }] = await db.query<{ people: number }>(
    "SELECT COUNT(*)::int AS people FROM users WHERE active AND role = 'member'",
  );

  return (
    <Shell user={user} badges={ctx.badges} topBar>
      <div className="stack" style={{ gap: 4 }}>
        <h1 className="h1">Chores</h1>
        <span className="muted">
          {isAdmin ? "You can change these directly." : "Changes go to a vote. Tap a chore to suggest one."}
        </span>
      </div>

      {isAdmin && people === 0 && (
        <p className="note-box">
          <b>Add the roommates first.</b> Go to <Link href="/admin">Admin</Link> → Add a person, then come back to set up chores.
        </p>
      )}

      <div className="stack">
        {chores.map((c) => {
          const who = members.filter((m) => m.chore_id === c.id);
          return (
            <Link key={c.id} href={`/chores/${c.id}`} className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="list-row" style={{ minHeight: 72 }}>
                <span
                  style={{ width: 44, height: 44, borderRadius: 12, border: "1px solid var(--line)", display: "grid", placeItems: "center", flex: "none" }}
                >
                  <Icon name={c.icon} size={22} />
                </span>
                <span className="grow">
                  <span style={{ display: "block", fontFamily: "var(--display)", fontWeight: 700, fontSize: 18 }}>{c.name}</span>
                  <span className="tiny muted">
                    {countsSummary(c.counts)}
                    {c.effort > 1 ? ` · counts as ${c.effort}` : ""}
                  </span>
                </span>
                <span style={{ display: "flex", gap: 3 }}>
                  {who.map((m, i) => <Avatar key={i} name={m.name} color={m.color} />)}
                </span>
                <Icon name="right" size={18} color="var(--muted)" />
              </div>
            </Link>
          );
        })}
        {!chores.length && (
          <p className="lead">No chores yet. {isAdmin ? "Add the first one below." : "Suggest the first one below."}</p>
        )}
      </div>

      {(people > 0 || !isAdmin) && (
        <Link href="/chores/new" className="btn primary big block">
          <Icon name="plus" strokeWidth={2.2} /> {isAdmin ? "New chore" : "Suggest a new chore"}
        </Link>
      )}
    </Shell>
  );
}
