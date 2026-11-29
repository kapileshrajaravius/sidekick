// The Google Voice <-> Gmail bridge.
// Texts to your GV number get forwarded to Gmail. Replying to that email
// sends a text back. So "SMS" here is really email under the hood.
import { gmail, header, plainBody, walkParts, getAttachment, sendEmail } from "./google.js";
import { config, log, logPrivate } from "./config.js";

const FOOTER = /\n\s*(To respond to this text message|YOUR ACCOUNT|HELP CENTER|HELP FORUM|Google LLC|This email was sent to)/i;

export function cleanVoiceBody(body) {
  let text = body.replace(/\r/g, "");
  const cut = text.search(FOOTER);
  if (cut !== -1) text = text.slice(0, cut);
  // drop quoted reply chains, just in case
  text = text.split(/\nOn .+wrote:\n/)[0];
  return text.replace(/<https?:\/\/voice\.google\.com[^>]*>/g, "").trim();
}

// GV forwarding addresses look like: 1YOURGV.1SENDER.random@txt.voice.google.com
export function senderFromAddress(addr) {
  const email = (addr.match(/<([^>]+)>/)?.[1] || addr).trim();
  const local = email.split("@")[0] || "";
  const parts = local.split(".");
  if (parts.length < 3) return "";
  return parts[1].replace(/\D/g, "").slice(-10);
}

// Find new texts. Returns [{ id, text, images, pdfs, replyInfo }]
export async function fetchNewTexts() {
  const list = await gmail.users.messages.list({
    userId: "me",
    q: "from:txt.voice.google.com is:unread",
    maxResults: 10,
  });
  const out = [];
  for (const { id } of (list.data.messages || []).reverse()) {
    const msg = (await gmail.users.messages.get({ userId: "me", id, format: "full" })).data;
    // mark read first so a crash never makes it answer twice
    await gmail.users.messages.modify({ userId: "me", id, requestBody: { removeLabelIds: ["UNREAD"] } });

    const from = header(msg, "From");
    const replyTo = header(msg, "Reply-To") || from;
    const sender = senderFromAddress(replyTo) || senderFromAddress(from);
    if (!sender || sender !== config.myPhone) {
      log("Ignored a text from a number that isn't yours.");
      continue;
    }

    const images = [];
    const pdfs = [];
    const parts = [];
    walkParts(msg.payload, (p) => parts.push(p));
    for (const p of parts) {
      if (!p.body?.attachmentId) continue;
      if (p.mimeType?.startsWith("image/") && images.length < 3) {
        const buf = await getAttachment(id, p.body.attachmentId);
        images.push(`data:${p.mimeType};base64,${buf.toString("base64")}`);
      } else if (p.mimeType === "application/pdf" && pdfs.length < 1) {
        const buf = await getAttachment(id, p.body.attachmentId);
        pdfs.push({ filename: p.filename || "file.pdf", data: `data:application/pdf;base64,${buf.toString("base64")}` });
      }
    }

    const text = cleanVoiceBody(plainBody(msg.payload));
    if (!text && !images.length && !pdfs.length) continue;
    logPrivate("text in:", text);
    out.push({
      id,
      text,
      images,
      pdfs,
      replyInfo: {
        replyTo: (replyTo.match(/<([^>]+)>/)?.[1] || replyTo).trim(),
        threadId: msg.threadId,
        lastMessageId: header(msg, "Message-ID"),
        subject: header(msg, "Subject") || "Text",
      },
    });
  }
  return out;
}

// Text you. Uses the GV thread from your most recent text.
export async function textMe(state, body) {
  if (!state.sms) {
    log("Can't text you yet: send Sidekick one text first so it learns the thread.");
    return false;
  }
  let msg = String(body).trim();
  if (msg.length > config.maxReplyChars) msg = msg.slice(0, config.maxReplyChars - 3) + "...";
  const s = state.sms;
  await sendEmail({
    to: s.replyTo,
    subject: s.subject.startsWith("Re:") ? s.subject : `Re: ${s.subject}`,
    body: msg,
    inReplyTo: s.lastMessageId,
    threadId: s.threadId,
  });
  logPrivate("text out:", msg);
  return true;
}
