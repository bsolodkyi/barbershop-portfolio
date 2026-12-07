import { generateKeyPairSync, randomInt } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { managedEventPrefix } from "../calendar/google";
import { deliverCalendarChanges, queueCalendarChange } from "../calendar/sync";
import { getBrevoConfig } from "../booking-email/brevo";
import { deliverBookingEmails } from "../booking-email/queue";
import { bookingInput, createBooking, rescheduleBooking } from "./appointments";
import {
  bookingDateRange,
  getAvailability,
  getWorkingDates,
  localBookingDate,
} from "./availability";
import { bookingDatabase } from "./database";
import { getPublicServices } from "./public-catalog";

describe.skipIf(process.env.BOOKING_INTEGRATION !== "1")(
  "booking against PostgreSQL",
  () => {
    let fixture: {
      locationId: number;
      barberId: number;
      secondBarberId: number;
      serviceId: number;
    };
    const phonePrefix = `+999${randomInt(1_000_000_000).toString().padStart(9, "0")}`;
    const phones = [1, 2, 3, 4, 5, 6].map((suffix) => phonePrefix + suffix);
    const clock = () => new Date("2026-11-23T07:00:00Z");
    const db = () => bookingDatabase();
    beforeAll(async () => {
      fixture = await db().$transaction(async (tx) => {
        const location = await tx.location.create({
          data: {
            name: "Fixture location",
            timeZone: "Europe/Kyiv",
          },
        });
        const barber = await tx.barber.create({
          data: { locationId: location.id, name: "Fixture barber" },
        });
        const secondBarber = await tx.barber.create({
          data: { locationId: location.id, name: "Fixture second barber" },
        });
        const service = await tx.service.create({
          data: {
            name: "Fixture service",
            durationMinutes: 45,
            priceMinor: 50000,
            currency: "UAH",
          },
        });
        await tx.workingHours.createMany({
          data: [barber.id, secondBarber.id].map((barberId) => ({
            barberId,
            isoWeekday: 1,
            startMinute: 600,
            endMinute: 735,
          })),
        });
        return {
          locationId: location.id,
          barberId: barber.id,
          secondBarberId: secondBarber.id,
          serviceId: service.id,
        };
      });
    });

    afterAll(async () => {
      if (!fixture) {
        await db().$disconnect();
        return;
      }
      const { locationId, barberId, secondBarberId, serviceId } = fixture;
      const barberIds = [barberId, secondBarberId];
      await db().$transaction([
        db().appointment.deleteMany({ where: { locationId } }),
        db().client.deleteMany({ where: { phone: { in: phones } } }),
        db().workingHours.deleteMany({
          where: { barberId: { in: barberIds } },
        }),
        db().barber.deleteMany({ where: { id: { in: barberIds } } }),
        db().location.deleteMany({ where: { id: locationId } }),
        db().service.deleteMany({ where: { id: serviceId } }),
      ]);
      await db().$disconnect();
    });

    it("refreshes cached public services after a catalog write commits", async () => {
      const { serviceId } = fixture;
      const serviceName = async () =>
        (await getPublicServices()).find(({ id }) => id === serviceId)?.name;
      const originalName = await serviceName();
      expect(originalName).toBe("Fixture service");
      expect(await serviceName()).toBe(originalName);

      try {
        await db().service.update({
          where: { id: serviceId },
          data: { name: "Renamed fixture service" },
        });
        expect(await serviceName()).toBe("Renamed fixture service");
      } finally {
        await db().service.update({
          where: { id: serviceId },
          data: { name: "Fixture service" },
        });
      }
      expect(await serviceName()).toBe(originalName);
    });

    it("lists working dates per barber after applying openings and closures", async () => {
      const { barberId, secondBarberId } = fixture;
      const timeZone = "Europe/Kyiv";
      const range = bookingDateRange(clock(), timeZone);
      const dates = () =>
        getWorkingDates(db(), [barberId, secondBarberId], timeZone, range);
      const sunday = "2026-12-06";
      const monday = "2026-12-07";
      const initial = await dates();
      expect(initial.get(barberId)).not.toContain(sunday);
      expect(initial.get(barberId)).toContain(monday);

      const exceptions = await db().scheduleException.createManyAndReturn({
        data: [
          {
            barberId,
            kind: "OPEN",
            startsAt: new Date("2026-12-05T22:00:00Z"),
            endsAt: new Date("2026-12-06T10:00:00Z"),
          },
          {
            barberId,
            kind: "BLOCK",
            startsAt: new Date("2026-12-07T08:00:00Z"),
            endsAt: new Date("2026-12-07T09:00:00Z"),
          },
          {
            barberId,
            kind: "BLOCK",
            startsAt: new Date("2026-12-07T09:00:00Z"),
            endsAt: new Date("2026-12-07T10:15:00Z"),
          },
        ],
        select: { id: true },
      });

      try {
        const updated = await dates();
        expect(updated.get(barberId)).toContain(sunday);
        expect(updated.get(barberId)).not.toContain("2026-12-05");
        expect(updated.get(barberId)).not.toContain(monday);
        expect(updated.get(secondBarberId)).toEqual(
          initial.get(secondBarberId),
        );
      } finally {
        await db().scheduleException.deleteMany({
          where: { id: { in: exceptions.map(({ id }) => id) } },
        });
      }
    });

    it("accepts only one concurrent request for the same barber and time", async () => {
      const { locationId, barberId, serviceId } = fixture;
      const base = {
        locationId,
        barberId,
        serviceId,
        date: "2026-11-23",
        startsAt: "2026-11-23T08:00:00Z",
        name: "Demo customer",
      };
      const results = await Promise.allSettled([
        createBooking(
          db(),
          bookingInput.parse({
            ...base,
            locationId: String(locationId),
            barberId: String(barberId),
            serviceId: String(serviceId),
            phone: phones[0],
          }),
          clock,
        ),
        createBooking(
          db(),
          bookingInput.parse({
            ...base,
            phone: phones[1],
          }),
          clock,
        ),
      ]);
      expect(
        results.filter(({ status }) => status === "fulfilled"),
      ).toHaveLength(1);
      const rejected = results.find(({ status }) => status === "rejected");
      expect(
        rejected?.status === "rejected" ? rejected.reason : undefined,
      ).toMatchObject({
        status: 409,
        code: "SLOT_UNAVAILABLE",
      });

      const rows = await db().appointment.findMany({ where: { locationId } });
      expect(rows).toHaveLength(1);
      const [saved] = rows;
      expect(saved.id).toBeGreaterThan(0);
      expect(saved).toMatchObject({
        durationMinutes: 45,
        priceMinor: 50000,
        currency: "UAH",
      });

      await expect(db().$executeRaw`
      INSERT INTO appointments (location_id, barber_id, service_id, client_id, starts_at,
        ends_at, duration_minutes, price_minor, currency, updated_at)
      VALUES (${locationId}, ${barberId}, ${serviceId}, ${saved.clientId},
        ${new Date("2026-11-23T08:15:00Z")}, ${new Date("2026-11-23T09:00:00Z")},
        45, 50000, 'UAH', now())
    `).rejects.toThrow(/23P01|appointments_no_confirmed_overlap/);

      await db().appointment.update({
        where: { id: saved.id },
        data: { status: "CANCELLED" },
      });
      const rebooked = await createBooking(
        db(),
        bookingInput.parse({ ...base, barberId: undefined, phone: phones[0] }),
        clock,
      );
      expect(rebooked.barber.id).toBe(barberId);
      expect(rebooked.status).toBe("CONFIRMED");
    });

    it("hides start times that overlap an existing booking and rejects stale requests", async () => {
      const { locationId, barberId, secondBarberId, serviceId } = fixture;
      const date = "2026-11-30";
      const saved = bookingInput.parse({
        locationId,
        barberId,
        serviceId,
        date,
        startsAt: `${date}T08:45:00Z`,
        phone: phones[0],
        name: "Customer with an existing booking",
      });
      await createBooking(db(), saved, clock);

      const schedule = await getAvailability(db(), saved, clock());
      expect(schedule.slots.map((slot) => slot.startsAt.toISOString())).toEqual(
        [`${date}T08:00:00.000Z`, `${date}T09:30:00.000Z`],
      );
      for (const minutes of ["30", "45"]) {
        await expect(
          createBooking(
            db(),
            {
              ...saved,
              phone: phones[1],
              startsAt: `${date}T08:${minutes}:00Z`,
            },
            clock,
          ),
        ).rejects.toMatchObject({ status: 409, code: "SLOT_UNAVAILABLE" });
      }
      expect(
        await db().appointment.count({
          where: { barberId, startsAt: { gte: new Date(date) } },
        }),
      ).toBe(1);

      const otherBarber = await getAvailability(
        db(),
        { ...saved, barberId: secondBarberId },
        clock(),
      );
      expect(otherBarber.slots).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ startsAt: new Date(saved.startsAt) }),
        ]),
      );
    });

    it("uses the selected barber's duration for slot eligibility and preserves it on rescheduling", async () => {
      const { locationId, barberId, secondBarberId, serviceId } = fixture;
      const override = { barberId: secondBarberId, serviceId };
      await db().barberServiceDuration.create({
        data: { ...override, durationMinutes: 15 },
      });
      const date = "2026-11-23";
      const input = bookingInput.parse({
        locationId,
        serviceId,
        date,
        startsAt: `${date}T09:45:00Z`,
        name: "Customer with a custom duration",
        phone: phones[2],
        email: "booking@example.test",
      });
      const availability = await getAvailability(db(), input, clock());
      expect(
        availability.slots.filter(
          (slot) => slot.startsAt.toISOString() === `${date}T09:45:00.000Z`,
        ),
      ).toMatchObject([
        { barber: { id: secondBarberId }, durationMinutes: 15 },
      ]);
      await expect(
        createBooking(db(), { ...input, barberId }, clock),
      ).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE" });
      const appointment = await createBooking(db(), input, clock);
      expect(appointment).toMatchObject({
        barber: { id: secondBarberId },
        durationMinutes: 15,
        endsAt: new Date(`${date}T10:00:00Z`),
      });

      await db().barberServiceDuration.update({
        where: { barberId_serviceId: override },
        data: { durationMinutes: 60 },
      });
      const move = { date, barberId, startsAt: `${date}T09:30:00Z` };
      await expect(
        rescheduleBooking(db(), appointment.id, move, {
          clock,
          ownerBarberId: barberId,
        }),
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
      await rescheduleBooking(db(), appointment.id, move, {
        clock,
        ownerBarberId: secondBarberId,
      });
      expect(
        await db().appointment.findUnique({ where: { id: appointment.id } }),
      ).toMatchObject({
        barberId: secondBarberId,
        contactEmail: "booking@example.test",
        durationMinutes: 15,
        endsAt: new Date(`${date}T09:45:00Z`),
        priceMinor: 50000,
      });
    });

    it("excludes disabled services from new bookings and keeps existing bookings movable", async () => {
      const { locationId, barberId, secondBarberId, serviceId } = fixture;
      const date = "2026-12-14";
      const pair = { barberId, serviceId };
      const secondPair = { barberId: secondBarberId, serviceId };
      const input = bookingInput.parse({
        ...pair,
        locationId,
        date,
        startsAt: `${date}T08:00:00Z`,
        name: "Customer with an existing service",
        phone: phones[0],
      });
      const booked = await createBooking(db(), input, clock);
      try {
        await db().barberServiceExclusion.create({ data: pair });

        await expect(
          getAvailability(db(), input, clock()),
        ).rejects.toMatchObject({
          code: "SERVICE_UNAVAILABLE",
        });
        const available = await getAvailability(
          db(),
          { ...input, barberId: undefined },
          clock(),
        );
        expect(available.slots.length).toBeGreaterThan(0);
        expect(
          available.slots.every(({ barber }) => barber.id === secondBarberId),
        ).toBe(true);
        await expect(
          createBooking(
            db(),
            { ...input, startsAt: `${date}T09:00:00Z` },
            clock,
          ),
        ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

        const move = { date, startsAt: `${date}T09:00:00Z` };
        await db().barberServiceExclusion.create({ data: secondPair });
        await expect(
          rescheduleBooking(
            db(),
            booked.id,
            { ...move, barberId: secondBarberId },
            { clock },
          ),
        ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
        await rescheduleBooking(
          db(),
          booked.id,
          { ...move, barberId },
          { clock },
        );
        expect(
          await db().appointment.findUnique({ where: { id: booked.id } }),
        ).toMatchObject({
          barberId,
          startsAt: new Date(move.startsAt),
          durationMinutes: booked.durationMinutes,
        });
      } finally {
        await db().barberServiceExclusion.deleteMany({
          where: { OR: [pair, secondPair] },
        });
        await db().appointment.delete({ where: { id: booked.id } });
      }

      const restored = await getAvailability(db(), input, clock());
      expect(restored.slots.length).toBeGreaterThan(0);
    });

    it("blocks external busy times and creates, moves and cancels a Google event with retries", async () => {
      const { locationId, barberId, serviceId } = fixture;
      const date = "2026-12-07";
      const calendarId = "test-calendar@example.test";
      const { privateKey } = generateKeyPairSync("rsa", {
        modulusLength: 2048,
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
        publicKeyEncoding: { type: "spki", format: "pem" },
      });
      vi.stubEnv("GOOGLE_CALENDAR_NAMESPACE", "integration-fixture");
      vi.stubEnv(
        "GOOGLE_CALENDAR_IDS",
        JSON.stringify({ [barberId]: calendarId }),
      );
      vi.stubEnv(
        "GOOGLE_CALENDAR_SERVICE_ACCOUNT",
        JSON.stringify({
          client_email: "service@example.test",
          private_key: privateKey,
        }),
      );

      let exportUnavailable = false;
      let lookupUnavailable = false;
      const remote = new Map<string, Record<string, unknown>>();
      const timed = (id: string, start: string, end: string) => ({
        id,
        start: { dateTime: `${date}T${start}:00Z` },
        end: { dateTime: `${date}T${end}:00Z` },
      });
      const request = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (resource, options) => {
          const url = new URL(String(resource));
          if (url.origin === "https://oauth2.googleapis.com")
            return Response.json({
              access_token: "test-token",
              expires_in: 3600,
            });
          expect(url.pathname).toContain(encodeURIComponent(calendarId));
          expect(new Headers(options?.headers).get("Authorization")).toBe(
            "Bearer test-token",
          );
          if (options?.method === "GET") {
            if (lookupUnavailable) return new Response(null, { status: 503 });
            expect(url.searchParams.get("singleEvents")).toBe("true");
            if (url.searchParams.get("timeMin")?.startsWith("2026-12-13")) {
              return Response.json({
                timeZone: "Europe/Kyiv",
                items: [
                  {
                    id: "all-day",
                    start: { date: "2026-12-14" },
                    end: { date: "2026-12-15" },
                  },
                ],
              });
            }
            if (!url.searchParams.has("pageToken"))
              return Response.json({
                nextPageToken: "second",
                items: [timed("personal", "08:30", "09:00")],
              });
            return Response.json({
              items: [
                {
                  ...timed("free", "09:00", "09:30"),
                  transparency: "transparent",
                },
                {
                  ...timed("declined", "09:30", "10:00"),
                  attendees: [{ self: true, responseStatus: "declined" }],
                },
                ...remote.values(),
              ],
            });
          }
          if (exportUnavailable) return new Response(null, { status: 503 });
          const id = url.pathname.split("/").at(-1) ?? "";
          if (options?.method === "DELETE") {
            remote.delete(id);
            return new Response(null, { status: 204 });
          }
          const body = JSON.parse(String(options?.body));
          expect(body.summary).toBe("cabinet.74 · Запис");
          expect(body.description).toBe(
            "Клієнт — Customer &lt;test&gt; &amp; family<br>Послуга — Fixture service",
          );
          expect(body.visibility).toBe("private");
          expect(JSON.stringify(body)).not.toContain(phones[3]);
          expect(JSON.stringify(body)).not.toContain("customer@example.test");
          if (options?.method === "POST") {
            remote.set(body.id, body);
            return Response.json(body);
          }
          if (!remote.has(id)) return new Response(null, { status: 404 });
          remote.set(id, { ...body, id });
          return Response.json(remote.get(id));
        });

      try {
        const selection = { locationId, barberId, serviceId, date };
        const available = await getAvailability(db(), selection, clock());
        expect(
          available.slots.map((slot) => slot.startsAt.toISOString()),
        ).toEqual([
          `${date}T09:00:00.000Z`,
          `${date}T09:15:00.000Z`,
          `${date}T09:30:00.000Z`,
        ]);
        await expect(
          getAvailability(db(), { ...selection, date: "2026-12-14" }, clock()),
        ).resolves.toMatchObject({ slots: [] });

        const input = bookingInput.parse({
          ...selection,
          startsAt: `${date}T09:00:00Z`,
          name: "Customer <test> & family",
          phone: phones[3],
          email: "customer@example.test",
        });
        await expect(
          createBooking(
            db(),
            { ...input, startsAt: `${date}T08:30:00Z` },
            clock,
          ),
        ).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE", status: 409 });
        lookupUnavailable = true;
        await expect(createBooking(db(), input, clock)).rejects.toMatchObject({
          code: "CALENDAR_UNAVAILABLE",
          status: 503,
        });
        lookupUnavailable = false;

        const booking = await createBooking(db(), input, clock);
        const projection = await db().appointment.findUniqueOrThrow({
          where: { id: booking.id },
          select: { id: true, googleCalendarId: true, googleEventId: true },
        });
        const eventId = projection.googleEventId!;
        expect(eventId.startsWith(managedEventPrefix())).toBe(true);
        exportUnavailable = true;
        await expect(deliverCalendarChanges(db(), booking.id)).resolves.toEqual(
          { delivered: 0, deferred: 1 },
        );
        expect(remote.size).toBe(0);
        await db().calendarChange.update({
          where: { eventId },
          data: { nextAttemptAt: new Date(0) },
        });
        exportUnavailable = false;
        await expect(deliverCalendarChanges(db(), booking.id)).resolves.toEqual(
          { delivered: 1, deferred: 0 },
        );
        expect(remote.get(eventId)).toMatchObject({
          start: { dateTime: `${date}T09:00:00.000Z` },
        });

        await rescheduleBooking(
          db(),
          booking.id,
          {
            date,
            barberId,
            startsAt: `${date}T09:15:00Z`,
          },
          { clock },
        );
        await expect(deliverCalendarChanges(db(), booking.id)).resolves.toEqual(
          { delivered: 1, deferred: 0 },
        );
        expect(remote.size).toBe(1);
        expect(remote.get(eventId)).toMatchObject({
          start: { dateTime: `${date}T09:15:00.000Z` },
        });

        await db().$transaction(async (tx) => {
          await tx.appointment.update({
            where: { id: booking.id },
            data: { status: "CANCELLED" },
          });
          await queueCalendarChange(tx, projection, null);
        });
        await expect(deliverCalendarChanges(db(), booking.id)).resolves.toEqual(
          { delivered: 1, deferred: 0 },
        );
        expect(remote.size).toBe(0);
        expect(
          await db().calendarChange.count({
            where: { appointmentId: booking.id },
          }),
        ).toBe(0);
      } finally {
        await db().calendarChange.deleteMany({
          where: {
            calendarId,
            appointmentId: {
              in: (
                await db().appointment.findMany({
                  where: { locationId },
                  select: { id: true },
                })
              ).map(({ id }) => id),
            },
          },
        });
        request.mockRestore();
        vi.unstubAllEnvs();
      }
    });

    it("creates bookings without personal integration credentials even if a calendar ID remains", async () => {
      const { locationId, barberId, serviceId } = fixture;
      const date = "2026-12-21";
      vi.stubEnv("BREVO_API_KEY", "");
      vi.stubEnv("BREVO_SENDER_EMAIL", "booking@example.test");
      vi.stubEnv("PUBLIC_SITE_URL", "https://cabinet.example.test");
      vi.stubEnv("GOOGLE_CALENDAR_SERVICE_ACCOUNT", "");
      vi.stubEnv("GOOGLE_CALENDAR_NAMESPACE", "test");
      vi.stubEnv(
        "GOOGLE_CALENDAR_IDS",
        JSON.stringify({ [barberId]: "old-calendar@example.test" }),
      );
      const request = vi.fn();
      vi.stubGlobal("fetch", request);

      try {
        const input = bookingInput.parse({
          locationId,
          barberId,
          serviceId,
          date,
          startsAt: `${date}T08:00:00Z`,
          name: "Demo customer",
          phone: phones[4],
          email: "customer@example.test",
        });
        const newBooking = await createBooking(db(), input, clock);
        expect(newBooking.status).toBe("CONFIRMED");
        await rescheduleBooking(
          db(),
          newBooking.id,
          { date, barberId, startsAt: `${date}T08:15:00Z` },
          { clock },
        );
        expect(
          await db().appointment.findUnique({ where: { id: newBooking.id } }),
        ).toMatchObject({ startsAt: new Date(`${date}T08:15:00Z`) });
        expect(
          await db().bookingEmail.count({
            where: { appointmentId: newBooking.id },
          }),
        ).toBe(0);
        expect(
          await db().calendarChange.count({
            where: { appointmentId: newBooking.id },
          }),
        ).toBe(0);
        expect(request).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
      }
    });

    it("notifies the assigned barber and retries a failed customer email without duplicates", async () => {
      const { locationId, barberId, secondBarberId, serviceId } = fixture;
      const barberEmail = "assigned@example.test";
      const customerEmail = "customer@example.test";
      const requestNow = new Date();
      const today = localBookingDate(requestNow, "Europe/Kyiv");
      const date = today.add({ days: 8 - today.dayOfWeek }).toString();
      const input = { locationId, serviceId, date };
      const messages: {
        email: string;
        key: string;
        text: string;
        html: string;
      }[] = [];
      const fetchBrevo = vi.fn(async (_url: string, request: RequestInit) => {
        const body = JSON.parse(String(request.body));
        const email = body.to[0].email;
        const key = body.headers.idempotencyKey;
        const seen = messages.some((message) => message.key === key);
        messages.push({
          email,
          key,
          text: body.textContent,
          html: body.htmlContent,
        });
        if (email === customerEmail) {
          return seen
            ? Response.json({ code: "duplicate_parameter" }, { status: 400 })
            : new Response(null, { status: 503 });
        }
        return Response.json({ messageId: "staff" }, { status: 201 });
      });
      vi.stubEnv("BREVO_API_KEY", "local-test-only");
      vi.stubEnv("BREVO_SENDER_EMAIL", "booking@example.test");
      vi.stubEnv("PUBLIC_SITE_URL", "https://cabinet.example.test");
      vi.stubGlobal("fetch", fetchBrevo);
      await db().barber.update({
        where: { id: barberId },
        data: { email: barberEmail },
      });
      await db().barber.update({
        where: { id: secondBarberId },
        data: { email: "other-barber@example.test" },
      });
      try {
        const { slots } = await getAvailability(db(), input, requestNow);
        const startsAt = slots.find(
          (slot) => slot.barber.id === barberId,
        )!.startsAt;
        const booking = bookingInput.parse({
          ...input,
          startsAt: startsAt.toISOString(),
          name: "Private customer name",
          phone: phones[4],
          email: customerEmail,
        });
        const saved = await createBooking(db(), booking, () => requestNow);
        expect(saved.barber.id).toBe(barberId);
        const config = getBrevoConfig()!;
        const [first, concurrent] = await Promise.all([
          deliverBookingEmails(db(), config, saved.id),
          deliverBookingEmails(db(), config, saved.id),
        ]);
        expect(first.accepted + concurrent.accepted).toBe(1);
        expect(first.deferred + concurrent.deferred).toBe(1);
        expect(messages.map(({ email }) => email).sort()).toEqual(
          [barberEmail, customerEmail].sort(),
        );
        const barberNotice = messages.find(
          ({ email }) => email === barberEmail,
        )!;
        expect(barberNotice.html).toContain(
          `href="https://cabinet.example.test/admin/login?appointment=${saved.id}"`,
        );
        expect(barberNotice.text).not.toContain(customerEmail);
        expect(barberNotice.text).not.toContain(booking.phone);
        expect(barberNotice.text).not.toContain(booking.name);
        const confirmation = messages.find(
          ({ email }) => email === customerEmail,
        )!;
        expect(confirmation.text).toContain("Майстер: Fixture barber");
        expect(confirmation.text).toContain("Адреса:");
        expect(confirmation.text).not.toContain("/admin/");
        expect(
          await db().appointment.findUnique({ where: { id: saved.id } }),
        ).toMatchObject({ status: "CONFIRMED" });

        await db().bookingEmail.updateMany({
          where: { appointmentId: saved.id },
          data: { nextAttemptAt: new Date(0) },
        });
        expect(
          await deliverBookingEmails(db(), config, saved.id),
        ).toMatchObject({ accepted: 1, deferred: 0 });
        expect(messages.at(-1)?.key).toBe(confirmation.key);
        expect(
          await deliverBookingEmails(db(), config, saved.id),
        ).toMatchObject({ accepted: 0 });
        expect(fetchBrevo).toHaveBeenCalledTimes(3);

        const manual = await createBooking(
          db(),
          {
            ...booking,
            barberId: secondBarberId,
            phone: phones[5],
            email: undefined,
          },
          () => requestNow,
        );
        expect(
          await deliverBookingEmails(db(), config, manual.id),
        ).toMatchObject({ accepted: 1 });
        expect(messages.at(-1)?.email).toBe("other-barber@example.test");

        await expect(
          createBooking(
            db(),
            { ...booking, barberId, phone: phones[5] },
            () => requestNow,
          ),
        ).rejects.toMatchObject({ status: 409 });
        expect(
          await db().bookingEmail.count({
            where: { appointmentId: { in: [saved.id, manual.id] } },
          }),
        ).toBe(0);
        await db().barber.update({
          where: { id: secondBarberId },
          data: { email: null },
        });
        const withoutRecipient = await createBooking(
          db(),
          {
            ...booking,
            barberId: secondBarberId,
            startsAt: manual.endsAt.toISOString(),
            email: undefined,
          },
          () => requestNow,
        );
        expect(withoutRecipient.status).toBe("CONFIRMED");
        expect(
          await db().bookingEmail.count({
            where: { appointmentId: withoutRecipient.id },
          }),
        ).toBe(0);
        expect(fetchBrevo).toHaveBeenCalledTimes(4);
      } finally {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
      }
    });

    it("accepts the last day of the next month when the local date is January 31", async () => {
      const { locationId, barberId, serviceId } = fixture;
      const clock = () => new Date("2027-01-30T22:10:00Z");
      const selection = { locationId, barberId, serviceId };
      await expect(
        getAvailability(db(), { ...selection, date: "2027-01-30" }, clock()),
      ).rejects.toMatchObject({ code: "DATE_OUT_OF_RANGE", status: 400 });
      await expect(
        getAvailability(db(), { ...selection, date: "2027-02-28" }, clock()),
      ).resolves.toMatchObject({ location: { id: locationId } });
      await expect(
        getAvailability(db(), { ...selection, date: "2027-03-01" }, clock()),
      ).rejects.toMatchObject({ code: "DATE_OUT_OF_RANGE", status: 400 });
      const input = bookingInput.parse({
        ...selection,
        date: "2027-03-01",
        startsAt: "2027-03-01T08:00:00Z",
        name: "Customer after the booking window",
        phone: phones[2],
      });
      await expect(createBooking(db(), input, clock)).rejects.toMatchObject({
        code: "DATE_OUT_OF_RANGE",
        status: 400,
      });
    });
  },
);
