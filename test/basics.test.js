import { test } from "node:test";
import assert from "node:assert/strict";
import { localToUtcMs, localDate, localHour } from "../src/time.js";

test("local time to UTC in Chicago (standard time)", () => {
  // 3pm CST = 21:00 UTC
  assert.equal(new Date(localToUtcMs("2026-12-01T15:00", "America/Chicago")).toISOString(), "2026-12-01T21:00:00.000Z");
});

test("local time to UTC in Chicago (daylight time)", () => {
  // 3pm CDT = 20:00 UTC
  assert.equal(new Date(localToUtcMs("2026-07-01T15:00", "America/Chicago")).toISOString(), "2026-07-01T20:00:00.000Z");
});

test("explicit offsets are respected", () => {
  assert.equal(new Date(localToUtcMs("2026-12-01T15:00:00Z", "America/Chicago")).toISOString(), "2026-12-01T15:00:00.000Z");
});

test("local date and hour", () => {
  const t = Date.parse("2026-12-02T03:30:00Z"); // 9:30pm Dec 1 in Chicago
  assert.equal(localDate(t, "America/Chicago"), "2026-12-01");
  assert.equal(localHour(t, "America/Chicago"), 21);
});
