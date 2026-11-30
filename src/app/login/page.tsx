import { redirect } from "next/navigation";
import { getUser, hasAnyUser } from "@/lib/auth";
import { LOGO_SVG } from "@/lib/logo";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in · chorbros" };

export default async function LoginPage() {
  if (await getUser()) redirect("/");
  if (!(await hasAnyUser())) redirect("/setup");
  return (
    <main className="page bare" style={{ paddingTop: "calc(env(safe-area-inset-top) + 64px)", gap: 0 }}>
      <div className="stack" style={{ gap: 16 }}>
        <div className="logo" dangerouslySetInnerHTML={{ __html: LOGO_SVG }} aria-hidden="true" />
        <h1 className="h1" style={{ fontSize: 40, fontWeight: 800, letterSpacing: -1, lineHeight: 1 }}>chorbros</h1>
        <p className="lead" style={{ fontSize: 16 }}>
          Who does what, and when. Sign in with the name and password you were given.
        </p>
      </div>
      <LoginForm />
      <p className="small muted" style={{ marginTop: "auto", paddingTop: 40, textAlign: "center" }}>
        No account? Ask the admin to add you.
      </p>
    </main>
  );
}
