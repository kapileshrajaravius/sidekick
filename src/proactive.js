// Stuff Sidekick does on its own: reminders, morning brief, page watches,
// and warning you about free trials / bills in your email.
import { config, log } from "./config.js";
import { calendar, gmail, header } from "./google.js";
import { localDate, localHour, formatLocal, localToUtcMs } from "./time.js";
import { pageText } from "./browser.js";
import { textMe } from "./sms.js";
import { chat } from "./agent.js";
import { addLog } from "./state.js";

function nextTime(r) {
  const day = 86400000;
  let t = r.at;
  do {
    t += r.repeat === "weekly" ? 7 * day : day;
    if (r.repeat === "weekdays") {
      const wd = new Date(t).toLocaleDateString("en-US", { timeZone: config.timezone, weekday: "short" });
      if (wd === "Sat" || wd === "Sun") continue;
    }
    break;
  } while (true);
  return t;
}

export async function runReminders(state) {
  const now = Date.now();
  for (const r of [...state.reminders]) {
    if (r.at > now) continue;
    await textMe(state, `Reminder: ${r.text}`);
    addLog(state, `Sent reminder ${r.id}`);
    if (r.repeat && r.repeat !== "none") {
      r.at = nextTime(r);
      while (r.at < now) r.at = nextTime(r);
    } else {
      state.reminders = state.reminders.filter((x) => x.id !== r.id);
    }
  }
}

export async function runMorningBrief(state) {
  if (config.morningBriefHour === null || Number.isNaN(config.morningBriefHour)) return;
  const tz = config.timezone;
  const today = localDate(Date.now(), tz);
  if (state.lastBriefDate === today) return;
  const hour = localHour(Date.now(), tz);
  if (hour < config.morningBriefHour || hour > config.morningBriefHour + 3) return; // don't send at 9pm if it missed
  state.lastBriefDate = today;

  const start = localToUtcMs(`${today}T00:00`, tz);
  const res = await calendar.events.list({
    calendarId: "primary", timeMin: new Date(start).toISOString(), timeMax: new Date(start + 86400000).toISOString(),
    singleEvents: true, orderBy: "startTime", maxResults: 15,
  });
  const events = (res.data.items || []).map((e) =>
    `${e.start.dateTime ? formatLocal(Date.parse(e.start.dateTime), tz) : "all day"}: ${e.summary || "(no title)"}`);
  const rems = state.reminders.filter((r) => localDate(r.at, tz) === today).map((r) => `${formatLocal(r.at, tz)}: ${r.text}`);

  const m = await chat([
    { role: "system", content: "Write a short, friendly good-morning text (under 350 characters, plain text, no markdown) summarizing the user's day. If nothing is planned, say so in one line." },
    { role: "user", content: `Calendar today:\n${events.join("\n") || "nothing"}\n\nReminders today:\n${rems.join("\n") || "none"}` },
  ], { tools: false, model: config.lightModel, maxTokens: 200 });
  await textMe(state, m.content || "Morning! Nothing on the calendar today.");
  addLog(state, "Sent morning brief");
}

export async function runWatches(state) {
  const now = Date.now();
  for (const w of state.watches) {
    if (now - w.lastCheck < w.everyMin * 60000) continue;
    w.lastCheck = now;
    let text;
    try {
      text = await pageText(w.url);
    } catch (e) {
      log(`watch ${w.id} failed to load`);
      continue;
    }
    const m = await chat([
      { role: "system", content: 'From the page text, extract ONLY the current value of the thing being watched, as a short phrase (e.g. "$799", "In stock", "Out for delivery"). If the page is a captcha/bot check, answer exactly BLOCKED. If you can\'t find it, answer exactly NOT_FOUND.' },
      { role: "user", content: `Watching: ${w.what}\n\nPage text:\n${text}` },
    ], { tools: false, model: config.lightModel, maxTokens: 40 });
    const value = (m.content || "").trim().slice(0, 100);
    if (!value || value === "NOT_FOUND") continue;
    if (value === "BLOCKED") {
      if (w.lastValue !== "BLOCKED") await textMe(state, `Heads up: ${w.url} started blocking me with a bot check, so I can't watch "${w.what}" right now.`);
      w.lastValue = "BLOCKED";
      continue;
    }
    if (w.lastValue === null) {
      w.lastValue = value; // first look, just record it
      continue;
    }
    if (value !== w.lastValue) {
      await textMe(state, `Update on "${w.what}": it changed from ${w.lastValue} to ${value}.\n${w.url}`);
      addLog(state, `Watch ${w.id} changed`);
      w.lastValue = value;
    }
  }
}

// Once a day-ish: look for free trials ending, renewals, bills, deadlines.
export async function runEmailScan(state) {
  if (!config.scanEmailForTrials) return;
  if (Date.now() - state.lastEmailScan < 6 * 3600 * 1000) return; // every 6 hours
  state.lastEmailScan = Date.now();

  const q = 'newer_than:2d -from:txt.voice.google.com -subject:"[sidekick-state]" ("free trial" OR "trial ends" OR "trial will end" OR "will be charged" OR renews OR renewal OR "payment due" OR "bill is ready" OR "due date" OR "past due" OR "subscription")';
  const list = await gmail.users.messages.list({ userId: "me", q, maxResults: 15 });
  const fresh = (list.data.messages || []).filter((m) => !state.seenEmailIds.includes(m.id));
  if (!fresh.length) return;

  const rows = [];
  for (const { id } of fresh) {
    state.seenEmailIds.push(id);
    const m = (await gmail.users.messages.get({ userId: "me", id, format: "metadata", metadataHeaders: ["From", "Subject"] })).data;
    rows.push(`From: ${header(m, "From")} | Subject: ${header(m, "Subject")} | ${m.snippet}`);
  }
  const m = await chat([
    { role: "system", content: "You check emails for things the user could lose money on: free trials about to convert to paid, subscription renewals, bills due, late fees. Ignore marketing and newsletters. If something matters, write ONE short plain-text heads-up message listing each item with its date/amount if shown. If nothing matters, answer exactly NONE." },
    { role: "user", content: rows.join("\n") },
  ], { tools: false, model: config.lightModel, maxTokens: 250 });
  const out = (m.content || "").trim();
  if (out && out !== "NONE") {
    await textMe(state, `Money heads-up: ${out}`);
    addLog(state, "Sent email money heads-up");
  }
}
