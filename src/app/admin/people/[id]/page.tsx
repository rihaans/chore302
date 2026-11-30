import { notFound } from "next/navigation";
import { setActive } from "@/app/actions/admin";
import { SubmitButton } from "@/components/client";
import { Avatar, BackLink, SectionTitle, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { AddPersonForm, ResetPasswordForm } from "./forms";

export const metadata = { title: "Person · chorbros" };

export default async function PersonPage(props: PageProps<"/admin/people/[id]">) {
  const ctx = await pageContext({ role: "admin" });
  const { id } = await props.params;

  if (id === "new") {
    return (
      <Shell user={ctx.user} badges={ctx.badges}>
        <BackLink href="/admin" label="Admin" />
        <div className="stack" style={{ gap: 6 }}>
          <h1 className="h1">Add a person</h1>
          <p className="lead">They sign in with this name and password. Send it to them, then add them to chores.</p>
        </div>
        <AddPersonForm />
      </Shell>
    );
  }

  const [p] = await db.query<{ id: number; name: string; color: string; active: boolean; role: string }>(
    "SELECT id, name, color, active, role FROM users WHERE id = $1",
    [Number(id) || 0],
  );
  if (!p || p.role !== "member") notFound();

  return (
    <Shell user={ctx.user} badges={ctx.badges}>
      <BackLink href="/admin" label="Admin" />
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Avatar name={p.name} color={p.color} size="lg" />
        <h1 className="h1">{p.name}</h1>
      </div>

      <section className="stack">
        <SectionTitle>Reset password</SectionTitle>
        <ResetPasswordForm userId={p.id} />
      </section>

      <section className="stack">
        <SectionTitle>{p.active ? "Moving out?" : "Moving back in?"}</SectionTitle>
        <p className="lead">
          {p.active
            ? "Removing them signs them out and hands their upcoming chores to everyone else. Their history stays."
            : "Bringing them back lets them sign in again. Add them back to chores from the Chores tab."}
        </p>
        <form action={setActive}>
          <input type="hidden" name="user" value={p.id} />
          <input type="hidden" name="active" value={p.active ? "0" : "1"} />
          <SubmitButton className={p.active ? "btn danger block" : "btn primary block"} pendingText="…">
            {p.active ? `Remove ${p.name}` : `Bring ${p.name} back`}
          </SubmitButton>
        </form>
      </section>
    </Shell>
  );
}
