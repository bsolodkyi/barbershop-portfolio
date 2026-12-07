import { createHash, sign } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";

const api = "https://www.googleapis.com/calendar/v3";
const tokenUrl = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/calendar.events";
let cachedToken:
  { account: string; value: string; expiresAt: number } | undefined;

export type CalendarPeriod = { startsAt: Date; endsAt: Date };

export type CalendarConfig = {
  GOOGLE_CALENDAR_SERVICE_ACCOUNT?: string;
  GOOGLE_CALENDAR_NAMESPACE?: string;
  GOOGLE_CALENDAR_IDS?: string;
};

function calendarEnvironment(): CalendarConfig {
  return {
    GOOGLE_CALENDAR_SERVICE_ACCOUNT:
      process.env.GOOGLE_CALENDAR_SERVICE_ACCOUNT,
    GOOGLE_CALENDAR_NAMESPACE: process.env.GOOGLE_CALENDAR_NAMESPACE,
    GOOGLE_CALENDAR_IDS: process.env.GOOGLE_CALENDAR_IDS,
  };
}

export function googleCalendarEnabled(
  config: CalendarConfig = calendarEnvironment(),
) {
  return Boolean(
    config.GOOGLE_CALENDAR_SERVICE_ACCOUNT?.trim() &&
    config.GOOGLE_CALENDAR_NAMESPACE?.trim() &&
    config.GOOGLE_CALENDAR_IDS?.trim(),
  );
}

export function linkedCalendar(
  barberId: number,
  config: CalendarConfig = calendarEnvironment(),
) {
  const idsConfig = config.GOOGLE_CALENDAR_IDS;
  if (!idsConfig || !googleCalendarEnabled(config)) return undefined;
  const ids = z
    .record(z.string(), z.string().min(1))
    .parse(JSON.parse(idsConfig));
  if (
    Object.values(ids).includes("primary") ||
    new Set(Object.values(ids)).size !== Object.values(ids).length
  )
    throw new Error("Use distinct, explicit Google Calendar IDs.");
  return ids[String(barberId)];
}

export function managedEventPrefix(
  config: CalendarConfig = calendarEnvironment(),
) {
  const namespace = config.GOOGLE_CALENDAR_NAMESPACE;
  if (!namespace) throw new Error("GOOGLE_CALENDAR_NAMESPACE is required.");
  return (
    "c74" + createHash("sha256").update(namespace).digest("hex").slice(0, 16)
  );
}

const credentials = z.object({
  client_email: z.email(),
  private_key: z.string().min(1),
});
const tokenResponse = z.object({
  access_token: z.string(),
  expires_in: z.number(),
});

async function accessToken(config: CalendarConfig = calendarEnvironment()) {
  const account = credentials.parse(
    JSON.parse(config.GOOGLE_CALENDAR_SERVICE_ACCOUNT ?? "{}"),
  );
  const now = Math.floor(Date.now() / 1000);
  if (
    cachedToken?.account === account.client_email &&
    cachedToken.expiresAt > now + 30
  )
    return cachedToken.value;
  const claims = [
    { alg: "RS256", typ: "JWT" },
    {
      iss: account.client_email,
      scope,
      aud: tokenUrl,
      iat: now,
      exp: now + 3500,
    },
  ]
    .map((value) => Buffer.from(JSON.stringify(value)).toString("base64url"))
    .join(".");
  const signature = sign(
    "RSA-SHA256",
    Buffer.from(claims),
    account.private_key,
  ).toString("base64url");
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: claims + "." + signature,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(3500),
  });
  if (!response.ok) throw new Error("Calendar authorization failed.");
  const token = tokenResponse.parse(await response.json());
  cachedToken = {
    account: account.client_email,
    value: token.access_token,
    expiresAt: now + token.expires_in,
  };
  return token.access_token;
}

function eventsUrl(calendarId: string) {
  return `${api}/calendars/${encodeURIComponent(calendarId)}/events`;
}

async function calendarFetch(
  url: string,
  token: string,
  method = "GET",
  body?: unknown,
) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(3500),
  });
  if (response.status === 401) cachedToken = undefined;
  return response;
}

