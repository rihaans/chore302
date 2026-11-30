import { redirect } from "next/navigation";
import { connection } from "next/server";
import { hasAnyUser } from "@/lib/auth";
import { LOGO_SVG } from "@/lib/logo";
import { SetupForm } from "./SetupForm";

export const metadata = { title: "Set up · chorbros" };

export default async function SetupPage() {
  await connection();
  if (await hasAnyUser()) redirect("/login");
  return (
    <main className="page bare" style={{ paddingTop: "calc(env(safe-area-inset-top) + 48px)" }}>
      <div className="logo" dangerouslySetInnerHTML={{ __html: LOGO_SVG }} aria-hidden="true" />
      <h1 className="h1 xl">Set up chorbros</h1>
      <p className="lead">
        This creates the <b>admin</b> account. That&apos;s you: you watch how the flat is doing and add the roommates.
        You won&apos;t be given chores.
      </p>
      <SetupForm />
    </main>
  );
}
