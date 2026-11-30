"use client";

import { useActionState } from "react";
import { proposeDayChange } from "@/app/actions/house";
import type { FormState } from "@/app/actions/auth";
import { Stepper, SubmitButton } from "@/components/client";
import { Icon } from "@/components/Icon";

type ChoreCount = { id: number; name: string; icon: string; usual: number; current: number };

export function DayForm({ day, voters, chores }: { day: string; voters: number; chores: ChoreCount[] }) {
  const [state, action] = useActionState<FormState, FormData>(proposeDayChange, {});
  const need = Math.floor(voters / 2) + 1;
  return (
    <form action={action} className="stack" style={{ gap: 18 }}>
      <input type="hidden" name="day" value={day} />
      <section className="stack" style={{ gap: 8 }}>
        <h2 className="section-title">Or change the chores</h2>
        <div className="card">
          {chores.map((c) => (
            <Stepper
              key={c.id}
              name={`count_${c.id}`}
              label={c.name}
              sub={`Usually ${c.usual}`}
              icon={<Icon name={c.icon} />}
              initial={c.current}
              usual={c.usual}
            />
          ))}
          {!chores.length && <div className="quiet-row">No chores set up yet.</div>}
        </div>
      </section>

      <div className="field">
        <label htmlFor="reason">Why?</label>
        <input id="reason" name="reason" className="input" placeholder="e.g. Cook is off" maxLength={200} />
      </div>

      <section className="stack" style={{ gap: 8 }}>
        <h2 className="section-title">I&apos;m away this day</h2>
        <div className="card">
          <label className="check-row">
            <span className="grow">Skip me. I&apos;ll catch up after.</span>
            <input type="checkbox" name="away" />
          </label>
        </div>
      </section>

      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      <div className="stack" style={{ gap: 6 }}>
        <SubmitButton className="btn primary big block" pendingText="Sending…">Send for vote</SubmitButton>
        <span className="tiny muted" style={{ textAlign: "center" }}>Needs {need} of {voters} to say yes.</span>
      </div>
    </form>
  );
}
