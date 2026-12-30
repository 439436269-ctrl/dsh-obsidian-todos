window.__ModuleLoader__.load({
  id: "dsh-obsidian-todos",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    const React = require("react");
    const h = React.createElement;
    const useState = React.useState;
    const useEffect = React.useEffect;
    const useCallback = React.useCallback;
    const useRef = React.useRef;

    /** Package name; also the sidebar entry id and the main-panel key. */
    const PACKAGE_NAME = "dsh-obsidian-todos";
    const PANEL_ID = PACKAGE_NAME;
    /** Locale namespace owned by this plugin. */
    const NS = "obsidianTodos";
    /** Authenticated GET route mounted by the host half. */
    const ROUTE_PATH = "/api/dsh-obsidian-todos";
    /** Quadrant ids in display order. */
    const GROUPS = ["important-urgent", "important-not-urgent", "not-important-urgent", "not-important-not-urgent"];

    /* ------------------------------------------------------------------ */
    /* Dictionaries                                                        */
    /* ------------------------------------------------------------------ */

    const zh = {
      panelTitle: "Obsidian 待办",
      readOnly: "只读",
      subtitle: "来自本机 Obsidian 知识库的活跃任务",
      refresh: "刷新",
      refreshing: "读取中…",
      refreshAria: "重新读取待办笔记",
      retry: "重试",
      updatedAt: "读取于 {time}",
      loading: "正在读取待办…",
      loadingHint: "正在读取 50-待办/待办事项 下的任务笔记",
      errorTitle: "无法读取待办",
      errorTaskDirMissing: "找不到待办目录：{path}",
      errorConfigMissing: "尚未配置 Obsidian 库路径：请在 DSH 设置中为本插件填写 vaultRoot（本机 Obsidian 库的绝对路径）。",
      errorUnreadable: "待办目录暂时无法读取，请检查目录权限后重试。",
      errorGeneric: "读取待办时出现问题，请稍后重试。",
      summaryCountOne: "{n} 项活跃任务",
      summaryCountMany: "{n} 项活跃任务",
      summaryEmpty: "当前没有活跃任务",
      sourceLine: "来源：{folder}",
      warningsOne: "有 {n} 条笔记无法读取，已跳过。",
      warningsMany: "有 {n} 条笔记无法读取，已跳过。",
      emptyTitle: "暂无活跃任务",
      emptyHint: "50-待办/待办事项 目录下没有未关闭的任务笔记。",
      quadrantEmpty: "这个象限暂时没有任务",
      countAriaOne: "{n} 项",
      countAriaMany: "{n} 项",
      statusOpen: "待办",
      statusDoing: "进行中",
      statusMissing: "未填写状态",
      statusUnknown: "未知状态 · {status}",
      due: "计划完成",
      noDue: "未设定",
      related: "关联对象",
      noRelated: "未关联",
      nextStep: "下一步",
      noNextStep: "未填写下一步",
      footnote: "仅读取 · 每次打开或刷新时重新读取，不写回原笔记",
      groupImportantUrgent: "重要 · 紧急",
      hintImportantUrgent: "优先处理",
      groupImportantNotUrgent: "重要 · 不紧急",
      hintImportantNotUrgent: "安排计划",
      groupNotImportantUrgent: "不重要 · 紧急",
      hintNotImportantUrgent: "尽快处理或委托",
      groupNotImportantNotUrgent: "不重要 · 不紧急",
      hintNotImportantNotUrgent: "有余力再做"
    };

    const en = {
      panelTitle: "Obsidian todos",
      readOnly: "Read-only",
      subtitle: "Active tasks from your local Obsidian vault",
      refresh: "Refresh",
      refreshing: "Reading…",
      refreshAria: "Re-read the todo notes",
      retry: "Try again",
      updatedAt: "Read at {time}",
      loading: "Reading todos…",
      loadingHint: "Reading task notes under 50-待办/待办事项",
      errorTitle: "Couldn't read todos",
      errorTaskDirMissing: "Todo folder not found: {path}",
      errorConfigMissing: "No Obsidian vault is configured yet: set vaultRoot (the absolute path of your local vault) for this plugin in the DSH settings.",
      errorUnreadable: "The todo folder can't be read right now. Check its permissions and try again.",
      errorGeneric: "Something went wrong while reading todos. Please try again.",
      summaryCountOne: "{n} active task",
      summaryCountMany: "{n} active tasks",
      summaryEmpty: "No active tasks right now",
      sourceLine: "Source: {folder}",
      warningsOne: "Skipped {n} unreadable note.",
      warningsMany: "Skipped {n} unreadable notes.",
      emptyTitle: "No active tasks",
      emptyHint: "There are no open task notes in the 50-待办/待办事项 folder.",
      quadrantEmpty: "Nothing in this quadrant right now",
      countAriaOne: "{n} item",
      countAriaMany: "{n} items",
      statusOpen: "Open",
      statusDoing: "In progress",
      statusMissing: "No status",
      statusUnknown: "Unknown · {status}",
      due: "Due",
      noDue: "Not set",
      related: "Related to",
      noRelated: "Not linked",
      nextStep: "Next step",
      noNextStep: "No next step written",
      footnote: "Read-only · re-read on every open or refresh; notes are never modified",
      groupImportantUrgent: "Important · Urgent",
      hintImportantUrgent: "Do first",
      groupImportantNotUrgent: "Important · Not urgent",
      hintImportantNotUrgent: "Schedule it",
      groupNotImportantUrgent: "Not important · Urgent",
      hintNotImportantUrgent: "Handle or delegate soon",
      groupNotImportantNotUrgent: "Not important · Not urgent",
      hintNotImportantNotUrgent: "Do when there's room"
    };

    /* ------------------------------------------------------------------ */
    /* Pure helpers (also exported for tests)                              */
    /* ------------------------------------------------------------------ */

    /** Fill `{key}` placeholders in a localized template. */
    function fill(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (whole, key) =>
        values !== undefined && values !== null && Object.prototype.hasOwnProperty.call(values, key)
          ? String(values[key])
          : whole
      );
    }

    /** Pick a singular/plural template key from a count. */
    function plural(t, oneKey, manyKey, n) {
      return fill(t(n === 1 ? oneKey : manyKey), { n });
    }

    /** Mirror of the host's quadrant rule: only the literal value "high" counts as high. */
    function quadrantOf(importance, urgency) {
      const important = String(importance ?? "").trim() === "high";
      const urgent = String(urgency ?? "").trim() === "high";
      if (important && urgent) return "important-urgent";
      if (important) return "important-not-urgent";
      if (urgent) return "not-important-urgent";
      return "not-important-not-urgent";
    }

    /** Order tasks inside a quadrant: due dates first (earliest first), then title. */
    function compareTasks(a, b) {
      const dueA = typeof a?.dueAt === "string" ? a.dueAt.trim() : "";
      const dueB = typeof b?.dueAt === "string" ? b.dueAt.trim() : "";
      if (dueA !== "" && dueB !== "") {
        const byDue = dueA.localeCompare(dueB);
        if (byDue !== 0) return byDue;
      } else if (dueA !== dueB) {
        return dueA !== "" ? -1 : 1;
      }
      const titleA = String(a?.title ?? a?.id ?? "");
      const titleB = String(b?.title ?? b?.id ?? "");
      return titleA.localeCompare(titleB, "zh-Hans-CN");
    }

    /** Bucket tasks into the four quadrants, sorting each bucket. */
    function groupTasks(tasks) {
      const buckets = {};
      for (const group of GROUPS) buckets[group] = [];
      for (const task of Array.isArray(tasks) ? tasks : []) {
        if (task === null || typeof task !== "object") continue;
        const group = GROUPS.includes(task.group) ? task.group : quadrantOf(task.importance, task.urgency);
        buckets[group].push(task);
      }
      for (const group of GROUPS) buckets[group].sort(compareTasks);
      return buckets;
    }

    /** Status pill text and tone. */
    function statusDisplay(status, t) {
      const value = typeof status === "string" ? status.trim().toLowerCase() : "";
      if (value === "open") return { tone: "open", label: t("statusOpen") };
      if (value === "doing") return { tone: "doing", label: t("statusDoing") };
      if (value === "") return { tone: "unknown", label: t("statusMissing") };
      return { tone: "unknown", label: fill(t("statusUnknown"), { status: value }) };
    }

    /** Title, hint and accent token for one quadrant. */
    function groupMeta(group, t) {
      switch (group) {
        case "important-urgent":
          return { title: t("groupImportantUrgent"), hint: t("hintImportantUrgent"), accent: "var(--dot-error)" };
        case "important-not-urgent":
          return { title: t("groupImportantNotUrgent"), hint: t("hintImportantNotUrgent"), accent: "var(--dot-success)" };
        case "not-important-urgent":
          return { title: t("groupNotImportantUrgent"), hint: t("hintNotImportantUrgent"), accent: "var(--dot-warn)" };
        default:
          return { title: t("groupNotImportantNotUrgent"), hint: t("hintNotImportantNotUrgent"), accent: "var(--dot-idle)" };
      }
    }

    /** Localized message for a failed read. */
    function describeError(error, t) {
      const code = error !== null && typeof error === "object" ? error.code : undefined;
      if (code === "task_dir_missing") {
        return fill(t("errorTaskDirMissing"), { path: error.path || "" });
      }
      if (code === "config_missing") return t("errorConfigMissing");
      if (code === "source_unreadable") return t("errorUnreadable");
      return t("errorGeneric");
    }

    /** Format the server's read timestamp as local HH:MM:SS. */
    function formatReadTime(iso) {
      if (typeof iso !== "string" || iso === "") return "";
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return "";
      try {
        return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
      } catch {
        return "";
      }
    }

    /** GET the fresh snapshot from the host route (never cached). */
    async function fetchTodos(signal) {
      const response = await fetch(ROUTE_PATH, {
        method: "GET",
        headers: { accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin",
        signal
      });
      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (!response.ok || body === null || typeof body !== "object" || body.ok !== true) {
        const error = new Error(
          body !== null && typeof body === "object" && typeof body.error === "string" && body.error !== ""
            ? body.error
            : "HTTP " + response.status
        );
        error.code = body !== null && typeof body === "object" ? body.code : undefined;
        error.path = body !== null && typeof body === "object" ? body.path : undefined;
        error.status = response.status;
        throw error;
      }
      return body;
    }

    /* ------------------------------------------------------------------ */
    /* Icons (inline, currentColor, decorative)                            */
    /* ------------------------------------------------------------------ */

    function PanelIcon(props) {
      const size = typeof props?.size === "number" ? props.size : 18;
      const active = props?.active === true;
      return h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: active ? 2 : 1.7,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false",
          style: { display: "block", flex: "none", opacity: active ? 1 : 0.9 }
        },
        h("rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 4 }),
        h("path", { d: "M7.2 8.4l1.5 1.5 2.9-2.9" }),
        h("path", { d: "M13.4 8.3h3.4" }),
        h("path", { d: "M7.2 15.4l1.5 1.5 2.9-2.9" }),
        h("path", { d: "M13.4 15.3h3.4" })
      );
    }

    function RefreshIcon(props) {
      return h(
        "svg",
        {
          width: 14,
          height: 14,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.9,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false",
          className: props?.spinning === true ? "dot-spin-icon" : undefined
        },
        h("path", { d: "M20 12a8 8 0 1 1-2.34-5.66" }),
        h("path", { d: "M20 4v5h-5" })
      );
    }

    function CalendarIcon() {
      return h(
        "svg",
        {
          width: 13,
          height: 13,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false"
        },
        h("rect", { x: 3.5, y: 5, width: 17, height: 15.5, rx: 3 }),
        h("path", { d: "M8 3v4M16 3v4M3.5 10h17" })
      );
    }

    function LinkIcon() {
      return h(
        "svg",
        {
          width: 13,
          height: 13,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false"
        },
        h("path", { d: "M10 13.5a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.5 1.5" }),
        h("path", { d: "M14 10.5a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.5-1.5" })
      );
    }

    function LockIcon() {
      return h(
        "svg",
        {
          width: 12,
          height: 12,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false"
        },
        h("rect", { x: 5, y: 10.5, width: 14, height: 10, rx: 2.5 }),
        h("path", { d: "M8 10.5V8a4 4 0 0 1 8 0v2.5" })
      );
    }

    function AlertIcon(props) {
      const size = typeof props?.size === "number" ? props.size : 15;
      return h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false",
          style: { flex: "none", marginTop: "1px" }
        },
        h("path", { d: "M12 3.5 21.5 20h-19L12 3.5Z" }),
        h("path", { d: "M12 10v4.5" }),
        h("path", { d: "M12 17.2v.1" })
      );
    }

    function CheckCircleIcon() {
      return h(
        "svg",
        {
          width: 28,
          height: 28,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.7,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false"
        },
        h("circle", { cx: 12, cy: 12, r: 9 }),
        h("path", { d: "m8.2 12.3 2.6 2.6 5-5.4" })
      );
    }

    /* ------------------------------------------------------------------ */
    /* Components                                                          */
    /* ------------------------------------------------------------------ */

    function TaskCard(task, t) {
      const title = typeof task.title === "string" && task.title !== "" ? task.title : String(task.id ?? "");
      const status = statusDisplay(task.status, t);
      const hasDue = typeof task.dueAt === "string" && task.dueAt.trim() !== "";
      const relatedLabel = typeof task.relatedLabel === "string" ? task.relatedLabel.trim() : "";
      const hasRelated = relatedLabel !== "";
      const nextStep = typeof task.nextStep === "string" ? task.nextStep.trim() : "";

      return h(
        "article",
        { key: task.id, className: "dot-card", "data-status": status.tone },
        h(
          "div",
          { className: "dot-card-head" },
          h("h3", { className: "dot-card-title" }, title),
          h("span", { className: "dot-status", "data-tone": status.tone, title: status.tone === "unknown" ? status.label : undefined }, status.label)
        ),
        h(
          "div",
          { className: "dot-next" },
          h("span", { className: "dot-next-label" }, t("nextStep")),
          h("p", { className: nextStep !== "" ? "dot-next-text" : "dot-next-text dot-next-missing" }, nextStep !== "" ? nextStep : t("noNextStep"))
        ),
        h(
          "dl",
          { className: "dot-facts" },
          h(
            "div",
            { className: "dot-fact" },
            h("dt", null, h(CalendarIcon), t("due")),
            h("dd", { title: hasDue ? task.dueAt : undefined, "data-empty": hasDue ? undefined : "true" }, hasDue ? task.dueAt : t("noDue"))
          ),
          h(
            "div",
            { className: "dot-fact" },
            h("dt", null, h(LinkIcon), t("related")),
            h("dd", { title: hasRelated && typeof task.related === "string" ? task.related : undefined, "data-empty": hasRelated ? undefined : "true" }, hasRelated ? relatedLabel : t("noRelated"))
          )
        )
      );
    }

    function Quadrant(group, tasks, t) {
      const meta = groupMeta(group, t);
      const headingId = "dot-quadrant-" + group;
      return h(
        "section",
        {
          key: group,
          className: "dot-quadrant",
          "data-group": group,
          "aria-labelledby": headingId,
          style: { "--dot-accent": meta.accent }
        },
        h(
          "header",
          { className: "dot-quadrant-head" },
          h(
            "div",
            { className: "dot-quadrant-titles" },
            h("h2", { id: headingId, className: "dot-quadrant-title" }, h("span", { className: "dot-dot", "aria-hidden": "true" }), meta.title),
            h("p", { className: "dot-quadrant-hint" }, meta.hint)
          ),
          h("span", { className: "dot-count", "aria-label": plural(t, "countAriaOne", "countAriaMany", tasks.length) }, String(tasks.length))
        ),
        tasks.length === 0
          ? h("p", { className: "dot-quadrant-empty" }, t("quadrantEmpty"))
          : h("div", { className: "dot-cards" }, tasks.map((task) => TaskCard(task, t)))
      );
    }

    function LoadingView(t) {
      return h(
        "div",
        { className: "dot-state", role: "status", "aria-live": "polite" },
        h("span", { className: "dot-spinner", "aria-hidden": "true" }),
        h("p", { className: "dot-state-title" }, t("loading")),
        h("p", { className: "dot-state-hint" }, t("loadingHint"))
      );
    }

    function ErrorView(error, t, onRetry) {
      return h(
        "div",
        { className: "dot-state dot-error", role: "alert" },
        h("div", { className: "dot-error-icon", "aria-hidden": "true" }, h(AlertIcon, { size: 26 })),
        h("p", { className: "dot-state-title" }, t("errorTitle")),
        h("p", { className: "dot-error-msg" }, describeError(error, t)),
        h(
          "button",
          { type: "button", className: "dot-refresh dot-retry", onClick: onRetry },
          h(RefreshIcon, { spinning: false }),
          h("span", null, t("retry"))
        )
      );
    }

    function ResultsView(data, t, busy) {
      const tasks = Array.isArray(data.tasks) ? data.tasks : [];
      const warnings = Array.isArray(data.warnings) ? data.warnings.filter((item) => item !== null && typeof item === "object") : [];
      const buckets = groupTasks(tasks);
      const folder = typeof data.folder === "string" && data.folder !== "" ? data.folder : "50-待办/待办事项";
      const total = tasks.length;

      return h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "dot-summary" },
          h(
            "p",
            { className: "dot-summary-text", "aria-live": "polite" },
            total === 0 ? t("summaryEmpty") : plural(t, "summaryCountOne", "summaryCountMany", total)
          ),
          h("p", { className: "dot-summary-source", title: typeof data.vault === "string" ? data.vault : undefined }, fill(t("sourceLine"), { folder }))
        ),
        warnings.length > 0
          ? h(
              "div",
              { className: "dot-notice", role: "status" },
              h(AlertIcon, { size: 14 }),
              h("span", null, plural(t, "warningsOne", "warningsMany", warnings.length))
            )
          : null,
        total === 0
          ? h(
              "div",
              { className: "dot-empty" },
              h("div", { className: "dot-empty-icon", "aria-hidden": "true" }, h(CheckCircleIcon)),
              h("p", { className: "dot-empty-title" }, t("emptyTitle")),
              h("p", { className: "dot-empty-hint" }, t("emptyHint"))
            )
          : h(
              "div",
              { className: "dot-grid", "aria-busy": busy ? "true" : "false" },
              GROUPS.map((group) => Quadrant(group, buckets[group], t))
            ),
        h("p", { className: "dot-footnote" }, h(LockIcon), h("span", null, t("footnote")))
      );
    }

    function TodoPage(props) {
      const t = props.t;
      const [state, setState] = useState({ status: "loading", data: null, error: null });
      const requestRef = useRef(null);

      const load = useCallback(() => {
        if (requestRef.current !== null) requestRef.current.abort();
        const controller = new AbortController();
        requestRef.current = controller;
        setState((previous) => ({
          status: previous.data !== null ? "refreshing" : "loading",
          data: previous.data,
          error: null
        }));
        fetchTodos(controller.signal)
          .then((data) => {
            if (controller.signal.aborted) return;
            if (requestRef.current === controller) requestRef.current = null;
            setState({ status: "ready", data, error: null });
          })
          .catch((error) => {
            if (controller.signal.aborted || (error !== null && typeof error === "object" && error.name === "AbortError")) return;
            if (requestRef.current === controller) requestRef.current = null;
            setState({ status: "error", data: null, error });
          });
      }, []);

      useEffect(() => {
        load();
        return () => {
          if (requestRef.current !== null) {
            requestRef.current.abort();
            requestRef.current = null;
          }
        };
      }, [load]);

      const busy = state.status === "loading" || state.status === "refreshing";
      const data = state.data;
      const readTime = data !== null ? formatReadTime(data.readAt) : "";

      let body;
      if (state.status === "error") body = ErrorView(state.error, t, load);
      else if (data !== null) body = ResultsView(data, t, busy);
      else body = LoadingView(t);

      return h(
        "div",
        { "data-dsh-obsidian-todos": "", className: "dot-root" },
        h(
          "header",
          { className: "dot-header" },
          h(
            "div",
            { className: "dot-heading" },
            h(
              "div",
              { className: "dot-title-row" },
              h("span", { className: "dot-logo", "aria-hidden": "true" }, h(PanelIcon, { size: 20, active: true })),
              h("h1", { className: "dot-title" }, t("panelTitle")),
              h("span", { className: "dot-badge dot-readonly" }, t("readOnly"))
            ),
            h("p", { className: "dot-subtitle" }, t("subtitle"))
          ),
          h(
            "div",
            { className: "dot-actions" },
            readTime !== ""
              ? h("span", { className: "dot-updated", "aria-live": "polite" }, fill(t("updatedAt"), { time: readTime }))
              : null,
            h(
              "button",
              {
                type: "button",
                className: "dot-refresh",
                onClick: load,
                disabled: busy,
                title: t("refreshAria")
              },
              h(RefreshIcon, { spinning: busy }),
              h("span", null, busy ? t("refreshing") : t("refresh"))
            )
          )
        ),
        h("div", { className: "dot-body" }, body)
      );
    }

    /* ------------------------------------------------------------------ */
    /* Styles (scoped under the root data attribute; theme tokens only)    */
    /* ------------------------------------------------------------------ */

    const STYLE = [
      "[data-dsh-obsidian-todos]{--dot-bg:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.94));--dot-surface:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04));--dot-border:var(--dsw-alias-border-l1,rgba(0,0,0,.08));--dot-border-strong:var(--dsw-alias-border-l2,rgba(0,0,0,.18));--dot-text:var(--dsw-alias-label-primary,#1f2329);--dot-text-muted:var(--dsw-alias-label-secondary,rgba(0,0,0,.55));--dot-brand:var(--dsw-alias-brand-primary,#2c6ef2);--dot-success:var(--dsw-alias-state-success-primary,#15803d);--dot-error:var(--dsw-alias-state-error-primary,#d32029);--dot-warn:var(--dsw-alias-state-warn-primary,#d97706);--dot-idle:var(--dsw-alias-state-idle-primary,#8a8f98);display:flex;flex-direction:column;flex:1 1 auto;width:100%;height:100%;min-height:0;min-width:0;box-sizing:border-box;padding-top:var(--dsh-frame-top-clearance,0px);color:var(--dot-text);background:var(--dot-bg);font-size:13px;line-height:1.5;-webkit-font-smoothing:antialiased}",
      "[data-dsh-obsidian-todos] *,[data-dsh-obsidian-todos] *::before,[data-dsh-obsidian-todos] *::after{box-sizing:border-box}",
      "[data-dsh-obsidian-todos] .dot-header{flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 16px;padding:20px 28px 14px;border-bottom:1px solid var(--dot-border)}",
      "[data-dsh-obsidian-todos] .dot-heading{display:flex;flex-direction:column;gap:4px;min-width:0}",
      "[data-dsh-obsidian-todos] .dot-title-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}",
      "[data-dsh-obsidian-todos] .dot-logo{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:10px;color:var(--dot-brand);background:color-mix(in srgb,var(--dot-brand) 12%,transparent);border:1px solid color-mix(in srgb,var(--dot-brand) 22%,transparent)}",
      "[data-dsh-obsidian-todos] .dot-title{margin:0;font-size:19px;line-height:1.3;font-weight:600;letter-spacing:.01em}",
      "[data-dsh-obsidian-todos] .dot-badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;font-size:11px;font-weight:500;line-height:1;letter-spacing:.02em;white-space:nowrap}",
      "[data-dsh-obsidian-todos] .dot-readonly{color:var(--dot-text-muted);background:var(--dot-surface);border:1px solid var(--dot-border)}",
      "[data-dsh-obsidian-todos] .dot-subtitle{margin:0;font-size:12.5px;color:var(--dot-text-muted)}",
      "[data-dsh-obsidian-todos] .dot-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}",
      "[data-dsh-obsidian-todos] .dot-updated{font-size:12px;color:var(--dot-text-muted);font-variant-numeric:tabular-nums}",
      "[data-dsh-obsidian-todos] .dot-refresh{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border-radius:9px;border:1px solid var(--dot-border-strong);background:var(--dot-bg);color:var(--dot-text);font:inherit;font-size:12.5px;font-weight:500;line-height:1;cursor:pointer;transition:background .15s ease,border-color .15s ease}",
      "[data-dsh-obsidian-todos] .dot-refresh:hover:not(:disabled){background:var(--dot-surface);border-color:color-mix(in srgb,var(--dot-brand) 45%,var(--dot-border-strong))}",
      "[data-dsh-obsidian-todos] .dot-refresh:focus-visible{outline:2px solid var(--dot-brand);outline-offset:2px}",
      "[data-dsh-obsidian-todos] .dot-refresh:disabled{cursor:default;opacity:.72}",
      "[data-dsh-obsidian-todos] .dot-spin-icon{animation:dotObsidianSpin .9s linear infinite}",
      "[data-dsh-obsidian-todos] .dot-body{flex:1 1 auto;display:flex;flex-direction:column;gap:14px;min-height:0;overflow:auto;padding:18px 28px 28px}",
      "[data-dsh-obsidian-todos] .dot-summary{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 16px}",
      "[data-dsh-obsidian-todos] .dot-summary-text{margin:0;font-size:13px;font-weight:600}",
      "[data-dsh-obsidian-todos] .dot-summary-source{margin:0;font-size:12px;color:var(--dot-text-muted);overflow-wrap:anywhere}",
      "[data-dsh-obsidian-todos] .dot-notice{display:flex;align-items:flex-start;gap:6px;padding:8px 10px;border-radius:9px;font-size:12px;line-height:1.5;color:var(--dot-warn);background:color-mix(in srgb,var(--dot-warn) 10%,transparent);border:1px solid color-mix(in srgb,var(--dot-warn) 28%,transparent)}",
      "[data-dsh-obsidian-todos] .dot-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:stretch;min-width:0}",
      "[data-dsh-obsidian-todos] .dot-quadrant{display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px;border-radius:14px;border:1px solid color-mix(in srgb,var(--dot-accent) 22%,var(--dot-border));background:color-mix(in srgb,var(--dot-accent) 5%,var(--dot-bg))}",
      "[data-dsh-obsidian-todos] .dot-quadrant-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}",
      "[data-dsh-obsidian-todos] .dot-quadrant-titles{display:flex;flex-direction:column;gap:1px;min-width:0}",
      "[data-dsh-obsidian-todos] .dot-quadrant-title{display:flex;align-items:center;gap:7px;margin:0;font-size:13.5px;font-weight:600;line-height:1.5}",
      "[data-dsh-obsidian-todos] .dot-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dot-accent)}",
      "[data-dsh-obsidian-todos] .dot-quadrant-hint{margin:0;padding-left:15px;font-size:11.5px;line-height:1.45;color:var(--dot-text-muted)}",
      "[data-dsh-obsidian-todos] .dot-count{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:22px;padding:0 8px;border-radius:999px;font-size:12px;font-weight:600;line-height:1;font-variant-numeric:tabular-nums;color:var(--dot-text);background:color-mix(in srgb,var(--dot-accent) 14%,var(--dot-bg));border:1px solid color-mix(in srgb,var(--dot-accent) 26%,var(--dot-border))}",
      "[data-dsh-obsidian-todos] .dot-cards{display:flex;flex-direction:column;gap:10px;min-width:0}",
      "[data-dsh-obsidian-todos] .dot-card{display:flex;flex-direction:column;gap:9px;min-width:0;padding:12px 14px;border-radius:12px;border:1px solid var(--dot-border);background:var(--dot-bg)}",
      "[data-dsh-obsidian-todos] .dot-card:hover{border-color:var(--dot-border-strong)}",
      "[data-dsh-obsidian-todos] .dot-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;min-width:0}",
      "[data-dsh-obsidian-todos] .dot-card-title{margin:0;min-width:0;font-size:14px;font-weight:600;line-height:1.5;overflow-wrap:anywhere}",
      "[data-dsh-obsidian-todos] .dot-status{flex:none;display:inline-flex;align-items:center;height:22px;max-width:55%;padding:0 9px;border-radius:999px;font-size:11.5px;font-weight:500;line-height:1;white-space:nowrap;border:1px solid transparent;overflow:hidden;text-overflow:ellipsis}",
      "[data-dsh-obsidian-todos] .dot-status[data-tone=\"open\"]{color:var(--dot-text-muted);background:var(--dot-surface);border-color:var(--dot-border)}",
      "[data-dsh-obsidian-todos] .dot-status[data-tone=\"doing\"]{color:var(--dot-brand);background:color-mix(in srgb,var(--dot-brand) 12%,transparent);border-color:color-mix(in srgb,var(--dot-brand) 30%,transparent)}",
      "[data-dsh-obsidian-todos] .dot-status[data-tone=\"unknown\"]{color:var(--dot-warn);background:color-mix(in srgb,var(--dot-warn) 12%,transparent);border-color:color-mix(in srgb,var(--dot-warn) 32%,transparent)}",
      "[data-dsh-obsidian-todos] .dot-next{display:flex;flex-direction:column;gap:3px;padding:8px 10px 9px;border-radius:9px;background:var(--dot-surface);border-left:2px solid color-mix(in srgb,var(--dot-accent) 55%,transparent)}",
      "[data-dsh-obsidian-todos] .dot-next-label{font-size:11px;font-weight:600;line-height:1.4;letter-spacing:.04em;color:var(--dot-text-muted)}",
      "[data-dsh-obsidian-todos] .dot-next-text{margin:0;font-size:13px;line-height:1.6;white-space:pre-line;overflow-wrap:anywhere;color:var(--dot-text)}",
      "[data-dsh-obsidian-todos] .dot-next-missing{color:var(--dot-text-muted)}",
      "[data-dsh-obsidian-todos] .dot-facts{display:flex;flex-wrap:wrap;gap:4px 18px;margin:0}",
      "[data-dsh-obsidian-todos] .dot-fact{display:inline-flex;align-items:center;gap:6px;min-width:0;font-size:12px;line-height:1.5}",
      "[data-dsh-obsidian-todos] .dot-fact dt{display:inline-flex;align-items:center;gap:4px;margin:0;color:var(--dot-text-muted);white-space:nowrap}",
      "[data-dsh-obsidian-todos] .dot-fact dd{margin:0;min-width:0;color:var(--dot-text);overflow-wrap:anywhere}",
      "[data-dsh-obsidian-todos] .dot-fact dd[data-empty=\"true\"]{color:var(--dot-text-muted)}",
      "[data-dsh-obsidian-todos] .dot-fact svg{flex:none;opacity:.85}",
      "[data-dsh-obsidian-todos] .dot-quadrant-empty{margin:0;padding:16px 12px;border-radius:10px;border:1px dashed var(--dot-border-strong);font-size:12px;line-height:1.5;color:var(--dot-text-muted);text-align:center}",
      "[data-dsh-obsidian-todos] .dot-state{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:260px;padding:32px 16px;text-align:center}",
      "[data-dsh-obsidian-todos] .dot-state-title{margin:0;font-size:14px;font-weight:600;line-height:1.5}",
      "[data-dsh-obsidian-todos] .dot-state-hint{margin:0;font-size:12.5px;color:var(--dot-text-muted)}",
      "[data-dsh-obsidian-todos] .dot-spinner{width:22px;height:22px;margin-bottom:2px;border-radius:50%;border:2.5px solid color-mix(in srgb,var(--dot-brand) 22%,transparent);border-top-color:var(--dot-brand);animation:dotObsidianSpin .8s linear infinite}",
      "[data-dsh-obsidian-todos] .dot-error{flex:none;min-height:240px;border-radius:14px;border:1px solid color-mix(in srgb,var(--dot-error) 28%,var(--dot-border));background:color-mix(in srgb,var(--dot-error) 6%,var(--dot-bg))}",
      "[data-dsh-obsidian-todos] .dot-error-icon{display:inline-flex;color:var(--dot-error);margin-bottom:2px}",
      "[data-dsh-obsidian-todos] .dot-error-msg{margin:0 0 6px;max-width:520px;font-size:12.5px;line-height:1.6;color:var(--dot-text-muted);overflow-wrap:anywhere}",
      "[data-dsh-obsidian-todos] .dot-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:44px 16px;border-radius:14px;border:1px dashed var(--dot-border-strong);text-align:center}",
      "[data-dsh-obsidian-todos] .dot-empty-icon{display:inline-flex;color:var(--dot-brand);opacity:.85}",
      "[data-dsh-obsidian-todos] .dot-empty-title{margin:4px 0 0;font-size:14px;font-weight:600}",
      "[data-dsh-obsidian-todos] .dot-empty-hint{margin:0;max-width:420px;font-size:12.5px;line-height:1.6;color:var(--dot-text-muted)}",
      "[data-dsh-obsidian-todos] .dot-footnote{display:flex;align-items:center;justify-content:center;gap:5px;margin:2px 0 0;font-size:11.5px;line-height:1.5;color:var(--dot-text-muted);text-align:center}",
      "[data-dsh-obsidian-todos] .dot-footnote svg{flex:none;opacity:.85}",
      "@keyframes dotObsidianSpin{to{transform:rotate(360deg)}}",
      "@media (prefers-reduced-motion: reduce){[data-dsh-obsidian-todos] .dot-spinner,[data-dsh-obsidian-todos] .dot-spin-icon{animation:none}}",
      "@media (max-width: 900px){[data-dsh-obsidian-todos] .dot-header{padding:16px 16px 12px}[data-dsh-obsidian-todos] .dot-body{padding:14px 16px 22px}[data-dsh-obsidian-todos] .dot-grid{grid-template-columns:minmax(0,1fr)}}"
    ].join("\n");

    /**
     * Install the scoped stylesheet once; the returned disposer removes the
     * exact tag this call appended.
     */
    function installStyle() {
      if (typeof document === "undefined") return () => {};
      const tagId = "dsh-obsidian-todos/style.css";
      if (document.querySelector('style[data-plugin-css="' + tagId + '"]') !== null) return () => {};
      const tag = document.createElement("style");
      tag.dataset.plugin = "dsh-obsidian-todos";
      tag.dataset.pluginCss = tagId;
      tag.textContent = STYLE;
      document.head.appendChild(tag);
      return () => {
        if (tag.parentNode !== null) {
          tag.parentNode.removeChild(tag);
        }
      };
    }

    /* ------------------------------------------------------------------ */
    /* Client plugin entry                                                 */
    /* ------------------------------------------------------------------ */

    /** Browser-side services this half needs. */
    const inject = ["slots", "locale", "layout"];

    /**
     * Register the dictionaries, the sidebar entry, the main page, and the
     * safe panel-selection teardown.
     *
     * @param {object} ctx - client plugin context.
     */
    function apply(ctx) {
      const removeStyle = installStyle();
      ctx.effect(() => () => removeStyle(), "obsidian-todos: styles");

      const t = ctx.locale.bind(NS);
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "obsidian-todos: dictionaries");

      const layout = ctx.layout;

      ctx.slots.inject("main", () =>
        ctx.slots.register({ name: "main", key: PANEL_ID, locale: NS }, (props) =>
          h(TodoPage, { t: (props !== null && typeof props === "object" && typeof props.t === "function" ? props.t : t) })
        )
      );

      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          { name: "sidebar.panellist", id: PANEL_ID, order: 30, label: () => t("panelTitle"), locale: NS },
          (props) => h(PanelIcon, { size: props?.size, active: props?.active === true })
        )
      );

      // On unload the layout store already drops a panel whose main entry is
      // gone; additionally leave the panel ourselves, but only when it is the
      // active one, so another plugin's page is never reset.
      ctx.effect(() => () => {
        try {
          const info = layout !== null && typeof layout === "object" && layout.panelInfo !== null && typeof layout.panelInfo === "object" && typeof layout.panelInfo.getSnapshot === "function"
            ? layout.panelInfo.getSnapshot()
            : null;
          if (info !== null && info !== undefined && info.activePanelId === PANEL_ID && typeof layout.selectPanel === "function") {
            layout.selectPanel(null);
          }
        } catch {
          /* teardown must never throw */
        }
      }, "obsidian-todos: leave panel on unload");
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.PANEL_ID = PANEL_ID;
    exports.NS = NS;
    exports.ROUTE_PATH = ROUTE_PATH;
    exports.zh = zh;
    exports.en = en;
    exports.fill = fill;
    exports.quadrantOf = quadrantOf;
    exports.compareTasks = compareTasks;
    exports.groupTasks = groupTasks;
    exports.statusDisplay = statusDisplay;
    exports.groupMeta = groupMeta;
    exports.describeError = describeError;
    exports.formatReadTime = formatReadTime;
    exports.PanelIcon = PanelIcon;
    exports.TodoPage = TodoPage;
    exports.installStyle = installStyle;
    return module.exports;
  }
});
