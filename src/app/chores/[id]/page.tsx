import { notFound } from "next/navigation";
import { removeChore } from "@/app/actions/chores";
import { ChoreForm } from "@/components/ChoreForm";
import { SubmitButton } from "@/components/client";
import { BackLink, Shell } from "@/components/ui";
import type { ChoreDraft, ChoreIcon } from "@/lib/chore-types";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";

export const metadata = { title: "Chore · chorbros" };

const BLANK: ChoreDraft = {
  id: null,
  name: "",
  icon: "plate",
  counts: [1, 1, 1, 1, 1, 1, 1],
  effort: 1,
  slotNames: [],
  memberIds: [],
  conflictIds: [],
};

export default async function ChorePage(props: PageProps<"/chores/[id]">) {
  const ctx = await pageContext();
  const { user } = ctx;
  const { id } = await props.params;
  const isNew = id === "new";

  let draft = BLANK;
  if (!isNew) {
    const [c] = await db.query<{ id: number; name: string; icon: ChoreIcon; counts: number[]; slot_names: string[]; effort: number }>(
      "SELECT id, name, icon, counts, slot_names, effort FROM chores WHERE id = $1 AND active",
      [Number(id) || 0],
    );
    if (!c) notFound();
    const members = await db.query<{ user_id: number }>(
      "SELECT user_id FROM chore_members WHERE chore_id = $1 ORDER BY position",
      [c.id],
    );
    const conflicts = await db.query<{ other: number }>(
      "SELECT CASE WHEN a = $1 THEN b ELSE a END AS other FROM chore_conflicts WHERE a = $1 OR b = $1",
      [c.id],
    );
    draft = {
      id: c.id,
      name: c.name,
      icon: c.icon,
      counts: c.counts,
      effort: c.effort,
      slotNames: c.slot_names,
      memberIds: members.map((m) => m.user_id),
      conflictIds: conflicts.map((r) => r.other),
    };
  }

  const people = await db.query<{ id: number; name: string; color: string }>(
    "SELECT id, name, color FROM users WHERE active AND role = 'member' ORDER BY created_at, id",
  );
  if (isNew) draft = { ...draft, memberIds: people.map((p) => p.id) };
  const otherChores = await db.query<{ id: number; name: string; icon: string }>(
    "SELECT id, name, icon FROM chores WHERE active AND id <> $1 ORDER BY sort, id",
    [draft.id ?? 0],
  );

  const isAdmin = user.role === "admin";
  return (
    <Shell user={user} badges={ctx.badges}>
      <BackLink href="/chores" label="Chores" />
      <h1 className="h1">{isNew ? (isAdmin ? "New chore" : "Suggest a chore") : draft.name}</h1>
      <ChoreForm initial={draft} people={people} otherChores={otherChores} isAdmin={isAdmin} voters={people.length} />
      {!isNew && (
        <form action={removeChore}>
          <input type="hidden" name="chore" value={draft.id ?? 0} />
          <SubmitButton className="btn danger block" pendingText="…">
            {isAdmin ? "Remove this chore" : "Vote to remove this chore"}
          </SubmitButton>
        </form>
      )}
    </Shell>
  );
}
