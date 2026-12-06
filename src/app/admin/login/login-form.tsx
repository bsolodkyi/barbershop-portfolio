"use client";

import { useActionState } from "react";
import { signIn } from "../../../features/admin/actions";

import { adminField } from "../../../features/admin/styles";

export function LoginForm({ appointment }: { appointment?: number }) {
  const [state, action, pending] = useActionState(signIn, {});
  return (
    <form action={action} className="grid min-w-0 gap-4">
      {appointment !== undefined && (
        <input type="hidden" name="appointment" value={appointment} />
      )}
      <label className="grid gap-1">
        Email
        <input
          className={adminField}
          name="email"
          type="email"
          autoComplete="username"
          required
        />
      </label>
      <label className="grid gap-1">
        Пароль
        <input
          className={adminField}
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      <button className="admin-primary" type="submit" disabled={pending}>
        Увійти
      </button>
      {state.error && (
        <p role="alert" className="text-red-200">
          {state.error}
        </p>
      )}
    </form>
  );
}
