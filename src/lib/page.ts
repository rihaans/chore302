import { redirect } from "next/navigation";
import { after } from "next/server";
import { getUser, type User } from "./auth";
import { db } from "./db";
import { todayIn } from "./dates";
import { runMaintenance } from "./maintenance";
import { getSettings, type Settings } from "./settings";

export type Badges = { trades: number; votes: number; feedback: number };

export type PageCtx = {
  user: User;
  settings: Settings;
  today: string;
  badges: Badges;
};

async function badgesFor(user: User): Promise<Badges> {
  if (user.role === "admin") {
    const [r] = await db.query<{ feedback: number }>(
      "SELECT COUNT(*)::int AS feedback FROM feedback WHERE status = 'new'",
    );
    return { trades: 0, votes: 0, feedback: r.feedback };
  }
  const [r] = await db.query<{ trades: number; votes: number }>(
    `SELECT
       (SELECT COUNT(*)::int FROM trades
         WHERE (status = 'pending' AND to_user = $1)
            OR (status = 'accepted' AND kind = 'spin' AND loser IS NULL AND (from_user = $1 OR to_user = $1))) AS trades,
       (SELECT COUNT(*)::int FROM proposals p
         WHERE p.status = 'open'
           AND NOT EXISTS (SELECT 1 FROM votes v WHERE v.proposal_id = p.id AND v.user_id = $1)) AS votes`,
    [user.id],
  );
  return { trades: r.trades, votes: r.votes, feedback: 0 };
}

/**
 * Every signed-in page starts here: checks the session, brings the schedule
 * up to date, and records that this person opened the app today.
 */
export async function pageContext(opts: { role?: "admin" | "member" } = {}): Promise<PageCtx> {
  const [user, settings] = await Promise.all([getUser(), getSettings()]);
  if (!user) redirect("/login");
  if (opts.role && user.role !== opts.role) redirect(user.role === "admin" ? "/admin" : "/week");

  const today = todayIn(settings.timezone);
  const [, badges] = await Promise.all([runMaintenance(today), badgesFor(user)]);

  // Usage tracking for the admin page; runs after the page is sent.
  after(() =>
    db.query(
      `WITH v AS (
         INSERT INTO visits (user_id, day, count) VALUES ($1, $2, 1)
         ON CONFLICT (user_id, day) DO UPDATE SET count = visits.count + 1
       )
       UPDATE users SET last_seen_at = now() WHERE id = $1`,
      [user.id, today],
    ),
  );

  return { user, settings, today, badges };
}

/** For server actions: the signed-in user plus an up-to-date house. */
export async function actionContext(opts: { role?: "admin" | "member" } = {}) {
  const [user, settings] = await Promise.all([getUser(), getSettings()]);
  if (!user) redirect("/login");
  if (opts.role && user.role !== opts.role) throw new Error("Not allowed");
  const today = todayIn(settings.timezone);
  await runMaintenance(today);
  return { user, settings, today };
}

export function withMessage(path: string, message: string) {
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}m=${encodeURIComponent(message)}`;
}
