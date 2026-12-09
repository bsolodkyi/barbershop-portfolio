import { getBrevoConfig } from "../booking-email/brevo";
import { business } from "../public-site/business";
import { bookingStartData, bookingStartSelection } from "./booking-start-data";
import { neonBookingQuery } from "./neon-query";
import { readWorkingDates } from "./working-dates";

type StartInput = Parameters<typeof bookingStartData>[0];
type Catalog = Pick<StartInput, "services" | "barbers"> & {
  addressLabel: string | null;
};
type Schedule = {
  id: number;
  workingHours: {
    isoWeekday: number;
    startMinute: number;
    endMinute: number;
  }[];
  exceptions: { startsAt: string; endsAt: string; kind: "OPEN" | "BLOCK" }[];
};

export async function edgeBookingStart(request: Request, databaseUrl?: string) {
  const headers = { "Cache-Control": "no-store" };
  try {
    if (!databaseUrl) return Response.json(null, { headers });
    const db = neonBookingQuery(databaseUrl);
    const [catalog] = await db.$queryRaw<Catalog[]>`
      SELECT
        to_jsonb(ARRAY(
          SELECT jsonb_build_object('id', s.id, 'name', s.name)
          FROM services s WHERE s.active ORDER BY s.name, s.id
        )) AS services,
        to_jsonb(ARRAY(
          SELECT jsonb_build_object(
            'id', b.id, 'name', b.name, 'locationId', b.location_id,
            'location', jsonb_build_object('name', l.name, 'timeZone', l.time_zone),
            'disabledServices', to_jsonb(ARRAY(
              SELECT jsonb_build_object('serviceId', x.service_id)
              FROM barber_service_exclusions x WHERE x.barber_id = b.id
            ))
          )
          FROM barbers b JOIN locations l ON l.id = b.location_id
          WHERE b.active AND l.active ORDER BY b.name, b.id
        )) AS barbers,
        (SELECT address_label FROM public_contacts WHERE id = 1) AS "addressLabel"
    `;
    const data = await bookingStartData({
      services: catalog.services,
      barbers: catalog.barbers,
      addressLabel: catalog.addressLabel ?? business.address.label,
      selection: bookingStartSelection(request),
      confirmationEmailEnabled: Boolean(getBrevoConfig()),
      loadWorkingDates: (ids, timeZone, range) =>
        readWorkingDates(timeZone, range, async (startsAt, endsAt) => {
          const schedules = await db.$queryRaw<Schedule[]>`
            SELECT b.id,
              to_jsonb(ARRAY(
                SELECT jsonb_build_object(
                  'isoWeekday', w.iso_weekday, 'startMinute', w.start_minute,
                  'endMinute', w.end_minute
                )
                FROM working_hours w WHERE w.barber_id = b.id
              )) AS "workingHours",
              to_jsonb(ARRAY(
                SELECT jsonb_build_object(
                  'startsAt', e.starts_at, 'endsAt', e.ends_at, 'kind', e.kind
                )
                FROM schedule_exceptions e
                WHERE e.barber_id = b.id AND e.starts_at < ${endsAt} AND e.ends_at > ${startsAt}
              )) AS exceptions
            FROM barbers b WHERE b.id = ANY(${ids}::integer[])
          `;
          return schedules.map(({ exceptions, ...schedule }) => ({
            ...schedule,
            exceptions: exceptions.map(({ startsAt, endsAt, kind }) => ({
              startsAt: new Date(startsAt),
              endsAt: new Date(endsAt),
              kind,
            })),
          }));
        }),
    });
    return Response.json(data, { headers });
  } catch {
    return Response.json(null, { status: 503, headers });
  }
}
