// Locale and timezone are both pinned so server- and client-rendered
// output match during SSR (avoids React hydration mismatches when the
// user's browser locale or timezone differs from the server's — most
// commonly when a timestamp falls near midnight UTC).
const LOCALE = "en-US";
const TIME_ZONE = "UTC";

const monthDay = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  timeZone: TIME_ZONE,
});

const monthDayYear = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: TIME_ZONE,
});

const dateTime = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: TIME_ZONE,
});

const time = new Intl.DateTimeFormat(LOCALE, {
  hour: "numeric",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

type DateInput = Date | number | string;

function toDate(input: DateInput): Date {
  return input instanceof Date ? input : new Date(input);
}

/** "Apr 28" */
export function formatDateShort(input: DateInput): string {
  return monthDay.format(toDate(input));
}

/** "Apr 28, 2026" */
export function formatDate(input: DateInput): string {
  return monthDayYear.format(toDate(input));
}

/** "Apr 28, 2026, 3:45 PM" */
export function formatDateTime(input: DateInput): string {
  return dateTime.format(toDate(input));
}

/** "3:45 PM" */
export function formatTime(input: DateInput): string {
  return time.format(toDate(input));
}
