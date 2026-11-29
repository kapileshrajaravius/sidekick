// Every tool Sidekick's AI can use.
// Tools that change the outside world (send, submit, book) don't run right away:
// they return { approval } and Sidekick texts you a preview first.
import { config } from "./config.js";
import { gmail, calendar, header, plainBody, sendEmail } from "./google.js";
import * as web from "./browser.js";
import { localToUtcMs, formatLocal } from "./time.js";
import { newId } from "./state.js";

const fn = (name, description, properties = {}, required = []) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});
const str = (description) => ({ type: "string", description });
const num = (description) => ({ type: "number", description });
const bool = (description) => ({ type: "boolean", description });

export const toolDefs = [
  // ---- search + browser ----
  fn("web_search", "Search the web. Good first step for facts, businesses, phone numbers, hours, news.", {
    query: str("search query"),
  }, ["query"]),
  fn("open_page", "Open a URL in your browser. Returns page text and numbered elements you can click or type into.", {
    url: str("full URL"),
  }, ["url"]),
  fn("read_page", "Re-read the current page (fresh element numbers)."),
  fn("click", "Click element [id] on the current page. If this click SUBMITS, SENDS, BOOKS, BUYS, SIGNS UP or CONFIRMS anything, set is_final_submit=true and describe it in summary; the user must approve first.", {
    id: str("element number"),
    is_final_submit: bool("true if this click submits/sends/books/buys anything"),
    summary: str("for final submits: what will happen, in plain words"),
  }, ["id"]),
  fn("type_text", "Type into textbox [id] (replaces what's there).", {
    id: str("element number"),
    text: str("what to type"),
    press_enter: bool("press Enter after (use for search boxes only, never to submit forms)"),
  }, ["id", "text"]),
  fn("choose_option", "Pick an option in dropdown [id].", { id: str("element number"), option: str("option text") }, ["id", "option"]),
  fn("scroll", "Scroll the page.", { direction: { type: "string", enum: ["down", "up"] } }),

  // ---- email ----
  fn("search_email", "Search the user's Gmail (Gmail search syntax works, e.g. 'from:ups newer_than:7d').", {
    query: str("Gmail search"),
    max: num("max results, default 8"),
  }, ["query"]),
  fn("read_email", "Read one email by id.", { id: str("email id from search_email") }, ["id"]),
  fn("send_email", "Send a NEW email from the user's Gmail. Needs approval.", {
    to: str("recipient email"), subject: str("subject"), body: str("plain text body"), cc: str("optional cc"),
  }, ["to", "subject", "body"]),
  fn("reply_email", "Reply in an existing email thread. Needs approval.", {
    id: str("email id to reply to"), body: str("plain text reply"),
  }, ["id", "body"]),

  // ---- calendar ----
  fn("list_events", "List calendar events.", {
    start_date: str("YYYY-MM-DD, local. Default today"),
    days: num("how many days, default 1"),
  }),
  fn("create_event", "Add a calendar event. Times are local, like 2026-12-01T15:00. Needs approval.", {
    title: str("title"), start: str("local start"), end: str("local end"),
    location: str("optional"), description: str("optional"),
  }, ["title", "start", "end"]),
  fn("delete_event", "Delete a calendar event by id. Needs approval.", {
    event_id: str("id from list_events"), title: str("event title, for the preview"),
  }, ["event_id"]),

  // ---- reminders ----
  fn("set_reminder", "Text the user a reminder later. Time is local, like 2026-11-30T07:00.", {
    text: str("what to remind them"), at: str("local time"),
    repeat: { type: "string", enum: ["none", "daily", "weekdays", "weekly"], description: "default none" },
  }, ["text", "at"]),
  fn("list_reminders", "List upcoming reminders."),
  fn("cancel_reminder", "Cancel a reminder.", { id: str("reminder id") }, ["id"]),

  // ---- memory ----
  fn("remember", "Save a lasting fact or preference the user told you (e.g. 'dentist is Dr. Lee', 'never email my teacher without asking').", {
    fact: str("the fact, short"),
  }, ["fact"]),
  fn("forget", "Remove a saved fact.", { fact: str("text of the fact (or part of it)") }, ["fact"]),

  // ---- page watching ----
  fn("watch_page", "Watch a web page and text the user when something specific changes (price drops, restocks, new posts, package status).", {
    url: str("URL"), what: str("exactly what to watch, e.g. 'price of the 256GB model' or 'in stock or not'"),
    every_minutes: num("how often to check, min 30, default 60"),
  }, ["url", "what"]),
  fn("list_watches", "List pages being watched."),
  fn("stop_watch", "Stop watching a page.", { id: str("watch id") }, ["id"]),
];

