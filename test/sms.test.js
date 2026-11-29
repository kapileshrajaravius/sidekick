import { test } from "node:test";
import assert from "node:assert/strict";

// sms.js imports google.js which needs a token, so give it a fake one
process.env.GOOGLE_TOKEN = JSON.stringify({ type: "authorized_user", client_id: "x", client_secret: "y", refresh_token: "z" });
process.env.MY_PHONE = "15551234567";
process.env.HACKCLUB_AI_KEY = "test";
const { cleanVoiceBody, senderFromAddress } = await import("../src/sms.js");

test("reads the sender out of a Google Voice address", () => {
  assert.equal(senderFromAddress('"(555) 123-4567" <19725550000.15551234567.AbCdEf123@txt.voice.google.com>'), "5551234567");
  assert.equal(senderFromAddress("19725550000.15551234567.xyz@txt.voice.google.com"), "5551234567");
  assert.equal(senderFromAddress("someone@gmail.com"), "");
});

test("strips the Google Voice footer", () => {
  const body = "track my ups package 1Z999\n\nTo respond to this text message, reply to this email or visit Google Voice.\n\nYOUR ACCOUNT HELP CENTER";
  assert.equal(cleanVoiceBody(body), "track my ups package 1Z999");
});
