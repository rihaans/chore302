import Link from "next/link";
import { notFound } from "next/navigation";
import { markDone, nudge, undoDone } from "@/app/actions/chores";
import { proposeMarkDone } from "@/app/actions/house";
import { SubmitButton } from "@/components/client";
import { Icon } from "@/components/Icon";
import { BackLink, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { longDay, mondayOf } from "@/lib/dates";
import { pageContext } from "@/lib/page";
import { getAssignment, openTradeFor, slotName } from "@/lib/trades";
import { canStillFix, lastFixDay } from "@/lib/votes";

export const metadata = { title: "Chore · chorbros" };

export default async function AssignmentPage(props: PageProps<"/a/[id]">) {
  const ctx = await pageContext();
  const { user, today } = ctx;
  const a = await getAssignment(db.query, Number((await props.params).id));
  if (!a) notFound();

  const isMine = a.user_id === user.id;
  const isMember = user.role === "member";
  const pending = a.status === "pending";
  const openTrade = await openTradeFor(db.query, a.id);
  const fixVote =
    a.status === "missed"
      ? (
          await db.query<{ id: number }>(
            "SELECT id FROM proposals WHERE status = 'open' AND kind = 'mark_done' AND (payload->>'assignmentId')::int = $1",
            [a.id],
          )
        )[0]
      : undefined;
  const name = slotName(a);
  const weekLink = mondayOf(a.day) === mondayOf(today) ? "/week" : `/week?w=${mondayOf(a.day)}`;
  const here = `/a/${a.id}`;
  const who = a.user_name ? (isMine ? "Yours" : a.user_name) : "Nobody was free";
  const status =
    a.status === "done" ? "Done" : a.status === "missed" ? "Missed" : a.is_penalty ? "Extra turn" : null;

  return (
    <Shell user={user} badges={ctx.badges}>
      <BackLink href={weekLink} label="Week" />
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div
          style={{
            width: 56, height: 56, borderRadius: 14, display: "grid", placeItems: "center", flex: "none",
            background: isMine ? "var(--blue-tint)" : "var(--card)", color: isMine ? "var(--blue)" : "var(--ink)",
            border: isMine ? 0 : "1px solid var(--line)",
          }}
        >
          <Icon name={a.icon} size={28} />
        </div>
        <div className="stack" style={{ gap: 2 }}>
          <h1 className="h2" style={{ fontSize: 26 }}>{a.chore_name}{name ? ` · ${name}` : ""}</h1>
          <span className="muted">{longDay(a.day)} · {who}</span>
        </div>
      </div>
      {status && (
        <span
          className={`tag ${a.status === "done" ? "green" : "red"}`}
          style={{ alignSelf: "flex-start", fontSize: 14, padding: "6px 10px" }}
        >
          {status}
        </span>
      )}

      {isMine && pending && a.day <= today && (
        <form action={markDone}>
          <input type="hidden" name="assignment" value={a.id} />
          <input type="hidden" name="back" value={here} />
          <button className="btn blue big block"><Icon name="check" strokeWidth={2.4} />Mark as done</button>
        </form>
      )}
      {isMine && isMember && a.status === "missed" &&
        (fixVote ? (
          <p className="note-box">
            <b>Vote sent.</b> Once everyone else says yes (they have 48 hours), this is marked done.{" "}
            <Link href="/votes">See votes</Link>
          </p>
        ) : !canStillFix(a.day, today) ? (
          <p className="note-box">
            It&apos;s been more than 48 hours, so this one can&apos;t be changed any more.
          </p>
        ) : (
          <form action={proposeMarkDone} className="card pad">
            <input type="hidden" name="assignment" value={a.id} />
            <div className="stack" style={{ gap: 4 }}>
              <b>Did it but forgot to tick?</b>
              <span className="small muted">
                You can ask until the end of <b style={{ color: "var(--ink)" }}>{longDay(lastFixDay(a.day))}</b>. Everyone else
                has to confirm within 48 hours; then it&apos;s marked done and the extra turn next week is removed.
              </span>
            </div>
            <input name="reason" className="input" placeholder="Anything to add? (optional)" maxLength={200} aria-label="Note" />
            <SubmitButton className="btn primary block" pendingText="Sending…">I did it. Ask the others</SubmitButton>
          </form>
        ))}

      {isMine && a.status === "done" && a.day === today && (
        <form action={undoDone}>
          <input type="hidden" name="assignment" value={a.id} />
          <button className="btn block">Not done yet? Undo</button>
        </form>
      )}

      {isMine && pending && a.day >= today && isMember &&
        (openTrade ? (
          <p className="note-box">
            There&apos;s a trade waiting on this chore. <Link href="/trades">See trades</Link>
          </p>
        ) : (
          <div className="stack">
            <Link href={`/a/${a.id}/swap`} className="option">
              <Icon name="swap" size={24} strokeWidth={1.9} />
              <span><span className="t">Swap a day</span><span className="s">Trade this for one of their days</span></span>
            </Link>
            <Link href={`/a/${a.id}/cover`} className="option">
              <Icon name="userPlus" size={24} strokeWidth={1.9} />
              <span><span className="t">Ask someone to cover</span><span className="s">They do it, you owe them one</span></span>
            </Link>
            <Link href={`/a/${a.id}/spin`} className="option dark">
              <Icon name="wheel" size={24} strokeWidth={1.9} />
              <span><span className="t">Spin for it</span><span className="s">Challenge someone. Loser does both days.</span></span>
            </Link>
          </div>
        ))}

      {!isMine && isMember && pending && a.user_id && a.day <= today && (
        <form action={nudge}>
          <input type="hidden" name="assignment" value={a.id} />
          <input type="hidden" name="back" value={here} />
          <button className="btn outline big block"><Icon name="bell" />Nudge {a.user_name}</button>
        </form>
      )}

      {isMember && a.day >= today && (
        <Link href={`/day/${a.day}`} className="btn soft block">Change this day (vote)</Link>
      )}
    </Shell>
  );
}
