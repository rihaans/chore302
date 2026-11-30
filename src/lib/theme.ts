import { cookies } from "next/headers";
import type { Theme } from "@/app/actions/prefs";

export async function getTheme(): Promise<Theme> {
  const value = (await cookies()).get("theme")?.value;
  return value === "light" || value === "dark" ? value : "system";
}
