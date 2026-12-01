import { sendDailyReminders } from "@/lib/reminders";

/**
 * Called by Vercel Cron (see vercel.json): /api/cron/morning and
 * /api/cron/evening. If CRON_SECRET is set in Vercel, only Vercel can call
 * it; either way each reminder goes out at most once a day, within sensible
 * hours.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/cron/[kind]">) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  const { kind } = await ctx.params;
  if (kind !== "morning" && kind !== "evening") return Response.json({ error: "Unknown" }, { status: 404 });
  return Response.json(await sendDailyReminders(kind));
}
