import Link from "next/link";
import { logout } from "@/app/actions/auth";
import { PasswordForm } from "@/app/feedback/forms";
import { Icon } from "@/components/Icon";
import { Avatar, Shell } from "@/components/ui";
import { pageContext } from "@/lib/page";

export const metadata = { title: "Account · chorbros" };

export default async function AccountPage() {
  const ctx = await pageContext();
  const { user } = ctx;
  const isMember = user.role === "member";

  return (
    <Shell user={user} badges={ctx.badges} topBar>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Avatar name={user.name} color={user.color} size="lg" />
        <div className="stack" style={{ gap: 0 }}>
          <h1 className="h1">{user.name}</h1>
          <span className="muted">{isMember ? "Roommate" : "Admin"}</span>
        </div>
      </div>

      {isMember && (
        <div className="card">
          <Link href="/feedback" className="list-row link" style={{ minHeight: 64 }}>
            <Icon name="chat" size={22} />
            <span className="grow">
              <span style={{ display: "block", fontWeight: 700 }}>Send feedback or request a feature</span>
              <span className="tiny muted">Goes straight to the admin</span>
            </span>
            <Icon name="right" size={18} color="var(--muted)" />
          </Link>
          <Link href="/votes/away" className="list-row link" style={{ minHeight: 64 }}>
            <Icon name="logout" size={22} />
            <span className="grow">
              <span style={{ display: "block", fontWeight: 700 }}>I&apos;m going away</span>
              <span className="tiny muted">Hand your chores to the others for a few days</span>
            </span>
            <Icon name="right" size={18} color="var(--muted)" />
          </Link>
        </div>
      )}

      <PasswordForm />

      <form action={logout}>
        <button className="btn danger big block">
          <Icon name="logout" />
          Sign out
        </button>
      </form>
    </Shell>
  );
}
