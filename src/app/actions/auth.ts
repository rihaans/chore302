"use server";

import { redirect } from "next/navigation";
import {
  createSession,
  destroySession,
  getUser,
  hashPassword,
  loginKey,
  verifyPassword,
} from "@/lib/auth";
import { db } from "@/lib/db";
import { safeTimezone } from "@/lib/dates";
import { logActivity, setSetting } from "@/lib/settings";

export type FormState = { error?: string; ok?: string };

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

export async function login(_prev: FormState, fd: FormData): Promise<FormState> {
  const name = text(fd, "name");
  const password = String(fd.get("password") ?? "");
  if (!name || !password) return { error: "Enter your name and password." };

  const [user] = await db.query<{ id: number; password_hash: string; role: string; active: boolean }>(
    "SELECT id, password_hash, role, active FROM users WHERE login = $1",
    [loginKey(name)],
  );
  if (!user || !user.active || !(await verifyPassword(password, user.password_hash))) {
    return { error: "That name and password don't match." };
  }
  await createSession(user.id);
  redirect(user.role === "admin" ? "/admin" : "/week");
}

/** First run only: creates the admin account. */
export async function setup(_prev: FormState, fd: FormData): Promise<FormState> {
  const name = text(fd, "name");
  const password = String(fd.get("password") ?? "");
  const timezone = safeTimezone(text(fd, "timezone") || "UTC");
  if (!name) return { error: "Enter your name." };
  if (password.length < 6) return { error: "Use at least 6 characters for the password." };

  const created = await db.tx(async (q) => {
    await q("SELECT pg_advisory_xact_lock(30203)");
    const [{ n }] = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM users");
    if (n > 0) return null;
    const [row] = await q<{ id: number }>(
      "INSERT INTO users (name, login, password_hash, role, color) VALUES ($1, $2, $3, 'admin', '#171717') RETURNING id",
      [name, loginKey(name), await hashPassword(password)],
    );
    await setSetting(q, "timezone", timezone);
    await logActivity(q, row.id, "set up chorbros");
    return row.id;
  });
  if (!created) return { error: "This house is already set up. Sign in instead." };
  await createSession(created);
  redirect("/admin");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function changePassword(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await getUser();
  if (!user) redirect("/login");
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  if (next.length < 6) return { error: "Use at least 6 characters." };
  const [row] = await db.query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [user.id]);
  if (!(await verifyPassword(current, row.password_hash))) return { error: "Your current password is wrong." };
  await db.query("UPDATE users SET password_hash = $1 WHERE id = $2", [await hashPassword(next), user.id]);
  return { ok: "Password changed." };
}
