import { db, type Q } from "./db";
import { safeTimezone } from "./dates";

export type Settings = {
  maxPerDay: number;
  penaltyOn: boolean;
  timezone: string;
  generatedThrough: string | null;
};

export async function getSettings(q: Q = db.query): Promise<Settings> {
  const rows = await q<{ key: string; value: string }>("SELECT key, value FROM settings");
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    maxPerDay: Math.max(1, Number(map.get("max_per_day") ?? 1) || 1),
    penaltyOn: map.get("penalty_on") !== "0",
    timezone: safeTimezone(map.get("timezone") ?? "UTC"),
    generatedThrough: map.get("generated_through") ?? null,
  };
}

export async function setSetting(q: Q, key: string, value: string) {
  await q(
    "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [key, value],
  );
}

export async function logActivity(q: Q, userId: number | null, text: string) {
  await q("INSERT INTO activity (user_id, text) VALUES ($1, $2)", [userId, text]);
}
