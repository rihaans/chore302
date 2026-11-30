"use client";

import { useActionState, useState } from "react";
import { proposeAway, proposeDayOff } from "@/app/actions/house";
import type { FormState } from "@/app/actions/auth";
import { SubmitButton } from "@/components/client";
import { Icon } from "@/components/Icon";
import { addDays, mondayOf, monthLabel, rangeLabel } from "@/lib/dates";

/** Calendar range picker used for both "day off for everyone" and "I'm going away". */
export function DayOffForm({
  today,
  start,
  voters,
  mode = "off",
}: {
  today: string;
  start: string | null;
  voters: number;
  mode?: "off" | "away";
}) {
  const [state, action] = useActionState<FormState, FormData>(mode === "away" ? proposeAway : proposeDayOff, {});
  const need = Math.floor(voters / 2) + 1;
  const [from, setFrom] = useState<string | null>(start);
  const [to, setTo] = useState<string | null>(start);
  const [month, setMonth] = useState(() => (start ?? today).slice(0, 7));

  const [y, m] = month.split("-").map(Number);
  const first = `${month}-01`;
  const gridStart = mondayOf(first);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const lastRowNeeded = cells.findLastIndex((d) => d.slice(0, 7) === month);
  const visible = cells.slice(0, Math.ceil((lastRowNeeded + 1) / 7) * 7);
  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(d.toISOString().slice(0, 7));
  };

  const pick = (day: string) => {
    if (!from || (from && to && from !== to) || day < from) {
      setFrom(day);
      setTo(day);
    } else {
      setTo(day);
    }
  };

  return (
    <form action={action} className="stack" style={{ gap: 16 }}>
      <div className="card" style={{ padding: "10px 10px 12px" }}>
        <div className="row-between" style={{ paddingBottom: 6 }}>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Previous month"
            onClick={() => shiftMonth(-1)}
            disabled={month <= today.slice(0, 7)}
          >
            <Icon name="left" strokeWidth={2} />
          </button>
          <span className="num" style={{ fontSize: 18 }}>{monthLabel(y, m - 1)}</span>
          <button type="button" className="icon-btn ghost" aria-label="Next month" onClick={() => shiftMonth(1)}>
            <Icon name="right" strokeWidth={2} />
          </button>
        </div>
        <div className="cal">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i} className="dow">{d}</span>
          ))}
          {visible.map((day) => {
            const outside = day.slice(0, 7) !== month;
            const picked = day === from || day === to;
            const between = !!from && !!to && day > from && day < to;
            return (
              <button
                key={day}
                type="button"
                disabled={outside || day < today}
                aria-pressed={picked || between}
                className={[day === today ? "today" : "", picked ? "picked" : "", between ? "between" : ""].join(" ")}
                onClick={() => pick(day)}
              >
                {outside ? "" : Number(day.slice(8))}
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <label htmlFor="reason">Why?</label>
        <input
          id="reason"
          name="reason"
          className="input"
          placeholder={mode === "away" ? "e.g. Going home for the weekend" : "e.g. Everyone's away for the weekend"}
          maxLength={200}
        />
      </div>

      {mode === "away" ? (
        <p className="note-box">
          <b>Needs {need} of {voters} to say yes</b> (yours counts). Once agreed, your chores on these days go to the others,
          and you won&apos;t owe extra turns when you&apos;re back.
        </p>
      ) : (
        <p className="note-box">
          <b>All {voters} must say yes.</b> If anyone says no, chores go ahead as normal. Days off don&apos;t use up anyone&apos;s turn.
        </p>
      )}

      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      <input type="hidden" name="from" value={from ?? ""} />
      <input type="hidden" name="to" value={to ?? ""} />
      <SubmitButton className="btn primary big block" disabled={!from} pendingText="Sending…">
        {from && to ? `${mode === "away" ? "Ask to be away" : "Ask everyone"} · ${rangeLabel(from, to)}` : "Pick a day"}
      </SubmitButton>
    </form>
  );
}
