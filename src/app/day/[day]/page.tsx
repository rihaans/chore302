import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/Icon";
import { BackLink, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { isDay, longDay, mondayOf, weekday } from "@/lib/dates";
import { pageContext } from "@/lib/page";
import { DayForm } from "./DayForm";

export const metadata = { title: "Change a day · chorbros" };

export default async function DayPage(props: PageProps<"/day/[day]">) {
  const ctx = await pageContext({ role: "member" });
  const { day } = await props.params;
  if (!isDay(day)) notFound();
  const back = mondayOf(day) === mondayOf(ctx.today) ? "/week" : `/week?w=${mondayOf(day)}`;

  if (day < ctx.today) {
    return (
      <Shell user={ctx.user} badges={ctx.badges}>
        <BackLink href={back} label="Week" />
        <h1 className="h1">{longDay(day)}</h1>
        <p className="lead">This day has passed, so it can&apos;t be changed.</p>
      </Shell>
    );
  }

  const chores = await db.query<{ id: number; name: string; icon: string; counts: number[]; override: number | null }>(
    `SELECT c.id, c.name, c.icon, c.counts, o.count AS override
       FROM chores c LEFT JOIN day_overrides o ON o.chore_id = c.id AND o.day = $1
      WHERE c.active AND c.start_day <= $1 ORDER BY c.sort, c.id`,
    [day],
  );
  const [off] = await db.query<{ reason: string }>("SELECT reason FROM days_off WHERE day = $1", [day]);
  const [{ n }] = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM users WHERE active AND role = 'member'");
  const dow = weekday(day);

  return (
    <Shell user={ctx.user} badges={ctx.badges}>
      <BackLink href={back} label="Week" />
      <div className="stack" style={{ gap: 4 }}>
        <h1 className="h1">{longDay(day)}</h1>
        <span className="muted">Only this date changes. The weekly plan stays the same.</span>
      </div>

      {off ? (
        <p className="note-box"><b>This is already a day off.</b>{off.reason ? ` ${off.reason}` : ""}</p>
      ) : (
        <>
          <Link href={`/votes/day-off?from=${day}`} className="option" style={{ minHeight: 64 }}>
            <Icon name="home" size={22} />
            <span className="grow">
              <span className="t" style={{ fontSize: 16 }}>Make it a day off</span>
              <span className="s">No chores for anyone. Everyone must agree.</span>
            </span>
            <Icon name="right" strokeWidth={2} />
          </Link>
          <DayForm
            day={day}
            voters={n}
            chores={chores.map((c) => ({
              id: c.id,
              name: c.name,
              icon: c.icon,
              usual: c.counts[dow] ?? 0,
              current: c.override ?? c.counts[dow] ?? 0,
            }))}
          />
        </>
      )}
    </Shell>
  );
}
