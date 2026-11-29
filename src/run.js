// One full pass: answer new texts, then do proactive jobs, then save.
// GitHub Actions runs this every 5 minutes. `npm run loop` runs it every 20s on your PC.
import { pathToFileURL } from "url";
import { config, log } from "./config.js";
import { loadState, saveState } from "./state.js";
import { fetchNewTexts, textMe } from "./sms.js";
import { handleText } from "./agent.js";
import { runReminders, runMorningBrief, runWatches, runEmailScan } from "./proactive.js";
import { closeBrowser } from "./browser.js";

export async function runOnce() {
  const state = await loadState();
  try {
    const texts = await fetchNewTexts();
    for (const t of texts) {
      state.sms = t.replyInfo; // newest thread = where to text you
      const reply = await handleText(state, t);
      await textMe(state, reply);
      await saveState(state); // save after each text in case the next one crashes
    }

    // proactive jobs, each isolated so one failure doesn't stop the rest
    for (const [name, job] of [
      ["reminders", runReminders],
      ["morning brief", runMorningBrief],
      ["watches", runWatches],
      ["email scan", runEmailScan],
    ]) {
      try {
        await job(state);
      } catch (e) {
        log(`${name} failed:`, e.message);
      }
    }
  } finally {
    await saveState(state);
    await closeBrowser();
  }
  log(`pass done (${config.isCI ? "GitHub Actions" : "local"})`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  runOnce().catch((e) => {
    console.error("run failed:", e.message);
    process.exit(1);
  });
}
