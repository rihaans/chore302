"use client";

import { useActionState, useState } from "react";
import { submitChore } from "@/app/actions/chores";
import type { FormState } from "@/app/actions/auth";
import { WEEKDAYS_LONG } from "@/lib/dates";
import { ICONS, type ChoreDraft } from "@/lib/chore-types";
import { Stepper, SubmitButton } from "./client";
import { Icon } from "./Icon";

type Person = { id: number; name: string; color: string };

const ORDINAL = ["1st", "2nd", "3rd", "4th", "5th", "6th"];

export function ChoreForm({
  initial,
  people,
  otherChores,
  isAdmin,
  voters,
}: {
  initial: ChoreDraft;
  people: Person[];
  otherChores: { id: number; name: string; icon: string }[];
  isAdmin: boolean;
  voters: number;
}) {
  const [state, action] = useActionState<FormState, FormData>(submitChore, {});
  const [name, setName] = useState(initial.name);
  const [icon, setIcon] = useState(initial.icon);
  const [counts, setCounts] = useState(initial.counts);
  const [effort, setEffort] = useState(initial.effort ?? 1);
  const [slotNames, setSlotNames] = useState(initial.slotNames);
  const [order, setOrder] = useState<number[]>(initial.memberIds.filter((id) => people.some((p) => p.id === id)));
  const [conflicts, setConflicts] = useState<number[]>(initial.conflictIds);

  const maxSlots = Math.max(0, ...counts);
  const byId = new Map(people.map((p) => [p.id, p]));
  const outside = people.filter((p) => !order.includes(p.id));
  const move = (index: number, delta: number) => {
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    setOrder(next);
  };
  const draft: ChoreDraft = {
    id: initial.id,
    name,
    icon,
    counts,
    effort,
    slotNames: slotNames.slice(0, maxSlots),
    memberIds: order,
    conflictIds: conflicts,
  };
  const need = Math.floor(voters / 2) + 1;

  return (
    <form action={action} className="stack-lg">
      <input type="hidden" name="draft" value={JSON.stringify(draft)} />

      {!isAdmin && (
        <p className="note-box">
          Changes go to a vote. When <b>{need} of {voters}</b> say yes, the new plan starts the next day.
        </p>
      )}

      <section className="stack">
        <label htmlFor="chore-name" className="section-title">Chore</label>
        <input
          id="chore-name"
          className="input title"
          value={name}
          maxLength={40}
          placeholder="e.g. Dishes"
          onChange={(e) => setName(e.target.value)}
        />
        <div className="icon-pick" role="radiogroup" aria-label="Icon">
          {ICONS.map((i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={icon === i}
              aria-label={i}
              className={icon === i ? "on" : ""}
              onClick={() => setIcon(i)}
            >
              <Icon name={i} size={24} />
            </button>
          ))}
        </div>
      </section>

      <section className="stack">
        <div className="stack" style={{ gap: 2 }}>
          <h2 className="section-title">How many times a day</h2>
          <span className="small muted">0 means it doesn&apos;t happen that day.</span>
        </div>
        <div className="card">
          {WEEKDAYS_LONG.map((day, i) => (
            <Stepper
              key={day}
              label={day}
              initial={counts[i]}
              onChange={(v) => setCounts((c) => c.map((n, j) => (j === i ? v : n)))}
            />
          ))}
        </div>
      </section>

      <section className="stack">
        <div className="stack" style={{ gap: 2 }}>
          <h2 className="section-title">How hard is it?</h2>
          <span className="small muted">
            Harder chores count as more than one, so whoever does it gets fewer of the others that week.
          </span>
        </div>
        <div className="card">
          <Stepper
            label="Counts as"
            sub={effort === 1 ? "1 chore (normal)" : `${effort} chores`}
            initial={effort}
            min={1}
            max={3}
            onChange={setEffort}
          />
        </div>
      </section>

      {maxSlots > 1 && (
        <section className="stack">
          <h2 className="section-title">
            Name each time <span style={{ textTransform: "none", fontWeight: 500 }}>(optional)</span>
          </h2>
          <div className="grid-2">
            {Array.from({ length: maxSlots }, (_, i) => (
              <div key={i} className="field">
                <label htmlFor={`slot-${i}`} className="tiny muted">{ORDINAL[i]}</label>
                <input
                  id={`slot-${i}`}
                  className="input"
                  style={{ height: 48, fontSize: 16 }}
                  maxLength={20}
                  placeholder={i === 0 ? "e.g. Lunch" : i === 1 ? "e.g. Dinner" : ""}
                  value={slotNames[i] ?? ""}
                  onChange={(e) =>
                    setSlotNames((s) => {
                      const next = [...s];
                      while (next.length <= i) next.push("");
                      next[i] = e.target.value;
                      return next;
                    })
                  }
                />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="stack">
        <div className="stack" style={{ gap: 2 }}>
          <h2 className="section-title">Who does it, in order</h2>
          <span className="small muted">Turns go top to bottom, then repeat. Use the arrows to reorder.</span>
        </div>
        <div className="card">
          {order.map((id, i) => {
            const p = byId.get(id)!;
            return (
              <div key={id} className="order-row">
                <span className="pos">{i + 1}</span>
                <span className="avatar md" style={{ background: p.color }}>{p.name.charAt(0).toUpperCase()}</span>
                <span className="grow" style={{ fontWeight: 600 }}>{p.name}</span>
                <button type="button" className="icon-btn ghost" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <Icon name="up" strokeWidth={2} />
                </button>
                <button
                  type="button"
                  className="icon-btn ghost"
                  aria-label={`Move ${p.name} down`}
                  disabled={i === order.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <Icon name="down" strokeWidth={2} />
                </button>
                <button
                  type="button"
                  className="icon-btn ghost"
                  aria-label={`Take ${p.name} off this chore`}
                  onClick={() => setOrder(order.filter((x) => x !== id))}
                >
                  <Icon name="x" strokeWidth={2} />
                </button>
              </div>
            );
          })}
          {outside.map((p) => (
            <div key={p.id} className="order-row off">
              <span className="pos" />
              <span className="avatar md" style={{ background: p.color, opacity: 0.45 }}>{p.name.charAt(0).toUpperCase()}</span>
              <span className="grow">{p.name}</span>
              <button type="button" className="btn ghost sm" style={{ color: "var(--blue)" }} onClick={() => setOrder([...order, p.id])}>
                <Icon name="plus" size={18} strokeWidth={2.2} /> Add
              </button>
            </div>
          ))}
          {!people.length && <div className="quiet-row">Nobody has been added to the house yet.</div>}
        </div>
      </section>

      {otherChores.length > 0 && (
        <section className="stack">
          <div className="stack" style={{ gap: 2 }}>
            <h2 className="section-title">Never give with</h2>
            <span className="small muted">Whoever has these that day won&apos;t get this chore too.</span>
          </div>
          <div className="card">
            {otherChores.map((c) => (
              <label key={c.id} className="check-row">
                <Icon name={c.icon} />
                <span className="grow" style={{ fontWeight: 600 }}>{c.name}</span>
                <input
                  type="checkbox"
                  checked={conflicts.includes(c.id)}
                  onChange={(e) =>
                    setConflicts(e.target.checked ? [...conflicts, c.id] : conflicts.filter((x) => x !== c.id))
                  }
                />
              </label>
            ))}
          </div>
        </section>
      )}

      {!isAdmin && (
        <div className="field">
          <label htmlFor="reason">Why? (optional)</label>
          <input id="reason" name="reason" className="input" maxLength={200} />
        </div>
      )}

      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      <SubmitButton className="btn primary big block" pendingText="Saving…">
        {isAdmin ? (initial.id ? "Save changes" : "Add chore") : "Send for vote"}
      </SubmitButton>
    </form>
  );
}
