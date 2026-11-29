// Sidekick's brain: reads your text, uses tools in a loop, texts back.
import OpenAI from "openai";
import { config, log } from "./config.js";
import { toolDefs, runTool, runApproved } from "./tools.js";
import { nowForAI } from "./time.js";
import { addLog } from "./state.js";

export const ai = new OpenAI({ apiKey: config.aiKey, baseURL: config.aiBaseUrl });

const YES = /^(y|yes|yep|yeah|yup|ok|okay|do it|send it|go|go ahead|confirm|sure)[.! ]*$/i;
const NO = /^(n|no|nope|nah|cancel|stop|don'?t)[.! ]*$/i;

function systemPrompt(state) {
  return `You are Sidekick, a personal assistant that lives in text messages. You don't just give advice, you get things done using your tools.

Now: ${nowForAI(config.timezone)}

How to text:
- Plain text only, no markdown, no bullet symbols, no links unless useful. Short like a real text (usually under 400 characters).
- Be direct and friendly.

How to work:
- Figure out what the user actually wants, then do it with tools. Search, open pages, click, read. Several steps is normal.
- For package tracking, prices, hours, availability: actually open the site and read it. Never guess facts.
- If a page says BLOCKED (captcha or bot check), stop and tell the user straight, and suggest what they can do (e.g. open the link themselves).
- If you need a detail you don't have (an email address, which store, what time), ask one short question instead of guessing.
- Sending emails, submitting forms, booking, adding or deleting calendar events all need the user's approval. Just call the tool; the system will text them a preview and wait for YES.
- You cannot make phone calls or pay for anything yet. Say so if asked, and offer the closest thing you can do (find the number, draft an email, fill the form up to payment).
- Reminders and page watches arrive within about 5 minutes of the time.
- Use remember when the user tells you a lasting fact or preference.
- Be careful with private info. Never put the user's personal details into a website or email unless the task needs it.

Things the user asked you to remember:
${state.memory.length ? state.memory.map((f) => `- ${f}`).join("\n") : "(nothing yet)"}
${state.pending ? `\nWaiting for approval right now: ${state.pending.preview.slice(0, 300)}\nIf the user wants changes, call the tool again with the fixed version.` : ""}`;
}

function userContent(msg) {
  if (!msg.images?.length && !msg.pdfs?.length) return msg.text || "(empty)";
  const parts = [{ type: "text", text: msg.text || "(sent an attachment)" }];
  for (const url of msg.images || []) parts.push({ type: "image_url", image_url: { url } });
  for (const f of msg.pdfs || []) parts.push({ type: "file", file: { filename: f.filename, file_data: f.data } });
  return parts;
}

function friendlyError(e) {
  const s = e?.status;
  if (s === 402) return "I hit today's free AI limit. It resets at midnight UTC (6pm Central). Try again after that.";
  if (s === 429) return "Too many requests right now, try again in a few minutes.";
  if (s === 401 || s === 403) return "My Hack Club AI key isn't working. Check HACKCLUB_AI_KEY.";
  return "Something broke on my end. Try again in a bit.";
}

export async function chat(messages, { tools = true, model = config.model, maxTokens = 900 } = {}) {
  const res = await ai.chat.completions.create({
    model,
    messages,
    ...(tools ? { tools: toolDefs, tool_choice: "auto" } : {}),
    max_tokens: maxTokens,
  });
  return res.choices[0].message;
}

// Returns the text to send back.
export async function handleText(state, msg) {
  const text = (msg.text || "").trim();

  // ---- approval step ----
  if (state.pending && Date.now() - state.pending.createdAt > 24 * 3600 * 1000) state.pending = null;
  if (state.pending && YES.test(text) && !msg.images?.length) {
    const p = state.pending;
    state.pending = null;
    try {
      let result = await runApproved(p);
      if (p.kind === "browser_submit") {
        const m = await chat([
          { role: "system", content: "Summarize in one short text message what this page says happened after the form was submitted. Plain text." },
          { role: "user", content: result },
        ], { tools: false, maxTokens: 200 });
        result = `Done. ${m.content || ""}`.trim();
      }
      addLog(state, `Approved and did: ${p.preview.slice(0, 120)}`);
      state.history.push({ role: "user", content: text }, { role: "assistant", content: result });
      return result;
    } catch (e) {
      log("approved action failed:", e.message);
      return `That didn't work: ${e.message.slice(0, 200)}`;
    }
  }
  if (state.pending && NO.test(text)) {
    state.pending = null;
    state.history.push({ role: "user", content: text }, { role: "assistant", content: "Cancelled." });
    return "Cancelled.";
  }

  // ---- normal conversation ----
  const messages = [
    { role: "system", content: systemPrompt(state) },
    ...state.history.slice(-14),
    { role: "user", content: userContent(msg) },
  ];

  let reply = null;
  try {
    for (let step = 0; step < config.maxAgentSteps; step++) {
      const m = await chat(messages);
      if (!m.tool_calls?.length) {
        reply = m.content?.trim() || "Done.";
        break;
      }
      messages.push({ role: "assistant", content: m.content || "", tool_calls: m.tool_calls });
      let approval = null;
      for (const call of m.tool_calls) {
        let args = {};
        try { args = JSON.parse(call.function.arguments || "{}"); } catch { /* bad json from model */ }
        let out;
        try {
          out = await runTool(call.function.name, args, state);
        } catch (e) {
          out = `Tool error: ${e.message.slice(0, 300)}`;
        }
        log(`tool ${call.function.name}`);
        if (out && typeof out === "object" && out.approval) {
          approval = out.approval;
          out = "Preview sent to the user. Waiting for their YES.";
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: String(out) });
      }
      if (approval) {
        state.pending = { ...approval, createdAt: Date.now() };
        reply = `${approval.preview}\n\nReply YES to do it, NO to cancel, or tell me what to change.`;
        break;
      }
    }
    if (!reply) reply = "That took too many steps, so I stopped. Can you give me a more specific ask?";
  } catch (e) {
    log("AI error:", e.status || "", e.message);
    reply = friendlyError(e);
  }

  state.history.push({ role: "user", content: text || "(attachment)" }, { role: "assistant", content: reply });
  return reply;
}
