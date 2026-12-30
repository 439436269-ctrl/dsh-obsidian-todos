import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { PACKAGE_NAME, PKG_DIR, pkgUrl } from "./helpers.mjs";

const host = await import(pkgUrl("lib/vault.js"));

function makeDocument() {
  const head = {
    children: [],
    appendChild(node) {
      node.parentNode = head;
      head.children.push(node);
      return node;
    },
    removeChild(node) {
      const index = head.children.indexOf(node);
      if (index >= 0) head.children.splice(index, 1);
      node.parentNode = null;
      return node;
    }
  };
  return {
    head,
    querySelector(selector) {
      return head.children.find((tag) => `style[data-plugin-css="${tag.dataset.pluginCss}"]` === selector) ?? null;
    },
    createElement(tagName) {
      return { tagName: String(tagName).toUpperCase(), dataset: {}, textContent: "", parentNode: null };
    }
  };
}

function loadClient() {
  const source = readFileSync(path.join(PKG_DIR, "client.js"), "utf8");
  let definition = null;
  const document = makeDocument();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    document,
    window: {
      __ModuleLoader__: {
        load(value) {
          definition = value;
        }
      }
    }
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(source, context, { filename: "client.js" });
  assert.ok(definition !== null, "the bundle must register itself with window.__ModuleLoader__");
  assert.equal(definition.id, PACKAGE_NAME);
  assert.equal(typeof definition.factory, "function");

  const reactCalls = [];
  const ReactStub = {
    Fragment: Symbol.for("react.fragment"),
    createElement(type, props, ...children) {
      reactCalls.push({ type, props, children });
      return { type, props: props ?? {}, children };
    },
    useState: () => {
      throw new Error("useState is not exercised in unit tests");
    },
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: () => ({ current: null })
  };
  const required = [];
  const exported = definition.factory((name) => {
    required.push(name);
    if (name === "react") return ReactStub;
    throw new Error("unexpected module request: " + name);
  });
  return { exported, definition, document, context, reactCalls, required };
}

function makeClientCtx({ activePanelId = null, layout = true } = {}) {
  const registrations = [];
  const injectCalls = [];
  const effects = [];
  const dictionaries = {};
  const layoutCalls = [];
  const layoutService = layout
    ? {
        panelInfo: { getSnapshot: () => ({ activePanelId }) },
        selectPanel(id) {
          layoutCalls.push(id);
        }
      }
    : undefined;
  const ctx = {
    layout: layoutService,
    effect(factory, label) {
      effects.push({ cleanup: factory(), label });
    },
    locale: {
      register(ns, dicts) {
        dictionaries[ns] = dicts;
        return () => {
          delete dictionaries[ns];
        };
      },
      bind(ns) {
        return (key, params) => {
          const table = dictionaries[ns]?.zh ?? {};
          const template = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key;
          return String(template).replace(/\{(\w+)\}/g, (whole, name) =>
            params !== undefined && params !== null && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole
          );
        };
      }
    },
    slots: {
      inject(key, callback) {
        injectCalls.push(key);
        const dispose = callback();
        // ctx.slots.inject is itself a context-owned effect: its disposer
        // removes the registrations the callback made.
        effects.push({ cleanup: typeof dispose === "function" ? dispose : () => {}, label: "slots.inject:" + key });
        return dispose;
      },
      register(options, component) {
        const record = { options, component };
        registrations.push(record);
        return () => {
          const index = registrations.indexOf(record);
          if (index >= 0) registrations.splice(index, 1);
        };
      }
    }
  };
  return { ctx, registrations, injectCalls, effects, dictionaries, layoutCalls };
}

test("bundle registers under the exact package name and requires only react", () => {
  const { exported, required, definition } = loadClient();
  assert.deepEqual(required, ["react"]);
  assert.deepEqual(definition.id, PACKAGE_NAME);
  assert.equal(typeof exported.apply, "function");
  assert.deepEqual(Array.from(exported.inject), ["slots", "locale", "layout"]);
  assert.equal(exported.PANEL_ID, PACKAGE_NAME);
  assert.equal(exported.ROUTE_PATH, "/api/dsh-obsidian-todos");
  assert.equal(typeof exported.TodoPage, "function");
  assert.equal(typeof exported.PanelIcon, "function");
});

