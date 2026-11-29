# Sidekick

A free AI assistant that lives in your texts. Text it from iPhone Messages and it gets things done: it searches the web, uses real websites, sends emails, manages your calendar, reminds you of stuff, and warns you about free trials before they charge you.

**Cost: $0.** It runs on Google Voice, Gmail and Calendar (Google's free APIs), Hack Club AI, Hack Club Search, and GitHub Actions.

## What it can do

| You text | Sidekick |
|---|---|
| "where's my ups package 1Z999..." | opens UPS's tracker in its own browser and reads you the status |
| "what time does the Frisco library close" | searches and checks the real site |
| "email mr. smith I'll be late tomorrow" | drafts it, texts you a preview, sends after YES |
| "add dentist friday 3-4pm" | previews the event, adds it after YES |
| "remind me at 7 to study AP World" | texts you at 7 (repeats daily/weekly if you want) |
| "text me if the Switch 2 drops below $400 at Best Buy" | checks the page every hour and texts you when it changes |
| "fill out the volunteer signup at [link]" | fills it in, previews, submits after YES |
| "remember my teacher's email is ..." | saves it for later |
| *sends a screenshot or PDF* | reads it and acts on it |
| *(on its own)* | good-morning text with your day, money heads-ups for trials, renewals and bills |

**Safety rules built in:**
- It only obeys texts from YOUR phone number.
- Anything that sends, submits, books, or changes your calendar waits for you to text YES.
- If a site shows a captcha or blocks bots, it tells you instead of guessing.
- No phone calls or payments yet.

## How it works

```
iPhone Messages ──text──> Google Voice ──forwards as email──> Gmail
                                                                │
                       GitHub Actions runs Sidekick every 5 min ┤
                                                                │
                Hack Club AI thinks → uses tools (browser, search, email, calendar)
                                                                │
iPhone Messages <──text── Google Voice <──reply email───────────┘
```

Sidekick's memory (chat history, reminders, saved facts) lives in **one Gmail draft** called `[sidekick-state]`. Don't delete it. That keeps everything private even though the code is on GitHub.

## Setup (about 30 minutes, one time)

### 1. Google Voice
voice.google.com → Settings → Messages → turn on **Forward messages to email**.

### 2. Google Cloud (free, no card)
1. console.cloud.google.com → make a new project called "Sidekick".
2. APIs & Services → Library → enable **Gmail API** and **Google Calendar API**.
3. OAuth consent screen → External → add your Google Voice Gmail as a **test user**.
4. Credentials → Create credentials → OAuth client ID → **Desktop app** → download the JSON.
5. Rename it `credentials.json` and put it in this folder.

### 3. Hack Club keys
- **AI:** ai.hackclub.com → sign in → create API key.
- **Search:** search.hackclub.com → dashboard → create API key.

### 4. Log in to Google (on your PC)
```
npm install
npm run auth
```
Sign in with the Google account that has your Google Voice number. It prints a long line of JSON, which you'll need in the next step.

> If Google says "app isn't verified", click Advanced → continue. It's your own app.
> Your app is in "Testing" mode, so Google logs it out after about 7 days. When Sidekick stops answering, run `npm run auth` again and update the `GOOGLE_TOKEN` secret. To stop that, click **Publish app** on the OAuth consent screen. You don't need Google to review it, since it's just you.

### 5. Put it on GitHub
1. Make a new **public** repo and push this folder. `.gitignore` already keeps your keys out.
   - Why public: GitHub Actions is free with no minute limit on public repos. Private repos only get 2,000 free minutes a month, and Sidekick needs about 8,000. Nothing private is in the code, and Sidekick hides message text from the logs when it runs on GitHub.
2. Repo → Settings → Secrets and variables → Actions → **New repository secret**:
   - `GOOGLE_TOKEN`: the JSON line from step 4
   - `HACKCLUB_AI_KEY`
   - `HACKCLUB_SEARCH_KEY`
   - `MY_PHONE`: your real cell number, like `15551234567`
3. Optional, under the **Variables** tab: `TIMEZONE` (default America/Chicago), `MODEL`, `MORNING_BRIEF_HOUR` (default 7, or `off`), `SCAN_EMAIL` (`on`/`off`).
4. Actions tab → Sidekick → **Run workflow** to test it once.

### 6. Text it
From your iPhone, text your Google Voice number: "hey what can you do?" You'll get a reply within about 5 minutes.

## Running on your PC instead (instant replies)
Copy `.env.example` to `.env`, fill it in, then:
```
npx playwright install chromium
npm run loop
```
It checks every 20 seconds while your PC is on. **Turn off the GitHub workflow while you do this**, or the two copies will fight over the memory draft. Actions tab → Sidekick → ⋯ → Disable workflow.

## Good to know
- **Hack Club AI limits:** $3/day per account and 7,500 requests per 30 minutes. Normal texting uses way less. If you hit the limit, Sidekick tells you, and it resets at 6pm Central.
- **Hack Club AI rules:** don't use the key for coding agents or agent frameworks like OpenClaw, don't share it, and don't resell it. Sidekick is your own custom agent, which is what the key is meant for.
- **Changing the AI model:** set the `MODEL` variable to anything from https://ai.hackclub.com/proxy/v1/models that supports tools. Bigger models are smarter but use more of the daily $3.
- **GitHub turns off scheduled workflows** in public repos after 60 days without commits. If that happens, push any small change or re-enable it in the Actions tab.
- **Speed:** GitHub runs every 5 minutes, sometimes later. For instant replies, use `npm run loop` on your PC.
- **Run the tests:** `npm test`

## Project layout
```
src/
  run.js        one pass: answer texts, then proactive jobs
  loop.js       run.js every 20s (PC mode)
  agent.js      the AI brain + YES/NO approvals
  tools.js      everything the AI can do
  browser.js    its own headless Chrome (Playwright)
  sms.js        Google Voice <-> Gmail bridge
  proactive.js  reminders, morning brief, page watches, money heads-ups
  state.js      memory stored in a Gmail draft
  google.js     Gmail + Calendar clients
  time.js       timezone math
scripts/auth.js Google login
.github/workflows/sidekick.yml   runs it every 5 minutes for free
```

## Coming later
- Phone calls from its own number (Twilio, a few cents per call, maybe covered by nonprofit credits)
- Its own Gmail address for talking to businesses
- Group chats
