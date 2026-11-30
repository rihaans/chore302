"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { hashPassword, loginKey, USER_COLORS } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, horizonFor, safeTimezone } from "@/lib/dates";
import { actionContext, withMessage } from "@/lib/page";
import { replanFrom } from "@/lib/scheduler";
import { logActivity, setSetting } from "@/lib/settings";
import type { FormState } from "./auth";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

export async function addPerson(_prev: FormState, fd: FormData): Promise<FormState> {
  const { user } = await actionContext({ role: "admin" });
  const name = text(fd, "name").slice(0, 30);
  const password = String(fd.get("password") ?? "");
  if (!name) return { error: "Enter a name." };
  if (password.length < 6) return { error: "Use at least 6 characters for the password." };

  const taken = await db.query("SELECT 1 FROM users WHERE login = $1", [loginKey(name)]);
  if (taken.length) return { error: "Someone already has that name. Add an initial, e.g. “Sam K”." };

  const [{ n }] = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM users WHERE role = 'member'");
  await db.query("INSERT INTO users (name, login, password_hash, role, color) VALUES ($1, $2, $3, 'member', $4)", [
    name,
    loginKey(name),
    await hashPassword(password),
    USER_COLORS[n % USER_COLORS.length],
  ]);
  await logActivity(db.query, user.id, `added ${name}`);
  redirect(withMessage("/admin", `${name} can now sign in. Add them to chores from the Chores tab.`));
}

export async function resetPassword(_prev: FormState, fd: FormData): Promise<FormState> {
  const { user } = await actionContext({ role: "admin" });
  const target = Number(fd.get("user")) || 0;
  const password = String(fd.get("password") ?? "");
  if (password.length < 6) return { error: "Use at least 6 characters." };
  const [row] = await db.query<{ name: string }>("SELECT name FROM users WHERE id = $1", [target]);
  if (!row) return { error: "That person doesn't exist." };
  await db.query("UPDATE users SET password_hash = $1 WHERE id = $2", [await hashPassword(password), target]);
  await db.query("DELETE FROM sessions WHERE user_id = $1 AND $1 <> $2", [target, user.id]);
  await logActivity(db.query, user.id, `reset ${row.name}'s password`);
  return { ok: `New password set. ${row.name} needs to sign in again.` };
}

export async function setActive(fd: FormData) {
  const { user, settings, today } = await actionContext({ role: "admin" });
  const target = Number(fd.get("user")) || 0;
  const active = fd.get("active") === "1";
  const [row] = await db.query<{ name: string; role: string }>("SELECT name, role FROM users WHERE id = $1", [target]);
  if (!row || row.role === "admin") redirect("/admin");
  await db.tx(async (q) => {
    await q("UPDATE users SET active = $1 WHERE id = $2", [active, target]);
    if (!active) await q("DELETE FROM sessions WHERE user_id = $1", [target]);
    // Hand their upcoming chores to everyone else (or bring them back in).
    await replanFrom(q, addDays(today, 1), horizonFor(today), settings.maxPerDay);
    await logActivity(q, user.id, `${active ? "brought back" : "removed"} ${row.name}`);
  });
  redirect(withMessage("/admin", active ? `${row.name} is back in.` : `${row.name} is out. Their chores were handed out again.`));
}

export async function saveRules(fd: FormData) {
  const { user, today } = await actionContext({ role: "admin" });
  const maxPerDay = Math.max(1, Math.min(4, Number(fd.get("max_per_day")) || 1));
  const penaltyOn = fd.get("penalty_on") === "on";
  const timezone = safeTimezone(text(fd, "timezone") || "UTC");
  await db.tx(async (q) => {
    await setSetting(q, "max_per_day", String(maxPerDay));
    await setSetting(q, "penalty_on", penaltyOn ? "1" : "0");
    await setSetting(q, "timezone", timezone);
    await replanFrom(q, addDays(today, 1), horizonFor(today), maxPerDay);
    await logActivity(q, user.id, `updated house rules (max ${maxPerDay} a day, penalty ${penaltyOn ? "on" : "off"})`);
  });
  redirect(withMessage("/admin", "House rules saved. They apply from tomorrow."));
}

export async function markFeedback(fd: FormData) {
  await actionContext({ role: "admin" });
  const status = fd.get("status") === "done" ? "done" : "seen";
  await db.query("UPDATE feedback SET status = $1 WHERE id = $2", [status, Number(fd.get("feedback")) || 0]);
  refresh();
}