const calendarDate = z.object({
  date: z.iso.date().optional(),
  dateTime: z.iso.datetime({ offset: true, local: true }).optional(),
  timeZone: z.string().optional(),
});
const eventPage = z.object({
  timeZone: z.string().optional(),
  nextPageToken: z.string().optional(),
  items: z
    .array(
      z.object({
        id: z.string(),
        status: z.string().optional(),
        transparency: z.string().optional(),
        eventType: z.string().optional(),
        attendees: z
          .array(
            z.object({
              self: z.boolean().optional(),
              responseStatus: z.string().optional(),
            }),
          )
          .optional(),
        start: calendarDate.optional(),
        end: calendarDate.optional(),
      }),
    )
    .default([]),
});

function eventTime(
  value: z.infer<typeof calendarDate> | undefined,
  zone: string,
) {
  if (value?.dateTime) {
    const instant = /(?:Z|[+-]\d{2}:\d{2})$/.test(value.dateTime)
      ? Temporal.Instant.from(value.dateTime)
      : Temporal.PlainDateTime.from(value.dateTime)
          .toZonedDateTime(value.timeZone ?? zone)
          .toInstant();
    return new Date(instant.epochMilliseconds);
  }
  if (value?.date)
    return new Date(
      Temporal.PlainDate.from(value.date).toZonedDateTime(
        value.timeZone ?? zone,
      ).epochMilliseconds,
    );
  throw new Error("Calendar event has no time.");
}

export async function googleBusyPeriods(
  calendarId: string,
  day: CalendarPeriod,
  config: CalendarConfig = calendarEnvironment(),
) {
  const prefix = managedEventPrefix(config);
  const token = await accessToken(config);
  const query = new URLSearchParams({
    timeMin: day.startsAt.toISOString(),
    timeMax: day.endsAt.toISOString(),
    singleEvents: "true",
    showDeleted: "false",
    maxResults: "2500",
    fields:
      "timeZone,nextPageToken,items(id,status,transparency,eventType,attendees(self,responseStatus),start,end)",
  });
  const periods: CalendarPeriod[] = [];
  do {
    const response = await calendarFetch(
      eventsUrl(calendarId) + "?" + query,
      token,
    );
    if (!response.ok) throw new Error("Calendar events could not be read.");
    const page = eventPage.parse(await response.json());
    for (const event of page.items) {
      if (
        event.id.startsWith(prefix) ||
        event.status === "cancelled" ||
        event.transparency === "transparent" ||
        event.eventType === "workingLocation" ||
        event.attendees?.some(
          (attendee) => attendee.self && attendee.responseStatus === "declined",
        )
      )
        continue;
      const startsAt = eventTime(event.start, page.timeZone ?? "UTC");
      const endsAt = eventTime(event.end, page.timeZone ?? "UTC");
      if (!(startsAt < endsAt))
        throw new Error("Invalid Calendar event period.");
      if (startsAt < day.endsAt && endsAt > day.startsAt)
        periods.push({ startsAt, endsAt });
    }
    if (!page.nextPageToken) return periods;
    query.set("pageToken", page.nextPageToken);
  } while (true);
}

function calendarText(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function writeGoogleEvent(
  calendarId: string,
  eventId: string,
  period:
    | (CalendarPeriod & { client: { name: string }; service: { name: string } })
    | null,
) {
  const token = await accessToken();
  const collection = eventsUrl(calendarId);
  const item = `${collection}/${encodeURIComponent(eventId)}?sendUpdates=none`;
  if (!period) {
    const response = await calendarFetch(item, token, "DELETE");
    if (!response.ok && response.status !== 404 && response.status !== 410)
      throw new Error("Calendar event could not be deleted.");
    return;
  }

  const event = {
    summary: "cabinet.74 · Запис",
    description: `Клієнт — ${calendarText(period.client.name)}<br>Послуга — ${calendarText(period.service.name)}`,
    start: { dateTime: period.startsAt.toISOString() },
    end: { dateTime: period.endsAt.toISOString() },
    transparency: "opaque",
    visibility: "private",
  };
  // Reuse the stored event ID when moving a booking on the same calendar.
  let response = await calendarFetch(item, token, "PATCH", event);
  if (response.status === 404) {
    response = await calendarFetch(
      collection + "?sendUpdates=none",
      token,
      "POST",
      { ...event, id: eventId },
    );
    if (response.status === 409)
      response = await calendarFetch(item, token, "PATCH", event);
  }
  if (!response.ok) throw new Error("Calendar event could not be saved.");
}
