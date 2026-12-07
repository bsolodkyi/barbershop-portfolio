"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { z } from "zod";
import {
  publicBookingContact,
  publicPhoneDigits,
  publicPhoneInputDigits,
  publicPhonePrefix,
} from "../../../features/booking/contact";
import {
  getSavedContact,
  getServerContact,
  saveContact,
  subscribeToSavedContact,
} from "./contact-storage";
import { CabinetSelect } from "../../../components/ui/cabinet-select";
import { BookingStartLink } from "../../../components/layout/booking-start-link";
import { DatePicker } from "../../../components/ui/date-picker";
import styles from "./booking-controls.module.css";
import controls from "../../../components/ui/cabinet-form-controls.module.css";
import { formatDuration } from "../../../features/booking/duration";

type NamedOption = { id: number; name: string };
type Props = {
  location: NamedOption & {
    timeZone: string;
    barbers: (NamedOption & {
      services: NamedOption[];
      workingDates: string[];
    })[];
  };
  serviceId: number;
  barberId: number;
  minDate: string;
  maxDate: string;
  addressLabel: string;
  confirmationEmailEnabled: boolean;
};

type Query = {
  locationId: string;
  serviceId: string;
  date: string;
  barberId: string;
};
type OfferedTime = { startsAt: string; minMinutes: number; maxMinutes: number };
type Availability = { query: Query; times: OfferedTime[] };
type SlotSearch = { key: string; start: () => void; cancel: () => void };
const slotSearchDelay = 180;
type Confirmation = {
  startsAt: string;
  durationMinutes: number;
  barber: NamedOption;
  serviceName: string;
};
type Notice = { text: string; conflict?: boolean };
const contactFields = [
  {
    name: "name",
    label: "Ім’я",
    type: "text",
    autoComplete: "name",
    maxLength: 80,
    required: true,
  },
  {
    name: "phone",
    label: "Телефон",
    type: "tel",
    inputMode: "numeric",
    autoComplete: "tel-national",
    required: true,
  },
  {
    name: "email",
    label: "Електронна пошта (необов’язково)",
    type: "email",
    autoComplete: "email",
    maxLength: 254,
  },
] as const;
type Contact = Record<(typeof contactFields)[number]["name"], string>;
type BookingErrors = Partial<Record<keyof Contact | "startsAt", string>>;
const errorClass = `${styles.feedback} mt-1 rounded border-s-2 px-3 py-2 text-sm`;

async function loadSlots(
  query: Query,
  signal?: AbortSignal,
): Promise<Availability> {
  const response = await fetch(
    `/api/booking/slots?${new URLSearchParams(query)}`,
    { credentials: "omit", signal },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(
      result?.error?.message ?? "Не вдалося отримати вільний час.",
    );
  }
  const slots: { startsAt: string; durationMinutes: number }[] = result.slots;
  const times = new Map<string, OfferedTime>();
  for (const { startsAt, durationMinutes } of slots) {
    const time = times.get(startsAt);
    if (time) {
      time.minMinutes = Math.min(time.minMinutes, durationMinutes);
      time.maxMinutes = Math.max(time.maxMinutes, durationMinutes);
    } else {
      times.set(startsAt, {
        startsAt,
        minMinutes: durationMinutes,
        maxMinutes: durationMinutes,
      });
    }
  }
  return { query, times: [...times.values()] };
}

