import { BackLink, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { isDay } from "@/lib/dates";
import { pageContext } from "@/lib/page";
import { DayOffForm } from "../day-off/DayOffForm";

export const metadata = { title: "Going away · chorbros" };

export default async function AwayPage(props: PageProps<"/votes/away">) {
  const ctx = await pageContext({ role: "member" });
  const params = await props.searchParams;
  const start = typeof params.from === "string" && isDay(params.from) && params.from >= ctx.today ? params.from : null;
  const [{ n }] = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM users WHERE active AND role = 'member'");

  return (
    <Shell user={ctx.user} badges={ctx.badges}>
      <BackLink href="/votes" label="Votes" />
      <div className="stack" style={{ gap: 6 }}>
        <h1 className="h1 xl">I&apos;m going away</h1>
        <p className="lead">Tap the first and last day you&apos;re away. The others vote, then your chores go to them.</p>
      </div>
      <DayOffForm today={ctx.today} start={start} voters={n} mode="away" />
    </Shell>
  );
}
