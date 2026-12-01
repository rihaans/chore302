import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import { db } from "./db";

type Keys = { publicKey: string; privateKey: string };

export type PushMessage = { title: string; body: string; url?: string; tag?: string };

let cached: Keys | null = null;

/**
 * The key pair that identifies this app to phones' push services. Made once
 * and kept in the database, so there's nothing to set up in Vercel (env vars
 * VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY win if they're set).
 */
export async function vapidKeys(): Promise<Keys> {
  if (cached) return cached;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return (cached = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY });
  }
  cached = await db.tx(async (q) => {
    await q("SELECT pg_advisory_xact_lock(30204)");
    const rows = await q<{ key: string; value: string }>(
      "SELECT key, value FROM settings WHERE key IN ('vapid_public', 'vapid_private')",
    );
    const map = new Map(rows.map((r) => [r.key, r.value]));
    if (map.get("vapid_public") && map.get("vapid_private")) {
      return { publicKey: map.get("vapid_public")!, privateKey: map.get("vapid_private")! };
    }
    const fresh = generateVAPIDKeys();
    await q(
      `INSERT INTO settings (key, value) VALUES ('vapid_public', $1), ('vapid_private', $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [fresh.publicKey, fresh.privateKey],
    );
    return fresh;
  });
  return cached;
}

// Push services want a contact URL for the sender. Never localhost (Safari rejects it).
const subject = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || "chorbros.vercel.app"}`;

/** Sends to every phone this person turned reminders on for. Returns how many got it. */
export async function pushToUser(userId: number, message: PushMessage): Promise<number> {
  const subs = await db.query<{ endpoint: string; p256dh: string; auth: string }>(
    "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1",
    [userId],
  );
  if (!subs.length) return 0;
  const { publicKey, privateKey } = await vapidKeys();

  const results = await Promise.all(
    subs.map(async (s) => {
      try {
        await sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(message),
          { TTL: 6 * 3600, urgency: "high", timeout: 8000, vapidDetails: { subject, publicKey, privateKey } },
        );
        return 1;
      } catch (err) {
        // 404/410: the phone unsubscribed or the app was removed; forget it.
        if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) {
          await db.query("DELETE FROM push_subscriptions WHERE endpoint = $1", [s.endpoint]);
        } else {
          console.error("Push failed", err);
        }
        return 0;
      }
    }),
  );
  return results.reduce<number>((a, b) => a + b, 0);
}
