/**
 * Headless live smoke test for dsh-obsidian-todos.
 *
 * Prerequisites (not needed for `npm test`):
 *   - an isolated DSH web profile with the packed plugin installed, started as
 *     `dsh --profile <tmp> --no-open --port 0`, its stdout+stderr saved to --log;
 *   - the profile layer sets `vaultRoot` to the fixture vault given by --vault
 *     (a writable copy of test/fixtures/vault on this machine);
 *   - playwright-core (resolved from DSH_BROWSER_HOME or ~/.dsh-browser) and
 *     a Chrome/Chromium executable in CHROME_EXE.
 *
 * Usage:
 *   node scripts/e2e-smoke.mjs --log <server.log> --vault <fixture vault> --shots <dir>
 *
 * The script is read-only for the plugin: it only changes a note of the
 * temporary --vault fixture to prove that "refresh" re-reads from disk.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";

const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf("--" + name);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback;
}

const logPath = arg("log");
const vault = arg("vault");
const shotsDir = arg("shots", ".");
const locale = arg("locale", "zh-CN");
const scheme = arg("scheme", "light");
assert.ok(logPath, "pass --log <server.log>");
assert.ok(vault, "pass --vault <fixture vault>");

const browserHome = process.env.DSH_BROWSER_HOME || path.join(os.homedir(), ".dsh-browser");
const requireFromHere = createRequire(path.join(browserHome, "package.json"));
const { chromium } = requireFromHere("playwright-core");
const chromeExe = process.env.CHROME_EXE || "";
assert.ok(chromeExe !== "" && existsSync(chromeExe), "CHROME_EXE is not set or does not exist");

const log = readFileSync(logPath, "utf8");
const urlMatch = /https?:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(log);
assert.ok(urlMatch, "tokenized URL not found in the server log");
const url = urlMatch[0];
mkdirSync(shotsDir, { recursive: true });

const report = { url: url.replace(/token=[^&]+/, "token=***"), locale, scheme, checks: [], console: [], pageErrors: [], failedRequests: [], api: [] };
function pass(name, detail = "") {
  report.checks.push({ name, pass: true, detail });
  console.log("PASS " + name + (detail ? " — " + detail : ""));
}

const browser = await chromium.launch({
  executablePath: chromeExe,
  headless: true,
  args: ["--no-first-run", "--no-default-browser-check"]
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale, colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") report.console.push(message.type() + ": " + message.text().slice(0, 400));
  });
  page.on("pageerror", (error) => report.pageErrors.push(String(error).slice(0, 400)));
  page.on("requestfailed", (request) => report.failedRequests.push(request.method() + " " + request.url().slice(0, 200) + " :: " + (request.failure()?.errorText ?? "")));
  page.on("response", async (response) => {
    const request = response.request();
    if (!request.url().includes("/api/dsh-obsidian-todos")) return;
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    report.api.push({
      method: request.method(),
      status: response.status(),
      ok: body?.ok,
      tasks: Array.isArray(body?.tasks) ? body.tasks.length : null,
      cacheControl: response.headers()["cache-control"] ?? null
    });
  });

  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => document.body.innerText.includes("Obsidian"), null, { timeout: 60000 });
  pass("boot: DSH shell loaded and mentions Obsidian");

  // Dismiss first-run dialogs of the fresh profile (if any).
  await page.waitForTimeout(1500);
  let quietRounds = 0;
  for (let round = 0; round < 16 && quietRounds < 3; round += 1) {
    await page.waitForTimeout(400);
    const dialog = page.locator('[role="dialog"]').first();
    const visible = (await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false));
    if (!visible) {
      quietRounds += 1;
      continue;
    }
    quietRounds = 0;
    const buttons = dialog.locator("button");
    let clicked = false;
    const count = await buttons.count();
    for (let index = 0; index < count; index += 1) {
      const text = ((await buttons.nth(index).innerText().catch(() => "")) || "").trim();
      if (["继续", "Continue", "知道了", "Got it", "稍后配置", "Not now", "Later", "暂不开启"].includes(text)) {
        await buttons.nth(index).click();
        clicked = true;
        break;
      }
    }
    if (!clicked) await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }

  const bootMentions = await page.evaluate(() => JSON.stringify(window.__DSH_BOOT__ ?? null).includes("dsh-obsidian-todos"));
  report.bootMentions = bootMentions;
  if (bootMentions) pass("boot payload lists the dsh-obsidian-todos client module");

  const entry = page.getByRole("button", { name: /^(Obsidian 待办|Obsidian todos)$/ }).first();
  await entry.waitFor({ state: "visible", timeout: 20000 });
  pass("sidebar entry 'Obsidian 待办' is visible");
  await entry.click();
  await page.locator("[data-dsh-obsidian-todos]").waitFor({ state: "visible", timeout: 20000 });
  await page.locator("[data-dsh-obsidian-todos] .dot-grid").waitFor({ state: "visible", timeout: 20000 });
  await page.waitForFunction(() => document.querySelector("[data-dsh-obsidian-todos] .dot-refresh")?.disabled === false, null, { timeout: 20000 });
  await page.waitForTimeout(400);
  pass("clicking the sidebar entry opens the todo page with content");

  const first = await page.evaluate(() => {
    const root = document.querySelector("[data-dsh-obsidian-todos]");
    const text = (selector, scope = root) => (scope?.querySelector(selector)?.textContent ?? "").trim();
    const quadrants = Array.from(root.querySelectorAll("section.dot-quadrant")).map((section) => ({
      group: section.getAttribute("data-group"),
      title: text(".dot-quadrant-title", section),
      hint: text(".dot-quadrant-hint", section),
      cards: Array.from(section.querySelectorAll("article.dot-card")).map((card) => ({
        title: text(".dot-card-title", card),
        status: text(".dot-card-status", card) || text(".dot-status", card),
        statusTone: card.querySelector(".dot-status")?.getAttribute("data-tone") ?? null,
        nextStep: text(".dot-next-text", card),
        facts: Array.from(card.querySelectorAll(".dot-fact")).map((fact) => ({
          label: text("dt", fact),
          value: text("dd", fact),
          empty: fact.querySelector("dd")?.getAttribute("data-empty") ?? null,
          title: fact.querySelector("dd")?.getAttribute("title") ?? null
        }))
      }))
    }));
    return {
      title: text("h1.dot-title"),
      readOnly: text(".dot-readonly"),
      subtitle: text(".dot-subtitle"),
      summary: text(".dot-summary-text"),
      summarySource: text(".dot-summary-source"),
      summarySourceTitle: root.querySelector(".dot-summary-source")?.getAttribute("title") ?? null,
      refreshLabel: text(".dot-refresh span"),
      refreshTitle: root.querySelector(".dot-refresh")?.getAttribute("title") ?? null,
      footnote: text(".dot-footnote"),
      updated: text(".dot-updated"),
      quadrants,
      gridColumns: getComputedStyle(root.querySelector(".dot-grid")).gridTemplateColumns,
      styleTag: root.ownerDocument.querySelector('style[data-plugin-css="dsh-obsidian-todos/style.css"]') !== null,
      html: root.innerHTML.length
    };
  });
  report.firstView = first;

  assert.equal(first.title, locale.startsWith("en") ? "Obsidian todos" : "Obsidian 待办");
  assert.equal(first.readOnly, locale.startsWith("en") ? "Read-only" : "只读");
  assert.equal(first.quadrants.length, 4);
  assert.deepEqual(first.quadrants.map((q) => q.group), ["important-urgent", "important-not-urgent", "not-important-urgent", "not-important-not-urgent"]);
  pass("title, read-only badge and four quadrants render");

  // Fixture expectations: 5 active tasks (one closed note excluded) across 2/1/1/1.
  assert.deepEqual(first.quadrants.map((q) => q.cards.length), [2, 1, 1, 1]);
  assert.match(first.summary, /5/);
  assert.equal(first.summarySourceTitle, vault.replace(/\\/g, "/"), "tooltip shows the configured vault path");
  assert.equal(first.styleTag, true, "plugin stylesheet is installed");
  pass("5 active tasks in quadrants 2/1/1/1; closed note excluded; configured vault is reported", first.summary);

  const q1 = first.quadrants[0].cards;
  assert.deepEqual(q1.map((card) => card.title), ["urgent-task", "nested-task"], "due date first, then title; subfolder note included");
  const urgent = q1[0];
  assert.equal(urgent.statusTone, "open");
  assert.equal(urgent.nextStep, "先确认需求并列出交付清单。");
  assert.equal(urgent.facts[0].label, "计划完成");
  assert.equal(urgent.facts[0].value, "2027-01-05");
  assert.equal(urgent.facts[1].label, "关联对象");
  assert.equal(urgent.facts[1].value, "示例项目卡");
  assert.equal(q1[1].facts[0].value, "未设定");
  const q2 = first.quadrants[1].cards[0];
  assert.equal(q2.title, "schedule-task");
  assert.equal(q2.statusTone, "doing");
  assert.equal(q2.facts[0].value, "未设定");
  assert.equal(q2.facts[1].value, "未关联");
  assert.equal(q2.nextStep, "安排每周三晚上学习。");
  assert.equal(first.quadrants[2].cards[0].title, "delegate-task");
  assert.equal(first.quadrants[3].cards[0].title, "later-task");
  pass("task cards show title, status, due date, related object and Next-step text");

  await page.screenshot({ path: path.join(shotsDir, "dsh-obsidian-todos-" + scheme + "-" + locale + ".png") });

  // Refresh must re-read the vault from disk.
  const urgentPath = path.join(vault, "50-待办", "待办事项", "urgent-task.md");
  const before = readFileSync(urgentPath, "utf8");
  const changed = before.replace("先确认需求并列出交付清单。", "已刷新：确认新内容。");
  assert.notEqual(before, changed, "fixture text to replace must exist");
  writeFileSync(urgentPath, changed, "utf8");
  try {
    await page.locator("[data-dsh-obsidian-todos] .dot-refresh").first().click();
    await page.waitForFunction(() => {
      const root = document.querySelector("[data-dsh-obsidian-todos]");
      return root !== null && root.innerText.includes("已刷新：确认新内容。") && root.querySelector(".dot-refresh")?.disabled === false;
    }, null, { timeout: 20000 });
    pass("refresh button re-reads the edited note from disk");
  } finally {
    writeFileSync(urgentPath, before, "utf8");
  }

  assert.ok(report.api.length >= 2, "opening + refresh issue API requests");
  assert.equal(report.api.every((item) => item.method === "GET" && item.status === 200 && item.ok === true), true);
  assert.equal(report.api.every((item) => item.tasks === 5), true);
  assert.equal(report.api.every((item) => item.cacheControl === "private, no-store"), true);
  pass("API responses: GET 200 ok, 5 tasks, Cache-Control private, no-store", JSON.stringify(report.api));

  report.console = report.console.filter((line) => !/favicon|DevTools/i.test(line));
  assert.deepEqual(report.pageErrors, [], "no page errors");
  assert.deepEqual(report.failedRequests, [], "no failed requests");
  console.log("console warnings/errors:", JSON.stringify(report.console));
  console.log("checks:", report.checks.length, "all passed");
} catch (error) {
  report.error = String(error?.stack ?? error);
  console.error("FAIL: " + (error?.message ?? error));
  process.exitCode = 1;
} finally {
  try {
    writeFileSync(path.join(shotsDir, "e2e-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  } catch {
    /* best effort */
  }
  await browser.close();
}
