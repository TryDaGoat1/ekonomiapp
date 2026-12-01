"use client";

import { useActionState } from "react";
import { Button, Field } from "@/components/ui";
import { requestCode, verifyCode, type LoginState } from "./actions";

export function LoginForm() {
  const [state, dispatch, pending] = useActionState<LoginState, FormData>(
    (prev, form) => (prev.step === "email" ? requestCode(prev, form) : verifyCode(prev, form)),
    { step: "email" },
  );

  return (
    <form action={dispatch} className="flex flex-col gap-4">
      {state.step === "email" ? (
        <Field
          key="email"
          label="E-post"
          name="email"
          type="email"
          autoComplete="email"
          required
          autoFocus
          error={state.error}
        />
      ) : (
        <>
          <p className="text-sm text-ink-2">
            Om adressen har ett konto har vi skickat en kod till <span className="text-ink">{state.email}</span>.
          </p>
          <Field
            key="code"
            label="Engångskod"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            error={state.error}
          />
        </>
      )}
      <Button type="submit" disabled={pending}>
        {state.step === "email" ? "Skicka kod" : "Logga in"}
      </Button>
    </form>
  );
}
