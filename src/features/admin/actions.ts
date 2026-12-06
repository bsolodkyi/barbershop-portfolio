"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  clearSignInAccountLimit,
  limitRequest,
  limitSignInAccount,
} from "../security/rate-limit";
import { bookingDatabase } from "../booking/database";
import { bookingId } from "../booking/availability";
import { staffAccessForUser } from "./access";
import { adminAuth } from "./auth";
import { staffEmail, staffPasswordMaxLength } from "./staff-credentials";

const credentials = z.object({
  email: staffEmail,
  password: z.string().min(1).max(staffPasswordMaxLength),
});

type SignInState = { error?: string };

export async function signIn(
  _: SignInState,
  form: FormData,
): Promise<SignInState> {
  const input = credentials.safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!input.success) return { error: "Перевір email і пароль." };

  const auth = adminAuth();
  if (!auth) return { error: "Вхід тимчасово недоступний." };

  const requestHeaders = await headers();
  try {
    const requestLimit = await limitRequest("staff-sign-in", requestHeaders);
    const retryAfter =
      requestLimit ?? (await limitSignInAccount(input.data.email));
    if (retryAfter !== null) {
      console.warn("Staff sign-in rate limited.");
      return {
        error: `Забагато спроб входу. Спробуй ще раз через ${Math.ceil(retryAfter / 60)} хв.`,
      };
    }
  } catch {
    console.error("Staff sign-in rate limit unavailable.");
    return { error: "Вхід тимчасово недоступний." };
  }

  try {
    const { email } = input.data;
    const account = await bookingDatabase().user.findUnique({
      where: { email },
      select: { credentialVersion: true },
    });
    const result = await auth.api.signInEmail({
      body: { ...input.data, email, rememberMe: false },
      headers: requestHeaders,
    });
    if (
      !(await staffAccessForUser(
        result.user.id,
        account?.credentialVersion ?? -1,
      ))
    ) {
      await auth.api.signOut({ headers: requestHeaders });
      console.warn("Staff sign-in denied.");
      return { error: "Email або пароль не підходять." };
    }
  } catch {
    console.warn("Staff sign-in denied.");
    return { error: "Email або пароль не підходять." };
  }

  await clearSignInAccountLimit(input.data.email).catch(() => {
    console.error("Staff sign-in account limit reset unavailable.");
  });
  console.info("Staff sign-in accepted.");
  const appointment = bookingId.safeParse(form.get("appointment"));
  redirect(
    appointment.success ? `/admin/appointments/${appointment.data}` : "/admin",
  );
}

export async function signOut() {
  await adminAuth()?.api.signOut({ headers: await headers() });
  redirect("/admin/login");
}
