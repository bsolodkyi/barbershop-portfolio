import Link from "next/link";
import {
  appointmentScope,
  requireStaff,
  staffLocations,
} from "../../../features/admin/access";
import {
  calendarDates,
  calendarViews,
  offsetCalendarDate,
  parseCalendarDate,
  parseCalendarView,
  type CalendarView,
} from "../../../features/admin/calendar";
import { DatePicker } from "../../../components/ui/date-picker";
import { CalendarRefresh } from "./calendar-refresh";
import {
  bookingId,
  localBookingDate,
} from "../../../features/booking/availability";
import { bookingDatabase } from "../../../features/booking/database";
import { getBookingDays } from "../../../features/booking/slots";
import { barberBusyPeriods } from "../../../features/calendar/sync";

import { CabinetSelect } from "../../../components/ui/cabinet-select";
import {
  CalendarAgenda,
  MonthCalendar,
  WeekCalendar,
  calendarDayLabel,
  type CalendarDay,
  type CalendarItem,
} from "./calendar-views";
import styles from "./calendar.module.css";

const viewLabels = { week: "Тиждень", month: "Місяць", day: "День" };
const navigationLabels = {
  week: ["Попередній тиждень", "Наступний тиждень"],
  month: ["Попередній місяць", "Наступний місяць"],
  day: ["Попередній день", "Наступний день"],
};

