"use server";

import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { pushToUser } from "@/lib/push";

type Sub = { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };

/** Remembers this phone so reminders can reach it. */
export async function savePushSubscription(sub: Sub): Promise<{ ok: boolean }> {
  const user = await getUser();
  if (!user) return { ok: false };
  const endpoint = String(sub?.endpoint ?? "");
  const p256dh = String(sub?.keys?.p256dh ?? "");
  const auth = String(sub?.keys?.auth ?? "");
  if (!endpoint.startsWith("https://") || !p256dh || !auth) return { ok: false };
  await db.query(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES ($1, $2, $3, $4)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [endpoint, user.id, p256dh, auth],
  );
  return { ok: true };
}

export async function removePushSubscription(endpoint: string) {
  const user = await getUser();
  if (!user) return;
  await db.query("DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2", [String(endpoint), user.id]);
}

export async function sendTestPush(): Promise<{ sent: number }> {
  const user = await getUser();
  if (!user) return { sent: 0 };
  const sent = await pushToUser(user.id, {
    title: "Reminders are on",
    body: "This is what a chorbros reminder looks like.",
    url: "/week",
    tag: "test",
  });
  return { sent };
}
