// Sidekick's own browser: a real Chromium with no screen (Playwright).
// The AI sees each page as text + a numbered list of things it can click/type in.
import { chromium } from "playwright";

let browser = null;
let page = null;
// every action, so a "submit" can be replayed after you text YES
export const actionLog = [];

const BLOCK_SIGNS = [
  /captcha/i, /verify (that )?you are (a )?human/i, /are you a robot/i,
  /unusual traffic/i, /access denied/i, /just a moment\.\.\./i, /press (and|&) hold/i,
  /checking your browser/i, /bot detection/i,
];

async function getPage() {
  if (page) return page;
  // CHROME_PATH lets you use an installed Chrome instead of Playwright's download
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
  const ctx = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
  });
  page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  return page;
}

export async function closeBrowser() {
  if (browser) await browser.close().catch(() => {});
  browser = null;
  page = null;
}

// Runs inside the page. Tags interactive elements with data-sk-id and
// returns a text view of the page.
function snapshotInPage(maxText) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const cssPath = (el) => {
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return `#${el.id}`;
    const parts = [];
    while (el && el.nodeType === 1 && el !== document.body) {
      let i = 1;
      let sib = el;
      while ((sib = sib.previousElementSibling)) if (sib.tagName === el.tagName) i++;
      parts.unshift(`${el.tagName.toLowerCase()}:nth-of-type(${i})`);
      el = el.parentElement;
    }
    return "body > " + parts.join(" > ");
  };
  const els = [...document.querySelectorAll(
    'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=checkbox], [role=tab], [contenteditable=true]'
  )].filter(visible).slice(0, 150);
  const items = [];
  const selectors = {};
  els.forEach((el, i) => {
    const id = String(i + 1);
    el.setAttribute("data-sk-id", id);
    selectors[id] = cssPath(el);
    const tag = el.tagName.toLowerCase();
    const type = el.getAttribute("type");
    const label =
      el.getAttribute("aria-label") ||
      (el.labels && el.labels[0]?.innerText) ||
      el.getAttribute("placeholder") ||
      el.getAttribute("title") ||
      el.innerText ||
      el.value ||
      el.getAttribute("name") ||
      "";
    let kind = tag === "a" ? "link" : tag === "select" ? "dropdown" : tag === "textarea" ? "textbox" : tag;
    if (tag === "input") kind = ["checkbox", "radio", "submit", "button"].includes(type) ? type : "textbox";
    let extra = "";
    if (tag === "select") extra = " options: " + [...el.options].slice(0, 15).map((o) => o.text.trim()).join(" | ");
    if (kind === "textbox" && el.value) extra = ` (current: "${String(el.value).slice(0, 40)}")`;
    items.push(`[${id}] ${kind} "${label.replace(/\s+/g, " ").trim().slice(0, 80)}"${extra}`);
  });
  const text = (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").slice(0, maxText);
  const iframes = [...document.querySelectorAll("iframe")].map((f) => f.src).join(" ");
  return { title: document.title, url: location.href, text, items, selectors, iframes };
}

let lastSelectors = {};

async function snapshot() {
  const p = await getPage();
  await p.waitForLoadState("domcontentloaded").catch(() => {});
  await p.waitForTimeout(800);
  const snap = await p.evaluate(snapshotInPage, 6000);
  lastSelectors = snap.selectors;
  const blocked =
    BLOCK_SIGNS.some((r) => r.test(snap.title) || r.test(snap.text.slice(0, 1500))) ||
    /recaptcha|hcaptcha|turnstile|challenges\.cloudflare/i.test(snap.iframes);
  return [
    blocked ? "!! BLOCKED: this site is showing a captcha or bot check. Do NOT guess. Tell the user plainly." : "",
    `Title: ${snap.title}`,
    `URL: ${snap.url}`,
    "--- page text ---",
    snap.text,
    "--- things you can use (use the number as id) ---",
    snap.items.join("\n") || "(none found)",
  ].filter(Boolean).join("\n");
}

function sel(id) {
  const s = lastSelectors[String(id)];
  if (!s) throw new Error(`No element [${id}] on the current page. Call read_page to get fresh ids.`);
  return s;
}

export async function openPage(url) {
  if (!/^(https?|file):\/\//.test(url)) url = "https://" + url;
  const p = await getPage();
  await p.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  actionLog.length = 0;
  actionLog.push({ op: "goto", url });
  return snapshot();
}

export async function readPage() {
  return snapshot();
}

export async function click(id) {
  const p = await getPage();
  const s = sel(id);
  await p.click(s, { timeout: 10000 });
  actionLog.push({ op: "click", s });
  await p.waitForLoadState("domcontentloaded").catch(() => {});
  return snapshot();
}

export async function typeInto(id, text, pressEnter = false) {
  const p = await getPage();
  const s = sel(id);
  await p.fill(s, text, { timeout: 10000 });
  actionLog.push({ op: "fill", s, text });
  if (pressEnter) {
    await p.press(s, "Enter");
    actionLog.push({ op: "press", s, key: "Enter" });
  }
  return snapshot();
}

export async function choose(id, option) {
  const p = await getPage();
  const s = sel(id);
  await p.selectOption(s, { label: option }).catch(() => p.selectOption(s, option));
  actionLog.push({ op: "select", s, option });
  return snapshot();
}

export async function scroll(direction = "down") {
  const p = await getPage();
  await p.mouse.wheel(0, direction === "up" ? -1500 : 1500);
  actionLog.push({ op: "scroll", direction });
  return snapshot();
}

// Used after YES: redo every step, then do the final click.
export async function replayAndSubmit(steps, finalSelector) {
  const p = await getPage();
  for (const st of steps) {
    if (st.op === "goto") await p.goto(st.url, { waitUntil: "domcontentloaded", timeout: 30000 });
    else if (st.op === "click") { await p.click(st.s, { timeout: 10000 }); await p.waitForLoadState("domcontentloaded").catch(() => {}); }
    else if (st.op === "fill") await p.fill(st.s, st.text, { timeout: 10000 });
    else if (st.op === "press") await p.press(st.s, st.key);
    else if (st.op === "select") await p.selectOption(st.s, { label: st.option }).catch(() => p.selectOption(st.s, st.option));
    else if (st.op === "scroll") await p.mouse.wheel(0, st.direction === "up" ? -1500 : 1500);
    await p.waitForTimeout(400);
  }
  await p.click(finalSelector, { timeout: 10000 });
  await p.waitForLoadState("domcontentloaded").catch(() => {});
  await p.waitForTimeout(1500);
  return snapshot();
}

export function selectorFor(id) {
  return sel(id);
}

// Quick read of a page's text, for watches. No ids, no clicking.
export async function pageText(url) {
  const p = await getPage();
  await p.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(1500);
  return (await p.evaluate(() => document.body?.innerText || "")).slice(0, 8000);
}
