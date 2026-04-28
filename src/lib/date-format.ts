// Locale is pinned to en-US so server- and client-rendered output match
// during SSR (avoids React hydration mismatches when the user's browser
// locale differs from the server's).
const LOCALE = "en-US";

const monthDay = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
});

const monthDayYear = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const dateTime = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: "medium",
  timeStyle: "short",
});

const time = new Intl.DateTimeFormat(LOCALE, {
  hour: "numeric",
  minute: "2-digit",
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
