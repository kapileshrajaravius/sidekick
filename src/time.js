// Time helpers. The AI speaks in local wall-clock time ("2026-12-01T15:00"),
// and we store everything as UTC milliseconds.

// offset (ms) of a timezone at a given instant: local = utc + offset
function tzOffsetMs(tz, utcMs) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

// "2026-12-01T15:00" in tz -> UTC ms. Strings with Z or an offset are used as-is.
export function localToUtcMs(str, tz) {
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(str)) return Date.parse(str);
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) throw new Error(`Bad date/time: ${str}`);
  const [, y, mo, d, h = "0", mi = "0", s = "0"] = m;
  const guess = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  // two passes handles DST edges
  let utc = guess - tzOffsetMs(tz, guess);
  utc = guess - tzOffsetMs(tz, utc);
  return utc;
}

export function formatLocal(utcMs, tz) {
  return new Date(utcMs).toLocaleString("en-US", {
    timeZone: tz, weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

// "2026-11-29" in tz
export function localDate(utcMs, tz) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(utcMs));
}

export function localHour(utcMs, tz) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" })
    .format(new Date(utcMs)));
}

// ISO-ish local string for the AI to read: "2026-11-29T12:05 (Sun)"
export function nowForAI(tz) {
  const now = Date.now();
  const date = localDate(now, tz);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(now));
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(new Date(now));
  return `${date}T${time} (${wd}, ${tz})`;
}