export const metadata = { title: "Календар записів" };
export const dynamic = "force-dynamic";

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const access = await requireStaff();
  const search = await searchParams;
  const db = bookingDatabase();
  const locations = await staffLocations(access);
  const locationId = bookingId.safeParse(search.locationId).data;
  const location =
    locations.find(({ id }) => id === locationId) ?? locations[0];

  if (!location)
    return (
      <main>
        <h1 className={styles.pageTitle}>Календар записів</h1>
        <p>Локацій поки немає.</p>
      </main>
    );

  const { timeZone } = location;
  const date = parseCalendarDate(search.date, timeZone);
  const view = parseCalendarView(search.view);
  const today = localBookingDate(new Date(), timeZone);
  const dates = calendarDates(date, view);
  const daysInView = getBookingDays(dates[0], dates.at(-1)!, timeZone).map(
    ({ day }, index) => ({ date: dates[index], ...day }),
  );
  const range = {
    startsAt: daysInView[0].startsAt,
    endsAt: daysInView.at(-1)!.endsAt,
  };
  const barbers = await db.barber.findMany({
    where: {
      locationId: location.id,
      ...(access.role === "BARBER" && { id: access.barberId }),
    },
    orderBy: [{ active: "desc" }, { name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, active: true },
  });
  const selected = bookingId.safeParse(search.barberId).data;
  const barberId = barbers.find(({ id }) => id === selected)?.id;

  const appointments = await db.appointment.findMany({
    where: {
      ...appointmentScope(access),
      locationId: location.id,
      ...(barberId !== undefined && { barberId }),
      startsAt: { lt: range.endsAt },
      endsAt: { gt: range.startsAt },
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      status: true,
      barber: { select: { id: true, name: true } },
      service: { select: { name: true } },
      client: { select: { name: true } },
    },
  });

  const selectedBarbers = barbers.filter(
    (barber) => barberId === undefined || barber.id === barberId,
  );
  const calendarResults = await Promise.allSettled(
    selectedBarbers.map(async (barber) =>
      (await barberBusyPeriods(barber.id, range)).map((period, index) => ({
        ...period,
        key: `busy-${barber.id}-${index}`,
        barber,
      })),
    ),
  );
  const calendarUnavailable = calendarResults.some(
    (result) => result.status === "rejected",
  );
  const items: CalendarItem[] = [
    ...appointments.map((item) => ({ ...item, key: `appointment-${item.id}` })),
    ...calendarResults.flatMap((result) =>
      result.status === "fulfilled" ? result.value : [],
    ),
  ].sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime());

  const days: CalendarDay[] = daysInView.map((day) => ({
    ...day,
    items: items.filter(
      ({ startsAt, endsAt }) => startsAt < day.endsAt && endsAt > day.startsAt,
    ),
  }));
  const selectedDay = days.find((day) => day.date.equals(date))!;
  const headerTitle =
    view === "day"
      ? calendarDayLabel(selectedDay)
      : view === "month"
        ? new Intl.DateTimeFormat("uk-UA", {
            month: "long",
            year: "numeric",
            timeZone,
          }).format(range.startsAt)
        : new Intl.DateTimeFormat("uk-UA", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone,
          }).formatRange(range.startsAt, days.at(-1)!.startsAt);
  const dateLink = (value = date, inView: CalendarView = view) => {
    const query = new URLSearchParams({
      locationId: String(location.id),
      date: value.toString(),
      view: inView,
    });
    if (barberId !== undefined) query.set("barberId", String(barberId));
    return `/admin?${query}`;
  };
  const previous = offsetCalendarDate(date, view, -1);
  const next = offsetCalendarDate(date, view, 1);
  const settings = {
    today: today.toString(),
    timeZone,
    dayHref: (value: typeof date) => dateLink(value, "day"),
  };

  return (
    <main className={styles.workspace}>
      <CalendarRefresh />
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>Календар записів</h1>
        {access.role === "ADMIN" && (
          <Link
            className={styles.newBooking}
            href={`/admin/appointments/new?locationId=${location.id}&date=${date}${barberId ? `&barberId=${barberId}` : ""}`}
          >
            Новий запис
          </Link>
        )}
      </header>
      <form
        action="/admin"
        className={styles.filters}
        data-split={access.role === "ADMIN" || locations.length > 1}
      >
        <input type="hidden" name="view" value={view} />
        <DatePicker
          name="date"
          key={date.toString()}
          today={today.toString()}
          defaultValue={date.toString()}
          overlay
        />
        {locations.length > 1 ? (
          <CabinetSelect
            key={location.id}
            name="locationId"
            label="Локація"
            defaultValue={String(location.id)}
            options={locations.map(({ id, name }) => ({
              value: String(id),
              label: name,
            }))}
          />
        ) : (
          <input type="hidden" name="locationId" value={location.id} />
        )}
        {access.role === "ADMIN" && (
          <CabinetSelect
            key={`barber:${location.id}:${barberId ?? ""}`}
            name="barberId"
            label="Майстер"
            defaultValue={barberId === undefined ? "" : String(barberId)}
            options={[
              { value: "", label: "Усі майстри" },
              ...barbers.map(({ id, name, active }) => ({
                value: String(id),
                label: active ? name : `${name} · Неактивний`,
              })),
            ]}
          />
        )}
        <button className={styles.button} type="submit">
          Показати
        </button>
      </form>
      <section
        className={styles.calendarSurface}
        aria-labelledby="calendar-period"
      >
        <header className={styles.periodHeader}>
          <div>
            <h2 className={styles.periodTitle} id="calendar-period">
              {headerTitle}
            </h2>
            <p className={styles.meta}>
              {location.name} · {timeZone}
            </p>
          </div>
          <nav className={styles.viewTabs} aria-label="Режим календаря">
            {calendarViews.map((mode) => (
              <Link
                className={styles.button}
                href={dateLink(date, mode)}
                key={mode}
                aria-current={mode === view ? "page" : undefined}
              >
                {viewLabels[mode]}
              </Link>
            ))}
          </nav>
          <nav className={styles.periodNav} aria-label="Навігація календарем">
            {previous && (
              <Link
                className={styles.button}
                href={dateLink(previous)}
                aria-label={navigationLabels[view][0]}
                title={navigationLabels[view][0]}
              >
                ‹
              </Link>
            )}
            <Link className={styles.button} href={dateLink(today)}>
              Сьогодні
            </Link>
            {next && (
              <Link
                className={styles.button}
                href={dateLink(next)}
                aria-label={navigationLabels[view][1]}
                title={navigationLabels[view][1]}
              >
                ›
              </Link>
            )}
          </nav>
        </header>
        {calendarUnavailable && (
          <p role="status" className={styles.warning}>
            Частину подій Google Calendar не вдалося перевірити. Онови сторінку
            пізніше.
          </p>
        )}
        {view === "week" && (
          <WeekCalendar
            {...settings}
            days={days}
            selected={selectedDay}
            mobileDayHref={(value) => dateLink(value, "week")}
          />
        )}
        {view === "month" && <MonthCalendar {...settings} days={days} />}
        {view === "day" && (
          <CalendarAgenda day={selectedDay} timeZone={timeZone} />
        )}
      </section>
    </main>
  );
}
