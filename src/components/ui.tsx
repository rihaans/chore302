import Link from "next/link";
import type { ReactNode } from "react";
import type { Badges } from "@/lib/page";
import type { User } from "@/lib/auth";
import { Icon } from "./Icon";
import { Flash, TabLink } from "./client";

export function Avatar({
  name,
  color,
  size,
}: {
  name: string | null;
  color: string | null;
  size?: "md" | "lg";
}) {
  return (
    <span className={`avatar ${size ?? ""}`} style={{ background: color ?? "#8a857c" }} aria-hidden="true">
      {(name ?? "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function Person({
  name,
  color,
  you,
}: {
  name: string | null;
  color: string | null;
  you?: boolean;
}) {
  if (!name) return <span className="nobody">Nobody free</span>;
  return (
    <span className="person">
      <Avatar name={name} color={color} />
      {you ? "You" : name}
    </span>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="back">
      <Icon name="left" size={22} strokeWidth={2} />
      {label}
    </Link>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="section-title">{children}</h2>;
}

/** Page wrapper with the bottom tab bar for signed-in screens. */
export function Shell({
  user,
  badges,
  children,
  bare,
}: {
  user: User;
  badges: Badges;
  children: ReactNode;
  bare?: boolean;
}) {
  const tabs =
    user.role === "admin"
      ? [
          { href: "/admin", label: "Admin", icon: "shield", badge: badges.feedback },
          { href: "/week", label: "Week", icon: "calendar", badge: 0 },
          { href: "/votes", label: "Votes", icon: "vote", badge: 0 },
          { href: "/chores", label: "Chores", icon: "list", badge: 0 },
        ]
      : [
          { href: "/week", label: "Week", icon: "calendar", badge: 0 },
          { href: "/trades", label: "Trades", icon: "swap", badge: badges.trades },
          { href: "/votes", label: "Votes", icon: "vote", badge: badges.votes },
          { href: "/chores", label: "Chores", icon: "list", badge: 0 },
        ];
  return (
    <>
      <main className={`page ${bare ? "bare" : ""}`}>{children}</main>
      {!bare && (
        <nav className="tabbar" aria-label="Main">
          <div className="tabbar-inner">
            {tabs.map((t) => (
              <TabLink key={t.href} href={t.href}>
                <Icon name={t.icon} size={22} />
                {t.label}
                {t.badge > 0 && <span className="badge">{t.badge}</span>}
              </TabLink>
            ))}
          </div>
        </nav>
      )}
      <Flash />
    </>
  );
}
