"use client";

import { useActionState, useState } from "react";
import { login, type FormState } from "@/app/actions/auth";
import { SubmitButton } from "@/components/client";

export function LoginForm() {
  const [state, action] = useActionState<FormState, FormData>(login, {});
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="stack" style={{ marginTop: 36, gap: 16 }}>
      <div className="field">
        <label htmlFor="name">Name</label>
        <input id="name" name="name" className="input" autoComplete="username" autoCapitalize="words" required />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <div style={{ position: "relative" }}>
          <input
            id="password"
            name="password"
            type={show ? "text" : "password"}
            className="input"
            style={{ paddingRight: 72 }}
            autoComplete="current-password"
            required
          />
          <button
            type="button"
            className="btn ghost sm"
            style={{ position: "absolute", right: 4, top: 4, color: "var(--blue)" }}
            onClick={() => setShow((s) => !s)}
          >
            {show ? "Hide" : "Show"}
          </button>
        </div>
      </div>
      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      <SubmitButton className="btn primary big block" pendingText="Signing in…">Sign in</SubmitButton>
      <p className="small muted" style={{ margin: 0, textAlign: "center" }}>You&apos;ll stay signed in on this phone.</p>
    </form>
  );
}
