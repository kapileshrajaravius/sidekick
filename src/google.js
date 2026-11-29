import fs from "fs";
import { google } from "googleapis";

// token.json comes from `npm run auth`. On GitHub Actions it's written from the GOOGLE_TOKEN secret.
function loadAuth() {
  const raw = process.env.GOOGLE_TOKEN || (fs.existsSync("token.json") ? fs.readFileSync("token.json", "utf8") : null);
  if (!raw) throw new Error("No Google login. Run `npm run auth` first (or set the GOOGLE_TOKEN secret).");
  return google.auth.fromJSON(JSON.parse(raw));
}

const auth = loadAuth();
export const gmail = google.gmail({ version: "v1", auth });
export const calendar = google.calendar({ version: "v3", auth });

export function header(msg, name) {
  return msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";
}

// walk MIME parts
export function walkParts(payload, fn) {
  if (!payload) return;
  fn(payload);
  for (const p of payload.parts || []) walkParts(p, fn);
}

export function plainBody(payload) {
  let text = "";
  let html = "";
  walkParts(payload, (p) => {
    if (p.body?.data && !p.filename) {
      const s = Buffer.from(p.body.data, "base64url").toString("utf8");
      if (p.mimeType === "text/plain" && !text) text = s;
      if (p.mimeType === "text/html" && !html) html = s;
    }
  });
  if (text) return text;
  return html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

// Encode header values that contain non-ASCII (emoji, accents)
function encodeHeader(v) {
  return /^[\x00-\x7F]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v).toString("base64")}?=`;
}

export function buildRaw({ to, subject, body, inReplyTo, cc }) {
  const lines = [
    `To: ${to}`,
    cc ? `Cc: ${cc}` : null,
    `Subject: ${encodeHeader(subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    inReplyTo ? `In-Reply-To: ${inReplyTo}` : null,
    inReplyTo ? `References: ${inReplyTo}` : null,
  ].filter(Boolean);
  const mime = lines.join("\r\n") + "\r\n\r\n" + Buffer.from(body, "utf8").toString("base64");
  return Buffer.from(mime).toString("base64url");
}

export async function sendEmail({ to, subject, body, inReplyTo, threadId, cc }) {
  const raw = buildRaw({ to, subject, body, inReplyTo, cc });
  const res = await gmail.users.messages.send({ userId: "me", requestBody: { raw, threadId } });
  return res.data;
}

export async function getAttachment(messageId, attachmentId) {
  const res = await gmail.users.messages.attachments.get({ userId: "me", messageId, id: attachmentId });
  return Buffer.from(res.data.data, "base64url");
}
