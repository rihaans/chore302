import { notFound } from "next/navigation";
import { spin } from "@/app/actions/house";
import { Avatar, BackLink, Shell } from "@/components/ui";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { WheelSpinner } from "./WheelSpinner";

export const metadata = { title: "Spin · chorbros" };

export default async function WheelPage(props: PageProps<"/wheel/[id]">) {
  const ctx = await pageContext();
  const { user } = ctx;
  const [t] = await db.query<{
    id: number;
    status: string;
    from_user: number;
    to_user: number;
    from_label: string;
    to_label: string;
    loser: number | null;
    from_name: string;
    from_color: string;
    to_name: string;
    to_color: string;
  }>(
    `SELECT t.id, t.status, t.from_user, t.to_user, t.from_label, t.to_label, t.loser,
            f.name AS from_name, f.color AS from_color, o.name AS to_name, o.color AS to_color
       FROM trades t JOIN users f ON f.id = t.from_user JOIN users o ON o.id = t.to_user
      WHERE t.id = $1 AND t.kind = 'spin'`,
    [Number((await props.params).id)],
  );
  if (!t) notFound();

  const involved = t.from_user === user.id || t.to_user === user.id;
  const nameA = t.from_user === user.id ? "You" : t.from_name;
  const nameB = t.to_user === user.id ? "You" : t.to_name;
  const loser = t.loser === t.from_user ? "a" : t.loser === t.to_user ? "b" : null;
  const cancelled = ["cancelled", "declined"].includes(t.status);

  return (
    <Shell user={user} badges={ctx.badges}>
      <BackLink href="/trades" label="Trades" />
      <div className="stack" style={{ gap: 6 }}>
        <h1 className="h1 xl">Spin for it</h1>
        <p className="lead">
          Whoever the arrow lands on does <b>{t.from_label}</b> and <b>{t.to_label}</b>.
        </p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto minmax(0,1fr)", alignItems: "center", gap: 10 }}>
        <div className="card" style={{ padding: 10, display: "flex", alignItems: "center", gap: 8 }}>
          <Avatar name={t.from_name} color={t.from_color} size="md" />
          <b>{nameA}</b>
        </div>
        <span className="num muted" style={{ fontWeight: 800 }}>vs</span>
        <div className="card" style={{ padding: 10, display: "flex", alignItems: "center", gap: 8 }}>
          <Avatar name={t.to_name} color={t.to_color} size="md" />
          <b>{nameB}</b>
        </div>
      </div>
      {cancelled ? (
        <p className="note-box">This spin was called off.</p>
      ) : (
        <WheelSpinner
          tradeId={t.id}
          nameA={nameA}
          nameB={nameB}
          colorA={t.from_color}
          colorB={t.to_color}
          initialLoser={loser}
          canSpin={involved && t.status === "accepted"}
          waiting={t.status === "pending"}
          spinAction={spin}
          idA={t.from_user}
        />
      )}
    </Shell>
  );
}