const cut = (s, n = 4000) => (s.length > n ? s.slice(0, n) + "\n...(cut)" : s);

// ---------- executors ----------
export async function runTool(name, args, state) {
  switch (name) {
    case "web_search": {
      if (!config.searchKey) return "Web search isn't set up (missing HACKCLUB_SEARCH_KEY). Try open_page on a known site instead.";
      const url = `https://search.hackclub.com/res/v1/web/search?q=${encodeURIComponent(args.query)}&count=6`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${config.searchKey}` } });
      if (!res.ok) return `Search failed (${res.status}).`;
      const data = await res.json();
      const results = (data.web?.results || []).map((r, i) => `${i + 1}. ${r.title}\n${r.url}\n${(r.description || "").replace(/<[^>]+>/g, "")}`);
      return results.join("\n\n") || "No results.";
    }

    case "open_page": return cut(await web.openPage(args.url), 7000);
    case "read_page": return cut(await web.readPage(), 7000);
    case "type_text": return cut(await web.typeInto(args.id, args.text, args.press_enter), 7000);
    case "choose_option": return cut(await web.choose(args.id, args.option), 7000);
    case "scroll": return cut(await web.scroll(args.direction), 7000);
    case "click": {
      if (args.is_final_submit) {
        return {
          approval: {
            kind: "browser_submit",
            preview: args.summary || "Submit the form on this page.",
            data: { steps: [...web.actionLog], selector: web.selectorFor(args.id) },
          },
        };
      }
      return cut(await web.click(args.id), 7000);
    }

    case "search_email": {
      const q = `${args.query} -from:txt.voice.google.com -subject:"[sidekick-state]"`;
      const list = await gmail.users.messages.list({ userId: "me", q, maxResults: Math.min(args.max || 8, 15) });
      const rows = [];
      for (const { id } of list.data.messages || []) {
        const m = (await gmail.users.messages.get({ userId: "me", id, format: "metadata", metadataHeaders: ["From", "Subject", "Date"] })).data;
        rows.push(`id:${id} | ${header(m, "Date")} | from ${header(m, "From")} | ${header(m, "Subject")}\n  ${m.snippet}`);
      }
      return rows.join("\n") || "No emails found.";
    }
    case "read_email": {
      const m = (await gmail.users.messages.get({ userId: "me", id: args.id, format: "full" })).data;
      return cut(`From: ${header(m, "From")}\nTo: ${header(m, "To")}\nDate: ${header(m, "Date")}\nSubject: ${header(m, "Subject")}\n\n${plainBody(m.payload)}`, 5000);
    }
    case "send_email":
      return {
        approval: {
          kind: "send_email",
          preview: `Email to ${args.to}${args.cc ? ` (cc ${args.cc})` : ""}\nSubject: ${args.subject}\n\n${args.body}`,
          data: args,
        },
      };
    case "reply_email": {
      const m = (await gmail.users.messages.get({ userId: "me", id: args.id, format: "metadata", metadataHeaders: ["From", "Reply-To", "Subject", "Message-ID"] })).data;
      const to = header(m, "Reply-To") || header(m, "From");
      const subject = header(m, "Subject");
      return {
        approval: {
          kind: "send_email",
          preview: `Reply to ${to}\nRe: ${subject}\n\n${args.body}`,
          data: {
            to, subject: subject.startsWith("Re:") ? subject : `Re: ${subject}`, body: args.body,
            inReplyTo: header(m, "Message-ID"), threadId: m.threadId,
          },
        },
      };
    }

    case "list_events": {
      const tz = config.timezone;
      const start = localToUtcMs(`${args.start_date || new Date().toLocaleDateString("en-CA", { timeZone: tz })}T00:00`, tz);
      const end = start + (args.days || 1) * 86400000;
      const res = await calendar.events.list({
        calendarId: "primary", timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(),
        singleEvents: true, orderBy: "startTime", maxResults: 25,
      });
      const items = (res.data.items || []).map((e) => {
        const s = e.start.dateTime ? formatLocal(Date.parse(e.start.dateTime), tz) : `${e.start.date} (all day)`;
        return `id:${e.id} | ${s} | ${e.summary || "(no title)"}${e.location ? ` @ ${e.location}` : ""}`;
      });
      return items.join("\n") || "Nothing on the calendar.";
    }
    case "create_event": {
      const tz = config.timezone;
      const s = localToUtcMs(args.start, tz);
      const e = localToUtcMs(args.end, tz);
      return {
        approval: {
          kind: "create_event",
          preview: `Add to calendar: "${args.title}"\n${formatLocal(s, tz)} to ${formatLocal(e, tz)}${args.location ? `\n@ ${args.location}` : ""}`,
          data: { ...args, startMs: s, endMs: e },
        },
      };
    }
    case "delete_event":
      return { approval: { kind: "delete_event", preview: `Delete event "${args.title || args.event_id}" from your calendar`, data: args } };

    case "set_reminder": {
      const at = localToUtcMs(args.at, config.timezone);
      if (at < Date.now() - 60000) return "That time already passed. Ask the user for a future time.";
      const r = { id: newId(), text: args.text, at, repeat: args.repeat || "none" };
      state.reminders.push(r);
      return `Reminder set (id ${r.id}) for ${formatLocal(at, config.timezone)}${r.repeat !== "none" ? `, repeating ${r.repeat}` : ""}. Note: texts arrive within about 5 minutes of the time.`;
    }
    case "list_reminders":
      return state.reminders.map((r) => `id:${r.id} | ${formatLocal(r.at, config.timezone)} | ${r.text}${r.repeat !== "none" ? ` (${r.repeat})` : ""}`).join("\n") || "No reminders.";
    case "cancel_reminder": {
      const before = state.reminders.length;
      state.reminders = state.reminders.filter((r) => r.id !== args.id);
      return before === state.reminders.length ? "No reminder with that id." : "Cancelled.";
    }

    case "remember":
      if (!state.memory.includes(args.fact)) state.memory.push(args.fact);
      state.memory = state.memory.slice(-60);
      return "Saved.";
    case "forget": {
      const before = state.memory.length;
      state.memory = state.memory.filter((f) => !f.toLowerCase().includes(args.fact.toLowerCase()));
      return before === state.memory.length ? "Couldn't find that fact." : "Forgotten.";
    }

    case "watch_page": {
      const w = { id: newId(), url: args.url, what: args.what, everyMin: Math.max(30, args.every_minutes || 60), lastValue: null, lastCheck: 0 };
      state.watches.push(w);
      return `Watching (id ${w.id}). I'll check every ${w.everyMin} min and text when "${w.what}" changes.`;
    }
    case "list_watches":
      return state.watches.map((w) => `id:${w.id} | ${w.what} | ${w.url} | last: ${w.lastValue ?? "not checked yet"}`).join("\n") || "Not watching anything.";
    case "stop_watch": {
      const before = state.watches.length;
      state.watches = state.watches.filter((w) => w.id !== args.id);
      return before === state.watches.length ? "No watch with that id." : "Stopped.";
    }

    default:
      return `Unknown tool ${name}`;
  }
}

// ---------- run an action after the user says YES ----------
export async function runApproved(pending) {
  const { kind, data } = pending;
  if (kind === "send_email") {
    await sendEmail(data);
    return `Sent to ${data.to}.`;
  }
  if (kind === "create_event") {
    await calendar.events.insert({
      calendarId: "primary",
      requestBody: {
        summary: data.title, location: data.location, description: data.description,
        start: { dateTime: new Date(data.startMs).toISOString(), timeZone: config.timezone },
        end: { dateTime: new Date(data.endMs).toISOString(), timeZone: config.timezone },
      },
    });
    return `Added "${data.title}" to your calendar.`;
  }
  if (kind === "delete_event") {
    await calendar.events.delete({ calendarId: "primary", eventId: data.event_id });
    return "Deleted.";
  }
  if (kind === "browser_submit") {
    const page = await web.replayAndSubmit(data.steps, data.selector);
    return `Submitted. Page now says:\n${page.slice(0, 2500)}`;
  }
  throw new Error(`Unknown approval kind ${kind}`);
}
