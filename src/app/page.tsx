import { redirect } from "next/navigation";
import { getUser, hasAnyUser } from "@/lib/auth";

export default async function Home() {
  const user = await getUser();
  if (user) redirect(user.role === "admin" ? "/admin" : "/week");
  redirect((await hasAnyUser()) ? "/login" : "/setup");
}
