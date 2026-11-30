import { logout } from "@/app/actions/auth";
import { Icon } from "@/components/Icon";
import { BackLink, SectionTitle, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { stampLabel } from "@/lib/dates";
import { pageContext } from "@/lib/page";
import { FeedbackForm, PasswordForm } from "./forms";

export const metadata = { title: "Feedback · chorbros" };

const KIND = { feedback: "Feedback", idea: "New idea", problem: "Problem" } as Record<string, string>;
const STATUS = { new: "Sent", seen: "Seen", done: "Done" } as Record<string, string>;

export default async function FeedbackPage() {
  const ctx = await pageContext();
  const { user, settings, today } = ctx;
  const mine = await db.query<{ id: number; kind: string; message: string; status: string; created_at: Date }>(
    "SELECT id, kind, message, status, created_at FROM feedback WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10",
    [user.id],
  );

  return (
    <Shell user={user} badges={ctx.badges}>
      <BackLink href={user.role === "admin" ? "/admin" : "/week"} label={user.role === "admin" ? "Admin" : "Week"} />
      {user.role === "member" && (
        <>
          <div className="stack" style={{ gap: 6 }}>
            <h1 className="h1 xl">Tell the admin</h1>
            <p className="lead">Something broken, annoying, or missing? Only the admin sees this.</p>
          </div>
          <FeedbackForm />
          {mine.length > 0 && (
            <section className="stack">
              <SectionTitle>You sent</SectionTitle>
              <div className="card">
                {mine.map((f) => (
                  <div key={f.id} className="list-row">
                    <span className="grow">
                      <span style={{ display: "block", fontSize: 15 }}>{f.message}</span>
                      <span className="tiny muted">{KIND[f.kind]} · {stampLabel(f.created_at, settings.timezone, today)}</span>
                    </span>
                    <span className="tiny" style={{ fontWeight: 700, color: f.status === "done" ? "var(--green)" : "var(--muted)" }}>
                      {STATUS[f.status]}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <section className="stack">
        <SectionTitle>Your account · {user.name}</SectionTitle>
        <PasswordForm />
        <form action={logout}>
          <button className="btn block"><Icon name="logout" />Sign out</button>
        </form>
      </section>
    </Shell>
  );
}
