import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";

const COOKIE = "chorbros_session";
// Browsers cap cookie lifetime at 400 days, so that's "stays signed in".
const SESSION_DAYS = 400;

export const USER_COLORS = [
  "#1D4ED8", "#C2410C", "#0F766E", "#7E22CE", "#B45309", "#BE185D", "#4D7C0F", "#0E7490",
];

export type User = {
  id: number;
  name: string;
  role: "admin" | "member";
  color: string;
};

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

export const loginKey = (name: string) => name.trim().toLowerCase();

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [
    sha256(token),
    userId,
    expires,
  ]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
  jar.delete(COOKIE);
}

export async function getUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const rows = await db.query<User>(
    `SELECT u.id, u.name, u.role, u.color
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [sha256(token)],
  );
  return rows[0] ?? null;
}

export async function requireUser(): Promise<User> {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/week");
  return user;
}

export async function requireMember(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "member") redirect("/admin");
  return user;
}

export async function hasAnyUser() {
  const rows = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM users");
  return rows[0].n > 0;
}
