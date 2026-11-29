// Sidekick's memory lives in ONE Gmail draft (subject "[sidekick-state]").
// Why: GitHub Actions starts fresh every run, and a public repo can't hold
// private stuff. A draft in your own Gmail is private, free, and survives.
import { gmail, buildRaw, walkParts } from "./google.js";

const SUBJECT = "[sidekick-state] do not delete - Sidekick's memory";

const EMPTY = {
  version: 1,
  sms: null, // { replyTo, threadId, lastMessageId, subject } - how to text you
  history: [], // recent chat [{role, content}]
  memory: [], // facts you told it to remember
  pending: null, // action waiting for YES
  reminders: [], // { id, text, at, repeat }
  watches: [], // { id, url, what, everyMin, lastValue, lastCheck }
  seenEmailIds: [], // for the trial/bill scanner
  lastBriefDate: null,
  lastEmailScan: 0,
  log: [], // what Sidekick did
};

let draftId = null;

export async function loadState() {
  const list = await gmail.users.drafts.list({ userId: "me", q: 'subject:"[sidekick-state]"', maxResults: 5 });
  const d = list.data.drafts?.[0];
  if (!d) return structuredClone(EMPTY);
  draftId = d.id;
  const full = await gmail.users.drafts.get({ userId: "me", id: d.id, format: "full" });
  let body = "";
  walkParts(full.data.message.payload, (p) => {
    if (!body && p.mimeType === "text/plain" && p.body?.data) body = Buffer.from(p.body.data, "base64url").toString("utf8");
  });
  try {
    return { ...structuredClone(EMPTY), ...JSON.parse(body) };
  } catch {
    console.error("State draft was unreadable, starting fresh.");
    return structuredClone(EMPTY);
  }
}

export async function saveState(state) {
  // keep it small
  state.history = state.history.slice(-20);
  state.seenEmailIds = state.seenEmailIds.slice(-300);
  state.log = state.log.slice(-50);
  const raw = buildRaw({ to: "me@localhost", subject: SUBJECT, body: JSON.stringify(state) });
  if (draftId) {
    await gmail.users.drafts.update({ userId: "me", id: draftId, requestBody: { message: { raw } } });
  } else {
    const res = await gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw } } });
    draftId = res.data.id;
  }
}

export function addLog(state, text) {
  state.log.push({ at: Date.now(), text });
}

export function newId() {
  return Math.random().toString(36).slice(2, 8);
}
