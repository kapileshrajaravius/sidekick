import "dotenv/config";

function need(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}. Add it to .env (or GitHub Secrets).`);
  return v;
}

export const config = {
  // only texts from this number are obeyed
  myPhone: need("MY_PHONE").replace(/\D/g, "").slice(-10),
  timezone: process.env.TIMEZONE || "America/Chicago",

  // Hack Club AI (OpenAI-compatible)
  aiKey: need("HACKCLUB_AI_KEY"),
  aiBaseUrl: process.env.HACKCLUB_AI_URL || "https://ai.hackclub.com/proxy/v1",
  // needs tool calling + image input. Live list: https://ai.hackclub.com/proxy/v1/models
  model: process.env.MODEL || "deepseek/deepseek-v4.1-flash-1017",
  // cheaper model for background jobs (watches, email scans)
  lightModel: process.env.LIGHT_MODEL || process.env.MODEL || "deepseek/deepseek-v4.1-flash-1017",

  // Hack Club Search (Brave proxy)
  searchKey: process.env.HACKCLUB_SEARCH_KEY || "",

  // proactive features
  morningBriefHour: process.env.MORNING_BRIEF_HOUR === "off" ? null : Number(process.env.MORNING_BRIEF_HOUR ?? 7),
  scanEmailForTrials: (process.env.SCAN_EMAIL ?? "on") !== "off",

  // limits so one task can't burn the $3/day Hack Club AI budget
  maxAgentSteps: Number(process.env.MAX_AGENT_STEPS || 12),
  maxReplyChars: 1200,

  // on GitHub Actions the logs are public, so never print message contents there
  isCI: !!process.env.GITHUB_ACTIONS,
};

export function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

// use for anything private (texts, emails). Hidden on GitHub Actions.
export function logPrivate(label, text) {
  if (config.isCI) console.log(new Date().toISOString(), label, `[hidden, ${String(text).length} chars]`);
  else console.log(new Date().toISOString(), label, text);
}
