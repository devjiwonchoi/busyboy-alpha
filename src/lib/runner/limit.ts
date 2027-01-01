export type CliLimitSignal = {
  limitHit: boolean;
  limitResetAt: string | null;
};

const LIMIT_PATTERN =
  /\b(rate limit|usage limit|quota exceeded|limit reached|too many requests|subscription limit)\b/i;

export function parseCliLimitSignal(text: string, now = new Date()): CliLimitSignal {
  if (!LIMIT_PATTERN.test(text)) {
    return { limitHit: false, limitResetAt: null };
  }
  const iso = text.match(
    /\b(20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\b/,
  )?.[1];
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > now.getTime()) {
      return { limitHit: true, limitResetAt: parsed.toISOString() };
    }
  }
  const retry = text.match(/retry[- ]after[:\s]+(\d+)\s*(s|sec|seconds|m|min|minutes)?/i);
  if (retry) {
    const amount = Number(retry[1]);
    const unit = (retry[2] ?? "s").toLowerCase();
    const ms = unit.startsWith("m") ? amount * 60_000 : amount * 1000;
    return {
      limitHit: true,
      limitResetAt: new Date(now.getTime() + ms).toISOString(),
    };
  }
  return { limitHit: true, limitResetAt: null };
}
