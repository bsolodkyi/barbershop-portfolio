"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import styles from "./cabinet-form-controls.module.css";

const weekdays = [
  "Понеділок",
  "Вівторок",
  "Середа",
  "Четвер",
  "П’ятниця",
  "Субота",
  "Неділя",
];
const shortWeekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
const dateLabel = new Intl.DateTimeFormat("uk-UA", {
  dateStyle: "full",
  timeZone: "UTC",
});
const shortDateLabel = new Intl.DateTimeFormat("uk-UA", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});
const monthLabel = new Intl.DateTimeFormat("uk-UA", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function utcDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`);
}

function isoDate(date: Date) {
  if (date.getUTCFullYear() < 1) return "0001-01-01";
  if (date.getUTCFullYear() > 9999) return "9999-12-31";
  return date.toISOString().slice(0, 10);
}

function monthStart(iso: string) {
  return `${iso.slice(0, 7)}-01`;
}

function addDays(iso: string, days: number) {
  const date = utcDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return isoDate(date);
}

function addMonths(start: string, months: number) {
  const date = utcDate(start);
  date.setUTCMonth(date.getUTCMonth() + months);
  return isoDate(date);
}

function weekday(iso: string) {
  return (utcDate(iso).getUTCDay() + 6) % 7;
}

export function DatePicker({
  name,
  label = "Дата",
  today,
  minDate = "0001-01-01",
  maxDate = "9999-12-31",
  defaultValue = "",
  value: controlledValue,
  enabledDates,
  onValueChange,
  onDateSelect,
  overlay = false,
  compact = false,
  inline = false,
  testId,
}: {
  name?: string;
  label?: string;
  today: string;
  minDate?: string;
  maxDate?: string;
  defaultValue?: string;
  value?: string;
  enabledDates?: readonly string[];
  onValueChange?: (value: string) => void;
  onDateSelect?: (value: string) => void;
  overlay?: boolean | "end";
  compact?: boolean;
  inline?: boolean;
  testId?: string;
}) {
  const id = useId();
  const [uncontrolledValue, setValue] = useState(defaultValue);
  const value = controlledValue ?? uncontrolledValue;
  const [cursor, setCursor] = useState(value || today);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const activeDay = useRef<HTMLButtonElement>(null);
  const focusDay = useRef(false);

  const month = monthStart(cursor);
  const focusDate =
    enabledDates && !enabledDates.includes(cursor)
      ? enabledDates.find((date) => monthStart(date) === month)
      : cursor;

  useEffect(() => {
    if ((!open && !inline) || !focusDay.current) return;
    activeDay.current?.focus();
    focusDay.current = false;
  }, [open, inline, cursor, focusDate]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("click", dismiss);
    return () => document.removeEventListener("click", dismiss);
  }, [open]);

  const previousMonth = addMonths(month, -1);
  const nextMonth = addMonths(month, 1);
  const hasPrevious = month > monthStart(minDate);
  const hasNext = month < monthStart(maxDate);
  const daysBefore = weekday(month);
  const monthEnd = utcDate(month);
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
  const daysInMonth = monthEnd.getUTCDate();
  const weekCount = Math.ceil((daysBefore + daysInMonth) / 7);

  function setDay(iso: string, focus: boolean) {
    const next = iso < minDate ? minDate : iso > maxDate ? maxDate : iso;
    if (next === cursor) {
      if (focus) activeDay.current?.focus();
      return;
    }
    focusDay.current = focus;
    setCursor(next);
  }

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function navigate(event: KeyboardEvent<HTMLTableElement>) {
    const current = focusDate ?? cursor;
    let next;
    let step = 1;
    let min = minDate;
    let max = maxDate;
    switch (event.key) {
      case "ArrowLeft":
        next = addDays(current, -1);
        step = -1;
        break;
      case "ArrowRight":
        next = addDays(current, 1);
        break;
      case "ArrowUp":
        next = addDays(current, -7);
        step = -1;
        break;
      case "ArrowDown":
        next = addDays(current, 7);
        break;
      case "Home":
        next = addDays(current, -weekday(current));
        max = current;
        break;
      case "End":
        next = addDays(current, 6 - weekday(current));
        step = -1;
        min = current;
        break;
      case "PageUp":
        next = previousMonth;
        max = addDays(month, -1);
        break;
      case "PageDown":
        next = nextMonth;
        max = addDays(addMonths(nextMonth, 1), -1);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (enabledDates) {
      const dates = enabledDates.filter(
        (date) =>
          date >= min &&
          date <= max &&
          (step === 1 ? date >= next : date <= next),
      );
      const target = step === 1 ? dates[0] : dates.at(-1);
      if (target) setDay(target, true);
      return;
    }
    setDay(next, true);
  }

  return (
    <div
      className={styles.dateField}
      ref={root}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
    >
      <span className={styles.label} id={`${id}-label`}>
        {label}
      </span>
      {name && (
        <input
          type="hidden"
          name={name}
          value={value}
          data-testid={testId && `${testId}-value`}
        />
      )}
      <button
        type="button"
        ref={trigger}
        data-testid={testId}
        className={`${styles.trigger} ${styles.dateTrigger}`}
        aria-expanded={inline ? undefined : open}
        aria-controls={inline || open ? `${id}-calendar` : undefined}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => {
          if (inline) {
            setDay(value || focusDate || today, true);
          } else if (open) {
            close();
          } else {
            setCursor(value || today);
            focusDay.current = true;
            setOpen(true);
          }
        }}
      >
        <span id={`${id}-value`}>
          {(overlay || compact) && value ? (
            <>
              <span className={compact ? "sr-only" : styles.longDate}>
                {dateLabel.format(utcDate(value))}
              </span>
              <span
                className={compact ? "tabular-nums" : styles.shortDate}
                aria-hidden="true"
              >
                {shortDateLabel.format(utcDate(value))}
              </span>
            </>
          ) : value ? (
            dateLabel.format(utcDate(value))
          ) : (
            "Обрати дату"
          )}
        </span>
        <span className={styles.calendarIcon} aria-hidden="true" />
      </button>
      {(inline || open) && (
        <div
          className={
            overlay
              ? `${styles.calendar} ${styles.calendarOverlay}`
              : styles.calendar
          }
          data-align={overlay === "end" ? "end" : undefined}
          id={`${id}-calendar`}
        >
          <div className={styles.calendarHeader}>
            <button
              type="button"
              className={styles.monthArrow}
              aria-label="Попередній місяць"
              aria-disabled={!hasPrevious}
              onClick={(event) => {
                event.currentTarget.focus();
                if (hasPrevious) setDay(previousMonth, false);
              }}
            >
              ‹
            </button>
            <h2 id={`${id}-month`} aria-live="polite">
              {monthLabel.format(utcDate(month))}
            </h2>
            <button
              type="button"
              className={styles.monthArrow}
              aria-label="Наступний місяць"
              data-testid={testId && `${testId}-next-month`}
              aria-disabled={!hasNext}
              onClick={(event) => {
                event.currentTarget.focus();
                if (hasNext) setDay(nextMonth, false);
              }}
            >
              ›
            </button>
          </div>
          <table
            className={styles.days}
            aria-labelledby={`${id}-month`}
            onKeyDown={navigate}
          >
            <thead>
              <tr>
                {weekdays.map((day, index) => (
                  <th key={day} scope="col" abbr={day}>
                    {shortWeekdays[index]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: weekCount }, (_, week) => (
                <tr key={week}>
                  {weekdays.map((day, index) => {
                    const number = week * 7 + index - daysBefore + 1;
                    if (number < 1 || number > daysInMonth)
                      return <td key={day} />;
                    const iso = addDays(month, number - 1);
                    const dayOff =
                      iso >= minDate &&
                      iso <= maxDate &&
                      enabledDates !== undefined &&
                      !enabledDates.includes(iso);
                    const label = dateLabel.format(utcDate(iso));
                    return (
                      <td key={day}>
                        <button
                          className={styles.day}
                          type="button"
                          data-testid={testId && `${testId}-day-${iso}`}
                          aria-label={dayOff ? `${label}, вихідний` : label}
                          aria-pressed={iso === value}
                          aria-current={iso === today ? "date" : undefined}
                          disabled={iso < minDate || iso > maxDate || dayOff}
                          tabIndex={iso === focusDate ? 0 : -1}
                          ref={iso === focusDate ? activeDay : undefined}
                          onFocus={() => setCursor(iso)}
                          onClick={() => {
                            if (iso !== value) {
                              if (controlledValue === undefined) setValue(iso);
                              onValueChange?.(iso);
                            }
                            onDateSelect?.(iso);
                            if (!inline) close();
                          }}
                        >
                          {number}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
