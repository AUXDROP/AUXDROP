import { expect, type Page } from "@playwright/test";

let counter = 0;
/** Unique per test + project so parallel runs never collide. */
export function uniqueUser(prefix = "e2e") {
  const id = `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const username = `${prefix}${id}`.slice(0, 30).toLowerCase();
  return { username, displayName: `Test ${id}`, email: `${username}@example.com`, password: "correct-horse-9" };
}

export async function signUp(page: Page, next = "/publish", user = uniqueUser()) {
  await page.goto(`/auth?mode=signup&next=${encodeURIComponent(next)}`);
  await page.getByLabel("Display name").fill(user.displayName);
  await page.getByLabel("Username").fill(user.username);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
  return user;
}

/** Silent 8-bit mono PCM WAV. */
export function wav(seconds: number, sampleRate = 8000): Buffer {
  const dataSize = Math.round(seconds * sampleRate);
  const b = Buffer.alloc(44 + dataSize, 128);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + dataSize, 4);
  b.write("WAVE", 8);
  b.write("fmt ", 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sampleRate, 24);
  b.writeUInt32LE(sampleRate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write("data", 36);
  b.writeUInt32LE(dataSize, 40);
  return b;
}

export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

export const audioEngine = (page: Page) =>
  page.getByTestId("audio-engine").evaluate((el) => {
    const a = el as HTMLAudioElement;
    return { src: a.getAttribute("src") ?? "", paused: a.paused, time: a.currentTime, count: document.querySelectorAll("audio").length };
  });