export function BookingForm({
  location,
  serviceId,
  barberId,
  minDate,
  maxDate,
  addressLabel,
  confirmationEmailEnabled,
}: Props) {
  const [selectedBarber, setSelectedBarber] = useState(
    () =>
      location.barbers.find(({ id }) => id === barberId) ?? location.barbers[0],
  );
  const [selectedService, setSelectedService] = useState(serviceId);
  const [selectedDate, setSelectedDate] = useState(
    () => selectedBarber.workingDates[0] ?? "",
  );
  const services = selectedBarber.services;
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [contact, setContact] = useState<Contact>({
    name: "",
    phone: "",
    email: "",
  });
  const [errors, setErrors] = useState<BookingErrors>({});
  const [remember, setRemember] = useState(false);
  const saved = useSyncExternalStore(
    subscribeToSavedContact,
    getSavedContact,
    getServerContact,
  );
  const [startsAt, setStartsAt] = useState("");
  const [pending, setPending] = useState<"search" | "booking" | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const activeSearch = useRef<SlotSearch | null>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const confirmationHeading = useRef<HTMLHeadingElement>(null);
  const time = new Intl.DateTimeFormat("uk-UA", {
    timeZone: location.timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
  const timeWithOffset = new Intl.DateTimeFormat("uk-UA", {
    timeZone: location.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const fullDate = new Intl.DateTimeFormat("uk-UA", {
    timeZone: location.timeZone,
    dateStyle: "long",
    timeStyle: "short",
  });

  useEffect(() => {
    if (confirmation) confirmationHeading.current?.focus();
    else if (notice?.conflict) feedback.current?.focus();
  }, [confirmation, notice]);

  useEffect(() => () => activeSearch.current?.cancel(), []);

  function resetSearch() {
    activeSearch.current?.cancel();
    activeSearch.current = null;
    setStartsAt("");
    setErrors({});
    setNotice(null);
  }

  function search(
    date: string,
    barber: number,
    service: number,
    immediate = false,
  ) {
    const query = {
      locationId: String(location.id),
      serviceId: String(service),
      date,
      barberId: String(barber),
    };
    const key = new URLSearchParams(query).toString();
    if (activeSearch.current?.key === key) return;

    resetSearch();
    setSelectedDate(date);
    setPending("search");
    const controller = new AbortController();
    let timer: number | undefined;
    let started = false;

    async function run() {
      try {
        const result = await loadSlots(query, controller.signal);
        if (!controller.signal.aborted) setAvailability(result);
      } catch (error) {
        if (controller.signal.aborted) return;
        setAvailability(null);
        setNotice({
          text:
            error instanceof Error && !(error instanceof TypeError)
              ? error.message
              : "Не вдалося отримати вільний час. Спробуй ще раз.",
        });
      } finally {
        if (!controller.signal.aborted) {
          activeSearch.current = null;
          setPending(null);
        }
      }
    }

    function start() {
      window.clearTimeout(timer);
      if (started) return;
      started = true;
      void run();
    }

    activeSearch.current = {
      key,
      start,
      cancel() {
        window.clearTimeout(timer);
        controller.abort();
      },
    };
    if (immediate) start();
    else timer = window.setTimeout(start, slotSearchDelay);
  }

  function fillSavedContact() {
    if (!saved) return;
    try {
      const result = publicBookingContact.safeParse(JSON.parse(saved));
      if (result.success) {
        setContact({
          ...result.data,
          phone: result.data.phone.slice(publicPhonePrefix.length),
          email: result.data.email ?? "",
        });
        setErrors((current) => ({ startsAt: current.startsAt }));
        setRemember(true);
      }
    } catch {
      saveContact(null);
    }
  }

  function updateContact(name: keyof Contact, value: string) {
    setContact((current) => ({ ...current, [name]: value }));
    if (errors[name]) validateContactField(name, value);
  }

  function updatePhone(event: ChangeEvent<HTMLInputElement>) {
    const { value } = event.currentTarget;
    const { nativeEvent } = event;
    if (
      value.length > publicPhoneDigits &&
      nativeEvent instanceof InputEvent &&
      nativeEvent.inputType === "insertText" &&
      nativeEvent.data?.length === 1
    )
      return;

    const digits = publicPhoneInputDigits(value);
    if (digits !== undefined) updateContact("phone", digits);
  }

  function validateContactField(name: keyof Contact, value: string) {
    const result = publicBookingContact.shape[name].safeParse(value);
    const message = result.success
      ? undefined
      : result.error.issues[0]?.message;
    setErrors((current) =>
      current[name] === message ? current : { ...current, [name]: message },
    );
  }

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !availability?.times.length) return;
    const form = event.currentTarget;
    const parsed = publicBookingContact.safeParse(contact);
    const messages = parsed.success
      ? {}
      : z.flattenError(parsed.error).fieldErrors;
    const validation: BookingErrors = {
      startsAt: startsAt ? undefined : "Будь ласка, оберіть час запису.",
      name: messages.name?.[0],
      phone: messages.phone?.[0],
      email: messages.email?.[0],
    };
    setErrors(validation);
    setNotice(null);
    const firstError = (["startsAt", "name", "phone", "email"] as const).find(
      (name) => validation[name],
    );
    if (firstError)
      requestAnimationFrame(() =>
        form
          .querySelector<HTMLInputElement>(`input[name="${firstError}"]`)
          ?.focus(),
      );
    if (!parsed.success || !startsAt) return;

    setPending("booking");
    try {
      const response = await fetch("/api/booking/appointments", {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...availability.query,
          ...parsed.data,
          startsAt,
        }),
      });
      const result = await response.json().catch(() => null);

      if (response.status === 409) {
        const busyTime = `На ${time.format(new Date(startsAt))} вже є запис.`;
        setStartsAt("");
        try {
          const latest = await loadSlots(availability.query);
          setAvailability(latest);
          setNotice({
            text: latest.times.length
              ? `${busyTime} Обери інший час з оновленого списку. Твої контакти залишилися у формі.`
              : `${busyTime} На цю дату вільних годин більше немає. Обери іншу дату.`,
            conflict: true,
          });
        } catch {
          setAvailability(null);
          setNotice({
            text: `${busyTime} Натисни «Знайти вільний час» ще раз.`,
            conflict: true,
          });
        }
        return;
      }

      if (!response.ok || !result) {
        setNotice({
          text: result?.error?.message ?? "Не вдалося підтвердити запис.",
        });
        return;
      }

      if (remember) saveContact(parsed.data);
      setConfirmation({
        startsAt: result.startsAt,
        durationMinutes: result.durationMinutes,
        barber: result.barber,
        serviceName:
          services.find(({ id }) => String(id) === availability.query.serviceId)
            ?.name ?? "Послуга",
      });
    } catch {
      setNotice({ text: "Не вдалося підтвердити запис. Спробуй ще раз." });
    } finally {
      setPending(null);
    }
  }

  if (confirmation) {
    return (
      <section
        className={`${styles.panel} ${styles.confirmation} space-y-4`}
        aria-labelledby="booking-confirmation"
      >
        <h2
          ref={confirmationHeading}
          id="booking-confirmation"
          tabIndex={-1}
          className={styles.legend}
        >
          Запис підтверджено
        </h2>
        <dl className="grid gap-3">
          <div>
            <dt className="site-muted">Коли</dt>
            <dd className="text-lg font-medium">
              {fullDate.format(new Date(confirmation.startsAt))}
            </dd>
          </div>
          <div>
            <dt className="site-muted">Послуга</dt>
            <dd>
              {confirmation.serviceName} ·{" "}
              {formatDuration(confirmation.durationMinutes)}
            </dd>
          </div>
          <div>
            <dt className="site-muted">Майстер</dt>
            <dd>{confirmation.barber.name}</dd>
          </div>
          <div>
            <dt className="site-muted">Адреса</dt>
            <dd>{addressLabel}</dd>
          </div>
        </dl>
        <BookingStartLink className="site-button">
          Створити ще один запис
        </BookingStartLink>
      </section>
    );
  }

  const searching = pending === "search";
  const times = availability?.times ?? [];
  const labels = times.map(({ startsAt }) => time.format(new Date(startsAt)));

  return (
    <div className="grid gap-6">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (pending === "booking" || !selectedDate) return;
          if (activeSearch.current) activeSearch.current.start();
          else search(selectedDate, selectedBarber.id, selectedService, true);
        }}
        className={styles.panel}
      >
        <fieldset
          disabled={pending === "booking"}
          className="grid min-w-0 gap-4"
        >
          <legend className={styles.legend}>Майстер, послуга і дата</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <CabinetSelect
              label="Майстер"
              name="barberId"
              testId="booking-barber"
              singleLine
              defaultValue={String(selectedBarber.id)}
              options={location.barbers.map(({ id, name }) => ({
                value: String(id),
                label: name,
              }))}
              onValueChange={(value) => {
                const barber = location.barbers.find(
                  ({ id }) => id === Number(value),
                );
                if (!barber) return;
                const service = barber.services.some(
                  ({ id }) => id === selectedService,
                )
                  ? selectedService
                  : barber.services[0].id;
                setSelectedBarber(barber);
                setSelectedService(service);
                if (barber.workingDates.includes(selectedDate)) {
                  search(selectedDate, barber.id, service);
                } else {
                  resetSearch();
                  setAvailability(null);
                  setPending(null);
                  setSelectedDate("");
                }
              }}
            />
            <CabinetSelect
              key={selectedBarber.id}
              label="Послуга"
              name="serviceId"
              testId="booking-service"
              singleLine
              defaultValue={String(selectedService)}
              options={services.map(({ id, name }) => ({
                value: String(id),
                label: name,
              }))}
              onValueChange={(value) => {
                const service = Number(value);
                setSelectedService(service);
                if (selectedDate)
                  search(selectedDate, selectedBarber.id, service);
              }}
            />
          </div>
          <DatePicker
            name="date"
            testId="booking-date"
            inline
            today={minDate}
            value={selectedDate}
            enabledDates={selectedBarber.workingDates}
            minDate={minDate}
            maxDate={maxDate}
            onDateSelect={(date) =>
              search(date, selectedBarber.id, selectedService)
            }
          />
          <div>
            <button
              className="site-text-link block min-h-11 text-start text-sm disabled:opacity-60"
              type="submit"
              disabled={!selectedDate}
            >
              Знайти вільний час
            </button>
            <span className="sr-only" role="status">
              {searching && "Шукаємо вільний час…"}
            </span>
            {!selectedBarber.workingDates.length && (
              <p role="status">
                У цього майстра немає робочих днів на доступний період.
              </p>
            )}
          </div>
        </fieldset>
      </form>

      {notice && (
        <p ref={feedback} tabIndex={-1} role="alert" className={errorClass}>
          {notice.text}
        </p>
      )}

      {availability &&
        (times.length === 0 ? (
          !notice?.conflict && (
            <p role="status" className={searching ? "invisible" : undefined}>
              На цю дату вільних годин немає. Обери іншу дату.
            </p>
          )
        ) : (
          <form
            onSubmit={book}
            noValidate
            className={styles.panel}
            aria-busy={searching}
          >
            <fieldset
              disabled={pending !== null}
              className="grid min-w-0 gap-5"
            >
              <legend className={styles.legend}>Час і контакти</legend>
              <fieldset className="min-w-0">
                <legend className={`${styles.slotLegend} mb-2`}>
                  Вільний час
                </legend>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {times.map(
                    ({ startsAt: start, minMinutes, maxMinutes }, index) => (
                      <label
                        key={start}
                        className="min-w-0 cursor-pointer"
                        data-testid={`booking-slot-${start}`}
                      >
                        <input
                          className="sr-only"
                          type="radio"
                          name="startsAt"
                          value={start}
                          checked={startsAt === start}
                          aria-describedby={
                            errors.startsAt ? "booking-time-error" : undefined
                          }
                          onChange={() => {
                            setStartsAt(start);
                            if (notice?.conflict) setNotice(null);
                            setErrors((current) => ({
                              ...current,
                              startsAt: undefined,
                            }));
                          }}
                          required
                        />
                        <span
                          className={`${styles.slot} grid min-h-12 place-content-center rounded border px-2 py-1 text-center font-semibold`}
                        >
                          <span>
                            {labels.indexOf(labels[index]) ===
                            labels.lastIndexOf(labels[index])
                              ? labels[index]
                              : timeWithOffset.format(new Date(start))}
                          </span>
                          <span className="text-xs font-normal">
                            {formatDuration(minMinutes, maxMinutes)}
                          </span>
                        </span>
                      </label>
                    ),
                  )}
                </div>
                {errors.startsAt && (
                  <p
                    className={errorClass}
                    id="booking-time-error"
                    role="alert"
                  >
                    {errors.startsAt}
                  </p>
                )}
              </fieldset>
              {saved && (
                <div className="flex flex-wrap items-center gap-x-4">
                  <button
                    type="button"
                    className="site-text-link min-h-11"
                    onClick={fillSavedContact}
                  >
                    Підставити збережені контакти
                  </button>
                  <button
                    type="button"
                    className="site-muted min-h-11 underline"
                    onClick={() => {
                      saveContact(null);
                      setRemember(false);
                    }}
                  >
                    Забути контакти
                  </button>
                </div>
              )}
              {contactFields.map(({ name, label, ...attributes }) => {
                const isPhone = name === "phone";
                const hint = name === "email" && confirmationEmailEnabled;
                const errorId = errors[name]
                  ? `booking-${name}-error`
                  : undefined;
                const description = [
                  hint ? "booking-email-hint" : undefined,
                  isPhone ? "booking-phone-prefix" : undefined,
                  errorId,
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <div key={name} className="grid min-w-0 gap-1">
                    <label
                      className={styles.contactLabel}
                      htmlFor={`booking-${name}`}
                    >
                      {label}
                    </label>
                    <div className={isPhone ? styles.phoneControl : undefined}>
                      {isPhone && (
                        <span
                          id="booking-phone-prefix"
                          className={styles.phonePrefix}
                        >
                          {publicPhonePrefix}
                        </span>
                      )}
                      <input
                        {...attributes}
                        id={`booking-${name}`}
                        className={controls.field}
                        name={name}
                        value={contact[name]}
                        aria-invalid={errors[name] ? true : undefined}
                        aria-describedby={description || undefined}
                        onChange={
                          isPhone
                            ? updatePhone
                            : (event) =>
                                updateContact(name, event.currentTarget.value)
                        }
                        onBlur={(event) =>
                          validateContactField(name, event.currentTarget.value)
                        }
                      />
                    </div>
                    {hint && (
                      <p id="booking-email-hint" className="site-muted text-sm">
                        На цю адресу надішлемо підтвердження запису.
                      </p>
                    )}
                    {errors[name] && (
                      <p className={errorClass} id={errorId} role="alert">
                        {errors[name]}
                      </p>
                    )}
                  </div>
                );
              })}
              <label className={"flex min-h-11 items-center gap-3 text-sm"}>
                <input
                  type="checkbox"
                  className={controls.checkbox}
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                />
                Запам’ятати контакти в цьому браузері
              </label>
              <button
                className={`site-button ${styles.submit} disabled:opacity-60`}
                type="submit"
              >
                {pending === "booking"
                  ? "Перевіряємо запис…"
                  : "Підтвердити запис"}
              </button>
            </fieldset>
          </form>
        ))}
    </div>
  );
}
