// Browser test: serve the built site, run photos through it in Chrome, and walk through the main flows.
//   node scripts/e2e.mjs <photo folder> <reference probs json> <screenshot folder>
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const [photos, refFile, shots] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
// run vite directly (no shell), so killing this process really stops the server
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", "4317", "--strictPort"]);
await new Promise((ok, fail) => {
  server.stdout.on("data", (d) => String(d).includes("4317") && ok());
  server.on("exit", (code) => fail(new Error(`preview server stopped (code ${code}); is port 4317 in use?`)));
});
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const URL = "http://localhost:4317/";
const ref = JSON.parse(readFileSync(refFile, "utf8"));
let agree = 0, worst = 0, n = 0, slowest = 0;
try {
  for (const f of readdirSync(photos).filter((x) => x.endsWith(".png")).sort()) {
    await page.goto(URL);
    const t0 = Date.now();
    await page.setInputFiles('[data-testid="gallery"]', join(photos, f));
    await page.waitForFunction(() => globalThis.__sortsureLast, null, { timeout: 60000 });
    slowest = Math.max(slowest, Date.now() - t0);
    const p = await page.evaluate(() => globalThis.__sortsureLast);
    const r = ref[f];
    const top = (a) => a.indexOf(Math.max(...a));
    agree += top(p) === top(r) ? 1 : 0;
    worst = Math.max(worst, ...p.map((x, i) => Math.abs(x - r[i])));
    n++;
  }
  console.log(`browser vs Python on ${n} photos: same top answer ${agree}/${n}, largest difference ${worst.toFixed(3)}, slowest ${slowest} ms (includes first model load)`);

  const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
  const upload = (f) => page.setInputFiles('[data-testid="gallery"]', join(photos, f));
  const type = async (text) => { await page.goto(URL); await button(/Type the item/).click(); await page.getByLabel("Item name").fill(text); await page.keyboard.press("Enter"); };
  const shot = (n) => page.screenshot({ path: join(shots, n) });
  // flow 1: toothbrush photo -> one question -> yes -> warning, with help if there is no collector
  await page.goto(URL);
  await page.getByText("Signs of a hidden battery").waitFor();
  await shot("1_home.png");
  await upload("Tooth brush 1.png");
  await page.getByText("Is it an electric toothbrush?").waitFor();
  await shot("2_question.png");
  await button("Yes").click();
  await page.getByText("Don't put it in the bin.").waitFor();
  await shot("3_warning.png");
  await page.getByText("No e-waste collector near you?").click();
  await page.getByText(/special care drop-off centre/).waitFor();
  await page.getByText(/Until then, keep it at home/).scrollIntoViewIfNeeded();
  await shot("4_no_collector.png");
  // flow 2: cardboard photo -> bin, with no question; the reminder still leads to the warning
  await button("Check another item").click();
  await upload("Card Board 2.png");
  await page.getByRole("heading", { name: "Dry waste" }).waitFor();
  await shot("5_bin.png");
  await button("Yes, it does").click();
  await page.getByText("Don't put it in the bin.").waitFor();
  // flow 3: any text -> bin with no question
  for (const [text, heading] of [["coke bottle", "Dry waste"], ["banana peel", "Wet waste"], ["expired tablets strip", "Special care waste"], ["used diaper", "Sanitary waste"]]) {
    await type(text);
    await page.getByRole("heading", { name: heading }).waitFor();
  }
  await type("toy without battery");
  await page.getByText("Does the toy light up").waitFor();
  await type("plastik botle"); // a spelling mistake is confirmed, not assumed
  await page.getByText("Which one do you mean?").waitFor();
  await shot("6_search.png");
  await button(/^Plastic bottle/).click();
  await page.getByRole("heading", { name: "Dry waste" }).waitFor();
  // flow 4: unknown item -> one battery question -> the bin guide, not a guess
  await type("asdfgh");
  await page.getByText("Battery check").waitFor();
  await button("No").click();
  await page.getByText("I don't know this item.").waitFor();
  await shot("11_bin_guide.png");
  await button(/Wet waste/).click();
  await page.getByRole("heading", { name: "Wet waste" }).waitFor();
  await button("How it works").click();
  await shot("7_about.png");
  // flow 5: Back undoes a wrong answer, and the other answer then gives the other result
  await page.goto(URL);
  await upload("Tooth brush 1.png");
  await page.getByText("Is it an electric toothbrush?").waitFor();
  await button("Yes").click();
  await page.getByText("Don't put it in the bin.").waitFor();
  await button("Back or change answer").click();
  await page.getByText("Is it an electric toothbrush?").waitFor();
  await button("No").click();
  await page.getByRole("heading", { name: "Dry waste" }).waitFor();
  await page.goBack();
  await page.getByText("Is it an electric toothbrush?").waitFor();
  await button("Back").click();
  await button("Take a photo").waitFor();
  // flow 6: leaving while the AI works must not pull the user to the result later
  await page.evaluate(() => { globalThis.__sortsureLast = null; });
  await upload("Tooth brush 1.png");
  await button("How it works").click();
  await page.waitForFunction(() => globalThis.__sortsureLast);
  await page.waitForTimeout(300);
  await page.getByText("How SortSure works").waitFor({ timeout: 1000 });
  // browse the list
  await page.goto(URL);
  await button(/Type the item/).click();
  await page.getByText("May hide a battery").click();
  await shot("10_browse.png");
  await button(/Fairy lights/).click();
  await page.getByText("Quick question").waitFor();
  // a wrong guess leads to the direct battery question, not to the bin of the wrong item
  await page.goto(URL);
  await upload("Tooth brush 1.png");
  await button("Wrong guess: it is something else").click();
  await page.getByText("I don't recognise this item,").waitFor();
  await button("Not sure").click();
  await page.getByText("Don't put it in the bin.").waitFor();
  // an unclear photo: no item name is shown, search comes first, and "No" leads to the bin guide, not to a guessed bin
  await page.goto(URL);
  await upload("Metal 2.png");
  await page.getByText("I don't recognise this item,").waitFor();
  if (await page.getByText("The AI thinks this is").count()) throw new Error("a name is shown for an item the AI does not know");
  await shot("15_not_sure.png");
  await button("Search by name").click();
  await page.getByLabel("Item name").waitFor();
  await page.goBack();
  await button("No").click();
  await page.getByText("I don't know this item.").waitFor();
  await button("Search by name instead").waitFor();
  // a photo larger than an iPhone canvas allows (20 million pixels, made here from the normal one) gives the same answer
  const big = await page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = Object.assign(document.createElement("canvas"), { width: 5200, height: 3900 });
    c.getContext("2d").drawImage(bitmap, 0, 0, 5200, 3900);
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  }, readFileSync(join(photos, "Card Board 2.png"), "base64"));
  await page.goto(URL);
  await page.getByTestId("gallery").setInputFiles({ name: "big.jpg", mimeType: "image/jpeg", buffer: Buffer.from(big, "base64") });
  await page.getByRole("heading", { name: "Dry waste" }).waitFor();
  // a file that is not a photo gets an honest message
  await page.goto(URL);
  await page.getByTestId("gallery").setInputFiles({ name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
  await page.getByText("This file does not open as a photo.").waitFor();
  // flow 7: no internet. Stop the server, reload, and check a photo
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 60000 });
  await page.waitForFunction(async () => (await (await caches.open("ai-files-2")).keys()).length === 2, null, { timeout: 60000 });
  const stopped = new Promise((ok) => server.once("exit", ok));
  server.kill();
  await stopped;
  await page.goto(URL);
  await upload("Tooth brush 1.png");
  await page.getByText("Is it an electric toothbrush?").waitFor({ timeout: 60000 });
  await button("Back").click();
  await button(/Type the item/).click();
  await page.getByLabel("Item name").fill("coke bottle");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Dry waste" }).waitFor();
  console.log("flows: photo question and warning, no-collector help, photo to bin with no question, typed text, spelling, unknown item, Back, leaving early, browse, wrong guess, unclear photo, very large photo, broken file, offline photo and text: all passed");
} finally {
  if (errors.length) console.log("PAGE ERRORS:", errors);
  await browser.close();
  server.kill();
}
process.exit(errors.length ? 1 : 0);