test("apply registers the paired sidebar + main panel and localized dictionaries", () => {
  const { exported, document } = loadClient();
  const { ctx, registrations, injectCalls, effects, dictionaries } = makeClientCtx();
  exported.apply(ctx);

  assert.deepEqual(injectCalls, ["main", "sidebar.panellist"]);
  assert.equal(registrations.length, 2);

  const main = registrations.find((r) => r.options.name === "main");
  const sidebar = registrations.find((r) => r.options.name === "sidebar.panellist");
  assert.ok(main && sidebar);
  assert.equal(main.options.key, exported.PANEL_ID);
  assert.equal(sidebar.options.id, exported.PANEL_ID, "sidebar id and main key must be identical");
  assert.equal(main.options.locale, exported.NS);
  assert.equal(sidebar.options.locale, exported.NS);
  assert.equal(typeof sidebar.options.order, "number");
  assert.equal(typeof sidebar.options.label, "function");
  assert.equal(sidebar.options.label(), "Obsidian 待办");

  const dicts = dictionaries[exported.NS];
  assert.ok(dicts, "dictionaries are registered under the plugin namespace");
  assert.deepEqual(Object.keys(dicts).sort(), ["en", "zh"]);
  assert.equal(dicts.zh.panelTitle, "Obsidian 待办");
  assert.equal(dicts.en.panelTitle, "Obsidian todos");

  // Every key read by the component code exists in both dictionaries.
  const source = readFileSync(path.join(PKG_DIR, "client.js"), "utf8");
  const used = new Set();
  for (const match of source.matchAll(/\bt\("([A-Za-z0-9_]+)"/g)) used.add(match[1]);
  for (const match of source.matchAll(/plural\(t,\s*"([A-Za-z0-9_]+)",\s*"([A-Za-z0-9_]+)"/g)) {
    used.add(match[1]);
    used.add(match[2]);
  }
  assert.ok(used.size > 30, "sanity: the dictionary-coverage scan found the t() calls");
  const zhKeys = Object.keys(dicts.zh).sort();
  const enKeys = Object.keys(dicts.en).sort();
  assert.deepEqual(zhKeys, enKeys, "zh and en must expose the same key set");
  for (const key of used) {
    assert.equal(typeof dicts.zh[key], "string", `missing zh key: ${key}`);
    assert.equal(typeof dicts.en[key], "string", `missing en key: ${key}`);
    assert.notEqual(dicts.zh[key].trim(), "", `empty zh key: ${key}`);
    assert.notEqual(dicts.en[key].trim(), "", `empty en key: ${key}`);
  }

  // Styles are installed once under a plugin-owned style tag.
  assert.equal(document.head.children.length, 1);
  const style = document.head.children[0];
  assert.equal(style.dataset.plugin, "dsh-obsidian-todos");
  assert.equal(style.dataset.pluginCss, "dsh-obsidian-todos/style.css");
  for (const token of [
    "--dsw-alias-bg-layer-1",
    "--dsw-alias-bg-layer-2",
    "--dsw-alias-border-l1",
    "--dsw-alias-border-l2",
    "--dsw-alias-label-primary",
    "--dsw-alias-label-secondary",
    "--dsw-alias-brand-primary",
    "--dsw-alias-state-success-primary",
    "--dsw-alias-state-error-primary",
    "--dsw-alias-state-warn-primary",
    "--dsw-alias-state-idle-primary"
  ]) {
    assert.ok(style.textContent.includes("var(" + token), `stylesheet should use host token ${token}`);
  }
  assert.ok(style.textContent.includes("[data-dsh-obsidian-todos]"), "all selectors are scoped under the root attribute");
  assert.ok(style.textContent.includes("--dsh-frame-top-clearance"), "main-area pages pad by the frame top clearance");
  assert.ok(style.textContent.includes("prefers-reduced-motion"), "animations respect reduced motion");

  // Component functions render the expected root elements with the real React vnode shape.
  const t = (key) => dicts.zh[key];
  const mainVNode = main.component({ t });
  assert.equal(mainVNode.type, exported.TodoPage);
  assert.equal(mainVNode.props.t, t);
  const sideVNode = sidebar.component({ size: 16, active: true });
  assert.equal(sideVNode.type, exported.PanelIcon);
  assert.equal(sideVNode.props.size, 16);
  assert.equal(sideVNode.props.active, true);

  // Teardown removes this plugin's registrations, dictionaries and style tag.
  for (const effect of effects.slice().reverse()) effect.cleanup();
  assert.equal(registrations.length, 0);
  assert.equal(dictionaries[exported.NS], undefined);
  assert.equal(document.head.children.length, 0, "style tag removed on unload");

  // A second load (HMR / re-enable) reinstalls cleanly.
  const again = makeClientCtx();
  exported.apply(again.ctx);
  assert.equal(again.registrations.length, 2);
  assert.equal(document.head.children.length, 1);
});

test("teardown leaves the panel only when this plugin owns the selected panel", () => {
  const { exported } = loadClient();

  const owns = makeClientCtx({ activePanelId: exported.PANEL_ID });
  exported.apply(owns.ctx);
  const layoutCleanup = (pair) => {
    const effect = pair.effects.find((item) => item.label.includes("leave panel"));
    assert.ok(effect, "layout cleanup effect is registered");
    return effect.cleanup;
  };
  layoutCleanup(owns)();
  assert.deepEqual(owns.layoutCalls, [null], "selects the Conversation (null) when our panel was active");

  const other = makeClientCtx({ activePanelId: "some-other-plugin-panel" });
  exported.apply(other.ctx);
  layoutCleanup(other)();
  assert.deepEqual(other.layoutCalls, [], "never resets a different plugin's selected panel");
  // Remove the extra registrations/styles from the second apply to keep the document clean.
  for (const effect of other.effects.slice().reverse()) effect.cleanup();

  const conversation = makeClientCtx({ activePanelId: null });
  exported.apply(conversation.ctx);
  layoutCleanup(conversation)();
  assert.deepEqual(conversation.layoutCalls, [], "does nothing when the Conversation is already active");
  for (const effect of conversation.effects.slice().reverse()) effect.cleanup();

  const noLayout = makeClientCtx({ layout: false });
  exported.apply(noLayout.ctx);
  assert.doesNotThrow(() => layoutCleanup(noLayout)());
  for (const effect of noLayout.effects.slice().reverse()) effect.cleanup();
});

test("PanelIcon reflects size and active state", () => {
  const { exported, reactCalls } = loadClient();
  const node = exported.PanelIcon({ size: 16, active: true });
  assert.equal(node.type, "svg");
  assert.equal(node.props.width, 16);
  assert.equal(node.props.height, 16);
  assert.equal(node.props.strokeWidth, 2);
  assert.equal(node.props["aria-hidden"], "true");
  assert.equal(node.children.length, 5);

  const inactive = exported.PanelIcon({ size: 22, active: false });
  assert.equal(inactive.props.width, 22);
  assert.equal(inactive.props.strokeWidth, 1.7);

  const defaults = exported.PanelIcon({});
  assert.equal(defaults.props.width, 18);
  assert.equal(defaults.props.strokeWidth, 1.7);
  assert.equal(reactCalls.length >= 3, true);
});

test("pure helpers: grouping, ordering, status, quadrant parity with the host", () => {
  const { exported } = loadClient();
  const zhT = (key, params) => {
    const template = exported.zh[key] ?? key;
    return String(template).replace(/\{(\w+)\}/g, (whole, name) => (params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole));
  };
  const enT = (key, params) => {
    const template = exported.en[key] ?? key;
    return String(template).replace(/\{(\w+)\}/g, (whole, name) => (params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole));
  };

  const empty = exported.groupTasks([]);
  assert.deepEqual(Object.keys(empty), ["important-urgent", "important-not-urgent", "not-important-urgent", "not-important-not-urgent"]);
  assert.equal(Object.values(empty).every((list) => Array.isArray(list) && list.length === 0), true);

  const buckets = exported.groupTasks([
    null,
    "junk",
    { id: "q3", title: "紧急不重要", group: "not-important-urgent", importance: "low", urgency: "high" },
    { id: "q1b", title: "B 任务", group: "important-urgent", importance: "high", urgency: "high", dueAt: "2026-02-01" },
    { id: "q1a", title: "A 任务", group: "important-urgent", importance: "high", urgency: "high", dueAt: "2026-01-01" },
    { id: "q1c", title: "无期限", group: "important-urgent", importance: "high", urgency: "high", dueAt: "" },
    { id: "infer", title: "推断分组", group: "bogus", importance: "high", urgency: "low" },
    { id: "infer2", title: "推断分组2", importance: "low", urgency: "low" }
  ]);
  assert.equal(buckets["important-urgent"].length, 3);
  assert.deepEqual(Array.from(buckets["important-urgent"].map((task) => task.id)), ["q1a", "q1b", "q1c"]);
  assert.equal(buckets["important-not-urgent"].length, 1);
  assert.equal(buckets["important-not-urgent"][0].id, "infer");
  assert.equal(buckets["not-important-urgent"].length, 1);
  assert.equal(buckets["not-important-urgent"][0].id, "q3");
  assert.equal(buckets["not-important-not-urgent"].length, 1);
  assert.equal(buckets["not-important-not-urgent"][0].id, "infer2");
  assert.equal(empty["important-urgent"].length, 0, "groupTasks does not share bucket arrays between calls");

  // Quadrant parity with the host rule for a grid of raw values.
  const values = ["high", "low", "HIGH", "medium", "", " high "];
  for (const importance of values) {
    for (const urgency of values) {
      assert.equal(
        exported.quadrantOf(importance, urgency),
        host.quadrantOf(importance, urgency),
        `parity for ${JSON.stringify(importance)} / ${JSON.stringify(urgency)}`
      );
    }
  }

  // Spread to host-realm plain objects: values created inside the vm realm have
  // different Object prototypes and would fail strict deep equality otherwise.
  assert.deepEqual({ ...exported.statusDisplay("open", zhT) }, { tone: "open", label: "待办" });
  assert.deepEqual({ ...exported.statusDisplay("doing", zhT) }, { tone: "doing", label: "进行中" });
  assert.deepEqual({ ...exported.statusDisplay(" OPEN ", zhT) }, { tone: "open", label: "待办" });
  assert.deepEqual({ ...exported.statusDisplay("", zhT) }, { tone: "unknown", label: "未填写状态" });
  assert.deepEqual({ ...exported.statusDisplay("blocked", zhT) }, { tone: "unknown", label: "未知状态 · blocked" });
  assert.deepEqual({ ...exported.statusDisplay("open", enT) }, { tone: "open", label: "Open" });
  assert.deepEqual({ ...exported.statusDisplay("doing", enT) }, { tone: "doing", label: "In progress" });
  assert.deepEqual({ ...exported.statusDisplay("", enT) }, { tone: "unknown", label: "No status" });

  assert.equal(exported.groupMeta("important-urgent", zhT).title, "重要 · 紧急");
  assert.equal(exported.groupMeta("important-urgent", zhT).accent, "var(--dot-error)");
  assert.equal(exported.groupMeta("important-not-urgent", zhT).title, "重要 · 不紧急");
  assert.equal(exported.groupMeta("important-not-urgent", zhT).accent, "var(--dot-success)");
  assert.equal(exported.groupMeta("not-important-urgent", zhT).title, "不重要 · 紧急");
  assert.equal(exported.groupMeta("not-important-urgent", zhT).accent, "var(--dot-warn)");
  assert.equal(exported.groupMeta("not-important-not-urgent", zhT).title, "不重要 · 不紧急");
  assert.equal(exported.groupMeta("not-important-not-urgent", zhT).accent, "var(--dot-idle)");
  assert.equal(exported.groupMeta("important-urgent", enT).title, "Important · Urgent");

  assert.equal(exported.fill("读取于 {time}，共 {n} 项", { time: "10:00:01", n: 3 }), "读取于 10:00:01，共 3 项");
  assert.equal(exported.fill("保留 {unknown}", { n: 1 }), "保留 {unknown}");
  assert.equal(exported.fill("number {n}", { n: 0 }), "number 0");

  assert.match(exported.formatReadTime("2026-12-28T00:29:18.803Z"), /^\d{2}:\d{2}:\d{2}$/);
  assert.equal(exported.formatReadTime("not a date"), "");
  assert.equal(exported.formatReadTime(""), "");
  assert.equal(exported.formatReadTime(undefined), "");

  assert.equal(exported.describeError({ code: "task_dir_missing", path: "D:/x/50-待办/待办事项" }, zhT), "找不到待办目录：D:/x/50-待办/待办事项");
  assert.equal(exported.describeError({ code: "task_dir_missing", path: "D:/x" }, enT), "Todo folder not found: D:/x");
  assert.equal(exported.describeError({ code: "source_unreadable" }, zhT), exported.zh.errorUnreadable);
  assert.equal(exported.describeError(new Error("raw message"), zhT), exported.zh.errorGeneric);
  assert.equal(exported.describeError(null, enT), exported.en.errorGeneric);
});

test("bundle source stays read-only: GET-only fetch, no write APIs, no POST", () => {
  const source = readFileSync(path.join(PKG_DIR, "client.js"), "utf8");
  assert.equal(/method:\s*"POST"/.test(source), false);
  assert.equal(/\.post\(/i.test(source), false);
  // A single fetch call site, a GET with no-store + same-origin credentials.
  assert.equal((source.match(/\bfetch\(/g) ?? []).length, 1);
  assert.ok(source.includes('method: "GET"'));
  assert.ok(source.includes('cache: "no-store"'));
  assert.ok(source.includes('credentials: "same-origin"'));
  // No timers, polling, storage or document-level listeners.
  assert.equal(/setInterval|setTimeout|requestAnimationFrame|localStorage|sessionStorage|MutationObserver|addEventListener/.test(source), false);
  // No other plugin's DOM or Harness client package is touched.
  assert.equal(/@deepseek-ai\/dsh-client/.test(source), false);
  assert.equal(/querySelector\(/.test(source.replace('document.querySelector(\'style[data-plugin-css="\' + tagId + \'"]\')', "")), false);
});
