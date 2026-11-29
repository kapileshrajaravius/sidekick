// Run once on your PC: `npm run auth`
// Sign in with the Google account that owns your Google Voice number.
// Saves token.json. Paste its contents into the GOOGLE_TOKEN GitHub secret.
import { authenticate } from "@google-cloud/local-auth";
import fs from "fs";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify", // read texts, mark read, keep the memory draft
  "https://www.googleapis.com/auth/gmail.send", // reply to texts, send approved emails
  "https://www.googleapis.com/auth/gmail.compose", // the memory draft
  "https://www.googleapis.com/auth/calendar.events", // read + add events
];

const client = await authenticate({ scopes: SCOPES, keyfilePath: "credentials.json" });
const keys = JSON.parse(fs.readFileSync("credentials.json", "utf8"));
const key = keys.installed || keys.web;
if (!client.credentials.refresh_token) {
  console.error("No refresh token came back. Remove Sidekick's access at myaccount.google.com/permissions and run this again.");
  process.exit(1);
}
const token = {
  type: "authorized_user",
  client_id: key.client_id,
  client_secret: key.client_secret,
  refresh_token: client.credentials.refresh_token,
};
fs.writeFileSync("token.json", JSON.stringify(token));
console.log("Saved token.json.");
console.log("For GitHub Actions, copy this whole line into a secret named GOOGLE_TOKEN:\n");
console.log(JSON.stringify(token));
