"use client";

import { useActionState, useEffect, useRef } from "react";
import { setup, type FormState } from "@/app/actions/auth";
import { SubmitButton } from "@/components/client";

export function SetupForm() {
  const [state, action] = useActionState<FormState, FormData>(setup, {});
  const tz = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (tz.current) tz.current.value = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  }, []);
  return (
    <form action={action} className="stack" style={{ gap: 16 }}>
      <div className="field">
        <label htmlFor="name">Your name</label>
        <input id="name" name="name" className="input" autoComplete="username" required />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" className="input" autoComplete="new-password" minLength={6} required />
      </div>
      <div className="field">
        <label htmlFor="timezone">House timezone</label>
        <input id="timezone" name="timezone" className="input" ref={tz} defaultValue="UTC" />
        <span className="tiny muted">Chores are missed at midnight in this timezone. It was filled in from this phone.</span>
      </div>
      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      <SubmitButton className="btn primary big block" pendingText="Setting up…">Create admin account</SubmitButton>
    </form>
  );
}
