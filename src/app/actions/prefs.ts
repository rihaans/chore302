"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";

export type Theme = "system" | "light" | "dark";

/** Remembered per phone, so each person picks their own. */
export async function setTheme(fd: FormData) {
  const theme = String(fd.get("theme"));
  const jar = await cookies();
  if (theme === "light" || theme === "dark") {
    jar.set("theme", theme, { path: "/", maxAge: 400 * 86_400, sameSite: "lax" });
  } else {
    jar.delete("theme");
  }
  refresh();
}
