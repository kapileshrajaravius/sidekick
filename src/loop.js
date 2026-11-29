// Run Sidekick on your PC with fast replies (checks every 20 seconds).
// Don't run this while the GitHub Actions version is also on, or they'll fight over the memory draft.
import { runOnce } from "./run.js";
import { log } from "./config.js";

const EVERY_MS = 20_000;
let busy = false;

async function tick() {
  if (busy) return;
  busy = true;
  try {
    await runOnce();
  } catch (e) {
    log("pass failed:", e.message);
  } finally {
    busy = false;
  }
}

log("Sidekick is running on this computer. Ctrl+C to stop.");
tick();
setInterval(tick, EVERY_MS);
