import { bookingDateRange } from "./working-dates";

type Option = { id: number; name: string };
type Barber = Option & {
  disabledServices: { serviceId: number }[];
  locationId: number;
  location: { name: string; timeZone: string };
};
export type BookingStartSelection = {
  serviceId?: string | string[];
  barberId?: string | string[];
};

export async function bookingStartData({
  services,
  barbers,
  selection,
  addressLabel,
  confirmationEmailEnabled,
  loadWorkingDates,
}: {
  services: Option[];
  barbers: Barber[];
  selection: BookingStartSelection;
  addressLabel: string;
  confirmationEmailEnabled: boolean;
  loadWorkingDates: (
    ids: number[],
    timeZone: string,
    range: ReturnType<typeof bookingDateRange>,
  ) => Promise<Map<number, string[]>>;
}) {
  if (services.length === 0) return null;

  const bookableBarbers = barbers
    .map(({ disabledServices, ...barber }) => {
      const excluded = new Set(
        disabledServices.map(({ serviceId }) => serviceId),
      );
      return {
        ...barber,
        services: services
          .filter(({ id }) => !excluded.has(id))
          .map(({ id, name }) => ({ id, name })),
      };
    })
    .filter(({ services }) => services.length > 0);
  const offersRequested = ({ services }: (typeof bookableBarbers)[number]) =>
    services.some(({ id }) => String(id) === selection.serviceId);
  const barber =
    bookableBarbers.find(({ id }) => String(id) === selection.barberId) ??
    bookableBarbers.find(offersRequested) ??
    bookableBarbers[0];
  if (!barber) return null;

  const { location, locationId } = barber;
  const localBarbers = bookableBarbers
    .filter((candidate) => candidate.locationId === locationId)
    .map(({ id, name, services }) => ({ id, name, services }));
  const range = bookingDateRange(new Date(), location.timeZone);
  const workingDates = await loadWorkingDates(
    localBarbers.map(({ id }) => id),
    location.timeZone,
    range,
  );
  return {
    location: {
      ...location,
      id: locationId,
      barbers: localBarbers.map((barber) => ({
        ...barber,
        workingDates: workingDates.get(barber.id) ?? [],
      })),
    },
    addressLabel,
    confirmationEmailEnabled,
    serviceId:
      barber.services.find(({ id }) => String(id) === selection.serviceId)
        ?.id ?? barber.services[0].id,
    barberId: barber.id,
    minDate: range.minDate.toString(),
    maxDate: range.maxDate.toString(),
  };
}

export type PublicBookingStart = NonNullable<
  Awaited<ReturnType<typeof bookingStartData>>
>;

export function bookingStartSelection(request: Request): BookingStartSelection {
  const { searchParams } = new URL(request.url);
  const services = searchParams.getAll("serviceId");
  const barbers = searchParams.getAll("barberId");
  return {
    serviceId: services.length === 1 ? services[0] : undefined,
    barberId: barbers.length === 1 ? barbers[0] : undefined,
  };
}
