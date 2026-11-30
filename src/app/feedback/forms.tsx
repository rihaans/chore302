"use client";

import { useActionState, useState } from "react";
import { changePassword, type FormState } from "@/app/actions/auth";
import { sendFeedback } from "@/app/actions/house";
import { SubmitButton } from "@/components/client";

const KINDS = [
  { value: "feedback", label: "Feedback" },
  { value: "idea", label: "New idea" },
  { value: "problem", label: "Problem" },
];

export function FeedbackForm() {
  const [state, action] = useActionState<FormState, FormData>(sendFeedback, {});
  const [kind, setKind] = useState("idea");
  // React resets the textarea after each successful send.
  return (
    <form action={action} className="stack" style={{ gap: 14 }}>
      <div className="segmented" role="radiogroup" aria-label="Type">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            role="radio"
            aria-checked={kind === k.value}
            className={kind === k.value ? "on" : ""}
            onClick={() => setKind(k.value)}
            style={{ fontSize: 14, minHeight: 44 }}
          >
            {k.label}
          </button>
        ))}
      </div>
      <input type="hidden" name="kind" value={kind} />
      <div className="field">
        <label htmlFor="msg">Message</label>
        <textarea
          id="msg"
          name="message"
          className="input"
          rows={5}
          maxLength={2000}
          placeholder={kind === "idea" ? "e.g. Can we add laundry as a chore?" : ""}
          style={{ borderColor: "var(--ink)" }}
        />
      </div>
      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      {state.ok && <p className="note-box" role="status"><b>{state.ok}</b></p>}
      <SubmitButton className="btn primary big block" pendingText="Sending…">Send</SubmitButton>
    </form>
  );
}

export function PasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(changePassword, {});
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="btn block" onClick={() => setOpen(true)}>
        Change my password
      </button>
    );
  }
  return (
    <form action={action} className="card pad">
      <div className="field">
        <label htmlFor="current">Current password</label>
        <input id="current" name="current" type="password" className="input" autoComplete="current-password" required />
      </div>
      <div className="field">
        <label htmlFor="next">New password</label>
        <input id="next" name="next" type="password" className="input" autoComplete="new-password" minLength={6} required />
      </div>
      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      {state.ok && <p className="note-box" role="status"><b>{state.ok}</b></p>}
      <SubmitButton pendingText="Saving…">Save new password</SubmitButton>
    </form>
  );
}
