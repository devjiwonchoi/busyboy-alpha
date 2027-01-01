export const DEFAULT_TIME_ZONE = "Asia/Seoul";

export function resolveTimeZone(value?: string | null): string {
  const candidate = value?.trim() || DEFAULT_TIME_ZONE;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

export function formatClockContext(timeZone: string, now = new Date()): string {
  const zone = resolveTimeZone(timeZone);
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  }).format(now);
  return [
    `Current date and time: ${local} (${zone}).`,
    `UTC: ${now.toISOString()}.`,
    "Use this clock for today, latest, and news.",
    "web_search accepts optional after and before dates (YYYY-MM-DD) and count when recency or result size matters.",
  ].join(" ");
}

export function calendarDateInZone(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: resolveTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
