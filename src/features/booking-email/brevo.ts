import { z } from "zod";
import { business } from "../public-site/business";
import { publicSiteConfig } from "../public-site/seo";

const senderAddress = z.email().max(254);

export function getBrevoConfig() {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const sender = senderAddress.safeParse(
    process.env.BREVO_SENDER_EMAIL?.trim(),
  );
  const { base } = publicSiteConfig();
  if (!apiKey || !sender.success || !base) return null;
  return { apiKey, senderEmail: sender.data, base };
}

type Message = {
  email: string;
  subject: string;
  text: string;
  action?: URL;
};
export type SendResult = "accepted" | "retry" | "failed";

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function sendBrevoEmail(
  config: NonNullable<ReturnType<typeof getBrevoConfig>>,
  idempotencyKey: string,
  { email, subject, text, action }: Message,
): Promise<SendResult> {
  const actionLabel = "Відкрити запис в адмінці";
  const textContent = action
    ? `${text}\n\n${actionLabel}: ${action.href}`
    : text;
  const html = escapeHtml(text).split("\n").join("<br>");
  const link = action
    ? `<p><a href="${escapeHtml(action.href)}">${actionLabel}</a></p>`
    : "";
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "api-key": config.apiKey,
      },
      body: JSON.stringify({
        sender: { name: business.name, email: config.senderEmail },
        to: [{ email }],
        headers: { idempotencyKey },
        subject,
        textContent,
        htmlContent: `<html lang="uk"><body><p>${html}</p>${link}</body></html>`,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4_000),
    });

    if (response.status === 400) {
      const error = await response.json().catch(() => null);
      return error?.code === "duplicate_parameter" ? "accepted" : "failed";
    }
    await response.body?.cancel().catch(() => undefined);
    if (response.ok) return "accepted";
    return response.status === 408 ||
      response.status === 429 ||
      response.status >= 500
      ? "retry"
      : "failed";
  } catch {
    return "retry";
  }
}
