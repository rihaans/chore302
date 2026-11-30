import { notFound, redirect } from "next/navigation";
import { requestTrade } from "@/app/actions/house";
import { SubmitButton } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Avatar, BackLink, SectionTitle, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { shortDay } from "@/lib/dates";
import { pageContext } from "@/lib/page";
import { ASSIGNMENT_SELECT, assignmentLabel, getAssignment, slotName, type Assignment } from "@/lib/trades";

export const metadata = { title: "Trade · chorbros" };

const COPY = {
  swap: { title: "Swap with…", lead: "Pick one of their days. You take theirs, they take yours.", button: "Ask to swap" },
  spin: { title: "Spin against…", lead: "Pick one of their days. If they accept, the wheel picks who does both.", button: "Challenge" },
  cover: { title: "Who should cover?", lead: "They do it for you. You'll owe them one.", button: "Ask" },
} as const;

export default async function TradePickPage(props: PageProps<"/a/[id]/[kind]">) {
  const ctx = await pageContext({ role: "member" });
  const { user, today } = ctx;
  const { id, kind } = await props.params;
  if (kind !== "swap" && kind !== "cover" && kind !== "spin") notFound();
  const a = await getAssignment(db.query, Number(id));
  if (!a) notFound();
  if (a.user_id !== user.id || a.status !== "pending" || a.day < today) redirect(`/a/${a.id}`);
  const copy = COPY[kind];

  const people = await db.query<{ id: number; name: string; color: string }>(
    "SELECT id, name, color FROM users WHERE active AND role = 'member' AND id <> $1 ORDER BY name",
    [user.id],
  );
  const theirs =
    kind === "cover"
      ? []
      : await db.query<Assignment>(
          `${ASSIGNMENT_SELECT}
            WHERE a.day >= $1 AND a.status = 'pending' AND a.user_id IS NOT NULL AND a.user_id <> $2
              AND NOT EXISTS (SELECT 1 FROM trades t WHERE t.status IN ('pending', 'accepted')
                               AND (t.from_assignment = a.id OR t.to_assignment = a.id))
            ORDER BY a.day, c.sort, a.slot`,
          [today, user.id],
        );

  return (
    <Shell user={user} badges={ctx.badges}>
      <BackLink href={`/a/${a.id}`} label="Back" />
      <div className="stack" style={{ gap: 6 }}>
        <span className="kicker">Your {assignmentLabel(a)}</span>
        <h1 className="h1">{copy.title}</h1>
        <p className="lead">{copy.lead}</p>
      </div>

      {kind === "cover" ? (
        <div className="card">
          {people.map((p) => (
            <form key={p.id} action={requestTrade} className="list-row">
              <input type="hidden" name="kind" value="cover" />
              <input type="hidden" name="assignment" value={a.id} />
              <input type="hidden" name="to_user" value={p.id} />
              <Avatar name={p.name} color={p.color} size="md" />
              <span className="grow" style={{ fontWeight: 600 }}>{p.name}</span>
              <SubmitButton className="btn primary sm" pendingText="…">{copy.button}</SubmitButton>
            </form>
          ))}
          {!people.length && <div className="quiet-row">Nobody else is in the house yet.</div>}
        </div>
      ) : (
        people.map((p) => {
          const days = theirs.filter((t) => t.user_id === p.id);
          return (
            <section key={p.id} className="stack">
              <SectionTitle>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Avatar name={p.name} color={p.color} /> {p.name}
                </span>
              </SectionTitle>
              <div className="card">
                {days.map((t) => (
                  <form key={t.id} action={requestTrade} className="list-row">
                    <input type="hidden" name="kind" value={kind} />
                    <input type="hidden" name="assignment" value={a.id} />
                    <input type="hidden" name="to_user" value={p.id} />
                    <input type="hidden" name="to_assignment" value={t.id} />
                    <Icon name={t.icon} />
                    <span className="grow">
                      <span className="row-title" style={{ display: "block" }}>
                        {t.day === a.day ? `${shortDay(t.day)} (same day)` : shortDay(t.day)}
                      </span>
                      <span className="row-sub">{t.chore_name}{slotName(t) ? ` · ${slotName(t)}` : ""}</span>
                    </span>
                    <SubmitButton className="btn primary sm" pendingText="…">{copy.button}</SubmitButton>
                  </form>
                ))}
                {!days.length && <div className="quiet-row">No upcoming days to trade.</div>}
              </div>
            </section>
          );
        })
      )}
    </Shell>
  );
}
