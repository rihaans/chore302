"use client";

import { useActionState } from "react";
import { addPerson, resetPassword } from "@/app/actions/admin";
import type { FormState } from "@/app/actions/auth";
import { SubmitButton } from "@/components/client";

export function AddPersonForm() {
  const [state, action] = useActionState<FormState, FormData>(addPerson, {});
  return (
    <form action={action} className="card pad">
      <div className="field">
        <label htmlFor="name">Name</label>
        <input id="name" name="name" className="input" placeholder="e.g. Jordan" maxLength={30} autoCapitalize="words" required />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input id="password" name="password" className="input" placeholder="At least 6 characters" minLength={6} autoComplete="off" required />
      </div>
      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      <SubmitButton pendingText="Creating…">Create account</SubmitButton>
    </form>
  );
}

export function ResetPasswordForm({ userId }: { userId: number }) {
  const [state, action] = useActionState<FormState, FormData>(resetPassword, {});
  return (
    <form action={action} className="card pad">
      <input type="hidden" name="user" value={userId} />
      <div className="field">
        <label htmlFor="password">New password</label>
        <input id="password" name="password" className="input" minLength={6} autoComplete="off" required />
      </div>
      {state.error && <p className="error-box" role="alert">{state.error}</p>}
      {state.ok && <p className="note-box" role="status"><b>{state.ok}</b></p>}
      <SubmitButton pendingText="Saving…">Set new password</SubmitButton>
    </form>
  );
}
