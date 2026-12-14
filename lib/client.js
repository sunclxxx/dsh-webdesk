window.__ModuleLoader__.load({
  id: "dsh-webdesk",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const STYLE_ID = "dsh-webdesk-style";
    const API_BASE = "/dsh-webdesk/api";
    const PIXEL_ICON = API_BASE + "/icon.png";
    let authoritativeLocale = "";
    const localeListeners = new Set();

    function extractLocaleCode(snapshot) {
      if (!snapshot) return "";
      if (typeof snapshot === "string") return snapshot.trim();
      const candidate =
        snapshot.active ||
        snapshot.locale ||
        snapshot.language ||
        snapshot.lang ||
        "";
      return typeof candidate === "string" ? candidate.trim() : "";
    }

    function notifyLocaleListeners() {
      for (const fn of localeListeners) {
        try {
          fn();
        } catch {
          // ignore listener errors
        }
      }
    }

    function setAuthoritativeLocale(next) {
      const code = extractLocaleCode(next);
      if (!code || code === authoritativeLocale) return;
      authoritativeLocale = code;
      notifyLocaleListeners();
    }

    function isZhLocale() {
      const docLang =
        typeof document !== "undefined" && document.documentElement
          ? document.documentElement.lang
          : "";
      const navLang =
        typeof navigator !== "undefined" ? navigator.language : "";
      const lang = (authoritativeLocale || docLang || navLang || "zh").toLowerCase();
      return lang.startsWith("zh");
    }

    let lastSyncedThemeMode = null;

    function detectDshThemePreference() {
      if (typeof document !== "undefined") {
        const src =
          document.documentElement &&
          document.documentElement.dataset &&
          document.documentElement.dataset.dsThemeSource;
        if (src === "system" || src === "dark" || src === "light") return src;
      }
      return null;
    }

    function detectDshDark() {
      if (typeof document === "undefined" || !document.body) return true;
      if (document.body.hasAttribute("data-ds-dark-theme")) {
        const val = document.body.getAttribute("data-ds-dark-theme");
        return val !== "false" && val !== "0";
      }
      if (document.documentElement.classList.contains("dark")) return true;
      return Boolean(
        typeof window !== "undefined" &&
          window.matchMedia &&
          window.matchMedia("(prefers-color-scheme: dark)").matches
      );
    }

    function syncDshThemeToHost(modeOverride) {
      let mode = null;
      if (modeOverride === "dark" || modeOverride === "light" || modeOverride === "system") {
        mode = modeOverride;
      } else {
        mode = detectDshThemePreference();
      }
      const payload = mode ? { mode } : { resolvedDark: detectDshDark() };
      const cacheKey = mode || (payload.resolvedDark ? "resolved:dark" : "resolved:light");
      if (cacheKey === lastSyncedThemeMode) return;
      lastSyncedThemeMode = cacheKey;

      fetch(API_BASE + "/theme", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      }).catch(() => {
        lastSyncedThemeMode = null;
      });
    }

    function syncFromThemeSnapshot(snapshot) {
      if (!snapshot) return;
      if (snapshot.preference === "system") {
        syncDshThemeToHost("system");
        return;
      }
      const scheme = snapshot.active && snapshot.active.colorScheme;
      if (scheme === "dark" || scheme === "light") {
        syncDshThemeToHost(scheme);
      } else if (snapshot.preference === "dark" || snapshot.preference === "light") {
        syncDshThemeToHost(snapshot.preference);
      }
    }

    function ensureStyles() {
      if (typeof document === "undefined" || !document.head) return;
      if (document.getElementById(STYLE_ID)) return;
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = `
.dsh-webdesk-wrap {
  --dsh-webdesk-ink: var(--dsw-alias-label-primary, #111114);
  --dsh-webdesk-ink-inv: var(--dsw-alias-bg-layer-1, #ffffff);
  --dsh-webdesk-surface: var(--dsw-alias-bg-layer-3, #fafafa);
  --dsh-webdesk-surface-subtle: var(--dsw-alias-bg-layer-2, #f3f3f6);
  --dsh-webdesk-border: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.09));
  --dsh-webdesk-border-soft: var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  --dsh-webdesk-text: var(--dsw-alias-label-primary, #111114);
  --dsh-webdesk-muted: var(--dsw-alias-label-tertiary, #71717a);
  --dsh-webdesk-focus: var(--dsw-alias-brand-primary, #4d6bfe);
  --dsh-webdesk-error: var(--dsw-alias-state-error-primary, #ef4444);
  --dsh-webdesk-success: var(--dsw-alias-state-success-primary, #22c55e);
  --dsh-webdesk-warning: var(--dsw-alias-state-warning-primary, #f59e0b);
  --dsh-webdesk-radius-lg: var(--dsw-radius-lg, 12px);
  --dsh-webdesk-radius-md: var(--dsw-radius-md, 8px);
  --dsh-webdesk-switch-off: rgba(113, 113, 122, 0.28);
  --dsh-webdesk-switch-on: var(--dsw-alias-label-primary, #111114);
  --dsh-webdesk-thumb-on: var(--dsw-alias-bg-layer-1, #ffffff);
  --dsh-webdesk-btn-primary-bg: var(--dsw-alias-label-primary, #111114);
  --dsh-webdesk-btn-primary-fg: var(--dsw-alias-bg-layer-1, #ffffff);
  --dsh-webdesk-btn-primary-hover: #27272c;
  box-sizing: border-box;
  color: var(--dsh-webdesk-text);
  line-height: 1.45;
  overflow-wrap: anywhere;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
  width: 100%;
  max-width: 720px;
  padding-bottom: 28px;
}
.dsh-webdesk-manager { margin-inline: auto; }
.dsh-webdesk-wrap *, .dsh-webdesk-wrap *::before, .dsh-webdesk-wrap *::after { box-sizing: border-box; }
body[data-ds-dark-theme]:not([data-ds-dark-theme="false"]):not([data-ds-dark-theme="0"]) .dsh-webdesk-wrap {
  color-scheme: dark;
  --dsh-webdesk-ink: var(--dsw-alias-label-primary, #f4f4f6);
  --dsh-webdesk-ink-inv: var(--dsw-alias-bg-layer-1, #0d0d0f);
  --dsh-webdesk-surface: var(--dsw-alias-bg-layer-3, #1c1c1f);
  --dsh-webdesk-surface-subtle: var(--dsw-alias-bg-layer-2, #242427);
  --dsh-webdesk-border: var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.15));
  --dsh-webdesk-border-soft: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.09));
  --dsh-webdesk-text: var(--dsw-alias-label-primary, #f4f4f6);
  --dsh-webdesk-muted: var(--dsw-alias-label-tertiary, #b2b2ba);
  --dsh-webdesk-error: var(--dsw-alias-state-error-primary, #ff9595);
  --dsh-webdesk-switch-off: rgba(161, 161, 170, 0.24);
  --dsh-webdesk-switch-on: var(--dsw-alias-label-primary, #f4f4f6);
  --dsh-webdesk-thumb-on: var(--dsw-alias-bg-layer-1, #0d0d0f);
  --dsh-webdesk-btn-primary-bg: var(--dsw-alias-label-primary, #f4f4f6);
  --dsh-webdesk-btn-primary-fg: var(--dsw-alias-bg-layer-1, #0d0d0f);
  --dsh-webdesk-btn-primary-hover: #e2e2e8;
}
.dsh-webdesk-subtitle {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsh-webdesk-muted);
}
.dsh-webdesk-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid var(--dsh-webdesk-border);
  border-radius: var(--dsh-webdesk-radius-lg);
  background: var(--dsh-webdesk-surface);
}
.dsh-webdesk-status-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.dsh-webdesk-status-left > div { min-width: 0; }
.dsh-webdesk-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.dsh-webdesk-dot-on { background: var(--dsh-webdesk-success); }
.dsh-webdesk-dot-off { background: var(--dsh-webdesk-warning); }
.dsh-webdesk-status-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--dsh-webdesk-text);
}
.dsh-webdesk-status-sub {
  font-size: 12px;
  color: var(--dsh-webdesk-muted);
}
.dsh-webdesk-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  max-width: 100%;
  margin-inline-start: auto;
  gap: 8px;
}
.dsh-webdesk-btn {
  display: inline-flex;
  flex: none;
  white-space: nowrap;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 12px;
  border-radius: var(--dsh-webdesk-radius-md);
  border: 1px solid var(--dsh-webdesk-border);
  background: transparent;
  color: var(--dsh-webdesk-text);
  font: inherit;
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
}
.dsh-webdesk-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
}
.dsh-webdesk-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.dsh-webdesk-btn:focus-visible,
.dsh-webdesk-search:focus-visible,
.dsh-webdesk-switch:focus-visible,
.dsh-webdesk-seg-btn:focus-visible,
.dsh-webdesk-notice-close:focus-visible {
  outline: 2px solid var(--dsh-webdesk-focus);
  outline-offset: 2px;
}
.dsh-webdesk-search:focus-visible { outline-offset: -2px; }
.dsh-webdesk-btn:active:not(:disabled),
.dsh-webdesk-switch:active:not(:disabled),
.dsh-webdesk-seg-btn:active:not(:disabled) { opacity: 0.72; }
.dsh-webdesk-btn-primary {
  background: var(--dsh-webdesk-btn-primary-bg);
  border-color: var(--dsh-webdesk-btn-primary-bg);
  color: var(--dsh-webdesk-btn-primary-fg);
}
.dsh-webdesk-btn-primary:hover:not(:disabled) {
  background: var(--dsh-webdesk-btn-primary-hover);
  border-color: var(--dsh-webdesk-btn-primary-hover);
}
.dsh-webdesk-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dsh-webdesk-group-label {
  padding: 0 2px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--dsh-webdesk-muted);
}
.dsh-webdesk-card {
  display: flex;
  container-type: inline-size;
  flex-direction: column;
  border: 1px solid var(--dsh-webdesk-border);
  border-radius: var(--dsh-webdesk-radius-lg);
  background: var(--dsh-webdesk-surface);
  overflow: hidden;
}
.dsh-webdesk-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 13px 16px;
  border-bottom: 1px solid var(--dsh-webdesk-border-soft);
}
.dsh-webdesk-row:last-child {
  border-bottom: none;
}
.dsh-webdesk-row-wrap {
  flex-wrap: wrap;
  row-gap: 10px;
}
.dsh-webdesk-row-wrap .dsh-webdesk-row-info { flex: 1 1 132px; }
.dsh-webdesk-row-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.dsh-webdesk-row-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--dsh-webdesk-text);
}
.dsh-webdesk-row-desc {
  font-size: 12px;
  line-height: 17px;
  color: var(--dsh-webdesk-muted);
}
.dsh-webdesk-card.dsh-webdesk-display {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  gap: 1px;
  background: var(--dsh-webdesk-border-soft);
}
.dsh-webdesk-display .dsh-webdesk-row {
  padding: 11px 14px;
  background: var(--dsh-webdesk-surface);
  border-bottom: 0;
}
.dsh-webdesk-display .dsh-webdesk-row:last-child:nth-child(odd) { grid-column: 1 / -1; }
.dsh-webdesk-search {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  font-size: 13px;
  color: var(--dsh-webdesk-text);
  background: var(--dsh-webdesk-surface-subtle);
  border: 0;
  border-bottom: 1px solid var(--dsh-webdesk-border);
  padding: 12px 16px;
  outline-offset: -2px;
}
.dsh-webdesk-pins { max-height: clamp(180px, 42vh, 420px); overflow-y: auto; }
.dsh-webdesk-choices { max-height: 270px; overflow-y: auto; }
.dsh-webdesk-choices .dsh-webdesk-row { padding-block: 9px; }
select.dsh-webdesk-btn {
  display: block;
  min-width: 0;
  padding-inline: 9px;
  text-overflow: ellipsis;
}
.dsh-webdesk-actions select { max-width: min(100%, 170px); }
.dsh-webdesk-actions .dsh-webdesk-move { padding: 0; width: 30px; }
.dsh-webdesk-btn option { color: var(--dsh-webdesk-text); background: var(--dsh-webdesk-surface); }
.dsh-webdesk-switch {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  border-radius: 999px;
  border: none;
  padding: 0;
  cursor: pointer;
  background: var(--dsh-webdesk-switch-off);
  transition: background 0.16s ease, opacity 0.16s ease;
}
.dsh-webdesk-switch[data-checked="true"] {
  background: var(--dsh-webdesk-switch-on);
}
.dsh-webdesk-switch:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.dsh-webdesk-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #ffffff;
  transition: transform 0.16s ease, background 0.16s ease;
}
.dsh-webdesk-switch[data-checked="true"] .dsh-webdesk-switch-thumb {
  transform: translateX(16px);
  background: var(--dsh-webdesk-thumb-on);
}
.dsh-webdesk-segmented {
  display: inline-flex;
  align-items: center;
  flex: none;
  max-width: 100%;
  gap: 2px;
  padding: 2px;
  border-radius: var(--dsh-webdesk-radius-md);
  border: 1px solid var(--dsh-webdesk-border);
  background: var(--dsh-webdesk-surface-subtle);
}
.dsh-webdesk-seg-btn {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsh-webdesk-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, opacity 0.14s ease;
}
.dsh-webdesk-seg-btn:hover:not(:disabled):not([aria-checked="true"]) {
  color: var(--dsh-webdesk-text);
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
}
.dsh-webdesk-seg-btn[aria-checked="true"] {
  background: var(--dsh-webdesk-btn-primary-bg);
  color: var(--dsh-webdesk-btn-primary-fg);
}
.dsh-webdesk-seg-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
@container (max-width: 280px) {
  .dsh-webdesk-seg-btn { padding-inline: 5px; }
}
.dsh-webdesk-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: var(--dsh-webdesk-radius-md);
  font-size: 12px;
  line-height: 18px;
  border: 1px solid var(--dsh-webdesk-border);
  background: var(--dsh-webdesk-surface-subtle);
  color: var(--dsh-webdesk-text);
}
.dsh-webdesk-notice-err {
  border-color: color-mix(in srgb, var(--dsh-webdesk-error) 35%, transparent);
  color: var(--dsh-webdesk-error);
}
.dsh-webdesk-notice-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 4px;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  opacity: 0.7;
  flex: none;
}
.dsh-webdesk-notice-close:hover {
  opacity: 1;
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
}
@media (prefers-reduced-motion: reduce) {
  .dsh-webdesk-btn,
  .dsh-webdesk-switch,
  .dsh-webdesk-switch-thumb,
  .dsh-webdesk-seg-btn {
    transition: none !important;
  }
}
`;
      document.head.appendChild(style);
    }

    async function apiRequest(path, method = "GET", body) {
      const res = await fetch(API_BASE + path, {
        method,
        credentials: "same-origin",
        headers: body !== undefined ? { "content-type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
      if (!res.ok || !data.ok) {
        const error = new Error(data.error || `Request failed (${res.status})`);
        if (res.status === 409 && data.error === "stale-pins") error.pins = data;
        throw error;
      }
      return data;
    }

    function ToggleSwitch({ checked, disabled, label, onChange }) {
      return h(
        "button",
        {
          type: "button",
          role: "switch",
          "aria-checked": String(Boolean(checked)),
          "aria-label": label || undefined,
          "data-checked": String(Boolean(checked)),
          className: "dsh-webdesk-switch",
          disabled: Boolean(disabled),
          onClick: () => !disabled && onChange(!checked)
        },
        h("span", { className: "dsh-webdesk-switch-thumb", "aria-hidden": "true" })
      );
    }

    function SegmentedControl({ value, options, disabled, label, onChange }) {
      const handleKeyDown = (idx, e) => {
        if (disabled || !e || !options.length) return;
        let nextIdx = -1;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          nextIdx = (idx + 1) % options.length;
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          nextIdx = (idx - 1 + options.length) % options.length;
        } else if (e.key === "Home") {
          nextIdx = 0;
        } else if (e.key === "End") {
          nextIdx = options.length - 1;
        }
        if (nextIdx >= 0) {
          if (typeof e.preventDefault === "function") e.preventDefault();
          const nextEl = e.currentTarget?.parentElement?.querySelectorAll?.('[role="radio"]')?.[nextIdx];
          if (nextEl && typeof nextEl.focus === "function") nextEl.focus();
          const nextOpt = options[nextIdx];
          if (nextOpt && nextOpt.value !== value) onChange(nextOpt.value);
        }
      };

      return h(
        "div",
        {
          role: "radiogroup",
          "aria-label": label || undefined,
          className: "dsh-webdesk-segmented"
        },
        options.map((opt, idx) => {
          const active = opt.value === value;
          return h(
            "button",
            {
              key: opt.value,
              type: "button",
              role: "radio",
              "aria-checked": String(active),
              "data-value": opt.value,
              tabIndex: active ? 0 : -1,
              className: "dsh-webdesk-seg-btn",
              disabled: Boolean(disabled),
              onClick: () => !disabled && !active && onChange(opt.value),
              onKeyDown: (e) => handleKeyDown(idx, e)
            },
            opt.label
          );
        })
      );
    }

    function SettingRow({ title, desc, control, wrap }) {
      return h(
        "div",
        { className: wrap ? "dsh-webdesk-row dsh-webdesk-row-wrap" : "dsh-webdesk-row" },
        h(
          "div",
          { className: "dsh-webdesk-row-info" },
          h("div", { className: "dsh-webdesk-row-title" }, title),
          desc ? h("div", { className: "dsh-webdesk-row-desc" }, desc) : null
        ),
        control
      );
    }

    function NavIcon({ size = 16 }) {
      // Keep the pixel whale's outline thick enough for the 16px settings menu.
      return h("svg", {
        width: size, height: size, viewBox: "1 0 23 23",
        fill: "currentColor", stroke: "none", shapeRendering: "crispEdges",
        "aria-hidden": true, focusable: "false"
      }, h("path", {
        fillRule: "evenodd",
        d: "M16 6h1v1h1v1h1v1h2V8h2V7h1v3h-2v1h-1v1h-1v1h-1v2h2v2h-3v-1h-1v1h-2v1" +
           "H5v-1H3v-1H2v-1H1v-5h1V9h2V8h7V7h3v2h-2v1h2v1h1v1h2v-1h1v-1h-1V9h-1Z" +
           "M5 10h4v1h1v1h1v1h1v1h1v1h1v1h-1v1h-1v-1h-1v-1h-1v-1H9v2H8v1H6v-1H4v-1H3v-4h2Z" +
           "M14 13h2v1h-2Z"
      }));
    }

    // Only replace page icons while the plugin is loaded. Preserve the host's theme media queries.
    function usePageIcons() {
      const links = document.head?.querySelectorAll?.('link[rel~="icon"], link[rel="apple-touch-icon"]') || [];
      const original = Array.from(links, link => [link, link.getAttribute("href"), link.getAttribute("type")]);
      for (const [link] of original) {
        link.setAttribute("type", "image/png");
        link.setAttribute("href", PIXEL_ICON);
      }
      return () => {
        for (const [link, href, type] of original) {
          if (link.getAttribute("href") !== PIXEL_ICON) continue;
          if (type == null) link.removeAttribute("type");
          else link.setAttribute("type", type);
          if (href == null) link.removeAttribute("href");
          else link.setAttribute("href", href);
        }
      };
    }

    function TrayDisplay({ settings, update, zh }) {
      const options = [
        ["trayShowStatus", "服务与窗口状态", "Service and window status"],
        ["trayShowTasks", "运行任务统计", "Task counts"],
        ["trayShowWaiting", "待处理数量", "Pending count"],
        ["trayShowList", "任务与审批列表", "Tasks and approvals"],
        ["trayShowMemory", "内存总量", "Total memory"],
        ["trayShowProcesses", "进程内存明细", "Memory by process"],
        ["trayShowPlugins", "插件栏", "Plugins menu"]
      ];
      return h("div", { className: "dsh-webdesk-group" },
        h("div", { className: "dsh-webdesk-group-label" }, zh ? "托盘显示" : "Tray visibility"),
        h("div", { className: "dsh-webdesk-card dsh-webdesk-display" },
          ...options.map(([key, cn, en]) => {
            const label = zh ? cn : en;
            return h(SettingRow, { key, title: label, control: h(ToggleSwitch, {
              label, checked: settings[key] !== false, onChange: checked => update({ [key]: checked })
            }) });
          })),
        h("div", { className: "dsh-webdesk-row-desc" }, zh
          ? "底部操作始终保留。隐藏任务或审批不会关闭提醒。"
          : "Footer actions always stay visible. Hiding tasks or approvals keeps notifications on."));
    }

    function trayShortcuts({ ctx, zh, settings, update, choosing, setChoosing, search, setSearch,
      forms, targets, retryForms, standalone, savingPins }) {
      const pinned = settings.trayPlugins?.filter(pin => pin?.page) ?? [];
      const pages = choosing ? registeredPages(ctx) : new Map();
      const byName = new Map((forms || []).map(form => [form.ns, form.fields]));
      const bundles = targets?.bundles || [];
      const groups = zh
        ? { section: "设置页", tab: "插件标签页", item: "设置项", form: "快捷表单",
            plugin: "内置插件", bundle: "插件包配置", row: "插件配置", group: "分组设置项" }
        : { section: "Section", tab: "Plugin tab", item: "Preference", form: "Quick form",
            plugin: "Built-in plugin", bundle: "Bundle settings", row: "Plugin settings", group: "Grouped preference" };
      const nameOf = key => key.slice(key.indexOf(":") + 1);
      const describe = (key, label) => {
        const id = nameOf(key);
        const group = groups[key.split(":")[0]];
        return id === label ? group : group + " · " + id;
      };
      const pageNames = new Set([...pages.values()].map(page => page.formId || nameOf(page.key)));
      for (const ns of byName.keys()) {
        if (!pageNames.has(ns)) pages.set("form:" + ns, { key: "form:" + ns, label: ns });
      }
      const query = search.trim().toLowerCase();
      const available = [...pages.values()].filter(page => !pinned.some(pin => pin.page === page.key)
        && (page.label + " " + page.key).toLowerCase().includes(query));
      const save = trayPlugins => update({ trayPlugins }, settings.trayRevision);
      const button = (text, label, onClick, disabled = false) => h("button", {
        type: "button", className: "dsh-webdesk-btn" + (typeof text === "string" ? "" : " dsh-webdesk-move"),
        title: label, "aria-label": label,
        disabled: disabled || savingPins, onClick
      }, text);
      const chevron = up => h("svg", { width: 14, height: 14, viewBox: "0 0 16 16",
        fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round",
        strokeLinejoin: "round", "aria-hidden": true, focusable: "false"
      }, h("path", { d: up ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4" }));
      const move = (from, to) => {
        const next = [...pinned];
        next.splice(to, 0, ...next.splice(from, 1));
        return save(next);
      };
      return h("div", { className: "dsh-webdesk-group" },
        h("div", { className: "dsh-webdesk-group-label" }, zh ? "托盘快捷插件" : "Tray shortcuts"),
        h("div", { className: "dsh-webdesk-card", "aria-busy": savingPins },
          h(SettingRow, {
            title: savingPins ? (zh ? "正在保存…" : "Saving…") :
              (zh ? "已固定 " : "Pinned · ") + pinned.length + (zh ? " 项" : ""),
            desc: settings.trayShowPlugins === false
              ? (zh ? "插件栏已隐藏，固定的项目会保留。" : "The menu is hidden. Your pins are saved.")
              : (zh ? "齿轮打开设置，滑块启停整个插件包。未匹配时可手动选择对应的插件包。" :
                "The gear opens settings. The switch controls the whole DSH bundle. Select a bundle if needed."),
            control: standalone ? null : h("button", {
              type: "button", className: "dsh-webdesk-btn", "aria-expanded": choosing,
              onClick: () => { setSearch(""); setChoosing(!choosing); }
            }, choosing ? (zh ? "完成" : "Done") : (zh ? "管理插件" : "Manage"))
          }),
          pinned.length ? h("div", { className: "dsh-webdesk-pins" }, ...pinned.map((pin, i) => {
            const label = pages.get(pin.page)?.label || pin.label;
            const match = targets?.matches?.find(row => row.page === pin.page);
            const auto = match?.bundle;
            const selected = pin.bundle || auto;
            const linked = selected && bundles.includes(selected);
            const missing = choosing && Array.isArray(forms) && !pages.has(pin.page) &&
              !(pin.page.startsWith("form:") && byName.has(nameOf(pin.page)));
            return h(SettingRow, {
              key: pin.page, title: label, wrap: true,
              desc: missing ? (zh ? "设置页暂不可用，固定项已保留" : "Page unavailable. Your pin is saved.") :
                (choosing && linked ? (zh ? "插件包 · " : "Bundle · ") + selected : describe(pin.page, label)),
              control: choosing ? h("div", { className: "dsh-webdesk-actions" },
                h("select", {
                  className: "dsh-webdesk-btn", "aria-label": (zh ? "启停插件包 · " : "Managed bundle · ") + label,
                  disabled: savingPins || !bundles.length,
                  title: selected || (zh ? "选择对应的 DSH 插件包" : "Choose a DSH bundle"),
                  value: pin.bundle || "", onChange: e => {
                    const next = { page: pin.page, label };
                    if (e.target.value) next.bundle = e.target.value;
                    return save(pinned.map(p => p === pin ? next : p));
                  }
                }, h("option", { value: "" }, targets == null ? (zh ? "加载中…" : "Loading…") :
                  !bundles.length ? (zh ? "无可用插件包" : "Unavailable") :
                  match && !auto ? (zh ? "选择插件包" : "Select bundle") : (zh ? "自动匹配" : "Automatic")),
                pin.bundle && !linked
                  ? h("option", { value: pin.bundle, disabled: true }, pin.bundle + (zh ? "（不可用）" : " (unavailable)")) : null,
                ...bundles.map(name => h("option", { key: name, value: name }, name))),
                pinned.length > 1 ? button(chevron(true), (zh ? "上移 " : "Move up ") + label, () => move(i, i - 1), i === 0) : null,
                pinned.length > 1 ? button(chevron(false), (zh ? "下移 " : "Move down ") + label, () => move(i, i + 1), i === pinned.length - 1) : null,
                button(zh ? "移除" : "Remove", (zh ? "移除 " : "Remove ") + label, () => save(pinned.filter(p => p !== pin)))
              ) : null
            });
          })) : null
        ),
        choosing ? h("div", { className: "dsh-webdesk-card" },
          h("input", { className: "dsh-webdesk-search", type: "search", value: search,
            placeholder: zh ? "搜索插件名称或标识" : "Find a name or ID",
            "aria-label": zh ? "搜索插件" : "Search plugins", onChange: e => setSearch(e.target.value) }),
          targets === false ? h("div", { className: "dsh-webdesk-notice dsh-webdesk-notice-err", role: "alert" },
            zh ? "插件包加载失败。" : "Failed to load bundles.",
            button(zh ? "重试" : "Retry", zh ? "重新加载插件包" : "Reload bundles", retryForms)) : null,
          forms === false ? h("div", { className: "dsh-webdesk-notice dsh-webdesk-notice-err", role: "alert" },
            zh ? "快捷表单加载失败，仍可使用独立设置页。" : "Quick forms failed to load. Settings pages are still available.",
            button(zh ? "重试" : "Retry", zh ? "重新加载快捷表单" : "Reload quick forms", retryForms)) : null,
          h("div", { className: "dsh-webdesk-choices", "aria-busy": forms == null },
            available.length ? available.map(page => h(SettingRow, {
              key: page.key, title: page.label, desc: describe(page.key, page.label),
              control: button(zh ? "固定" : "Pin", (zh ? "固定 " : "Pin ") + page.label,
                () => save([...pinned, { page: page.key, label: page.label }]), pinned.length >= 64)
            })) : h(SettingRow, { title: forms == null ? (zh ? "正在加载插件…" : "Loading plugins…") :
              query ? (zh ? "没有匹配的插件" : "No matches") :
              (zh ? "暂无可添加的项目" : "No more entries available") }))) : null
      );
    }

    function DshWebDeskSettingsSection(ctx, standalone = false) {
      const [, refreshPage] = useState(0);
      const [choosingPages, setChoosingPages] = useState(standalone);
      const [search, setSearch] = useState("");
      const [forms, setForms] = useState(null);
      const [targets, setTargets] = useState(null);
      const [attempt, setAttempt] = useState(0);
      useEffect(() => {
        if (!choosingPages) { setForms(null); return; }
        let active = true;
        setForms(null);
        apiRequest("/tray-options").then(data => {
          if (active) setForms(data.forms || []);
        }).catch(() => { if (active) setForms(false); });
        return () => { active = false; };
      }, [choosingPages, attempt]);
      useEffect(() => {
        if (!choosingPages || !ctx.slots.subscribe) return;
        return watchPages(ctx, () => refreshPage(t => t + 1));
      }, [choosingPages]);
      const zh = isZhLocale();
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [settings, setSettings] = useState(null);
      const [runtime, setRuntime] = useState(null);
      const [feedback, setFeedback] = useState(null);
      const flashTimerRef = useRef(null);
      const [savingPins, setSavingPins] = useState(false);
      const saved = useRef({});
      const pending = useRef({});
      const queue = useRef(Promise.resolve());

      // Ask DSH only for saved pins. Reordering or changing a manual selection
      // leaves the automatic matches intact.
      const targetPages = choosingPages && settings
        ? (saved.current.trayPlugins || []).map(pin => pin.page).sort().join("\n") : "";
      useEffect(() => {
        setTargets(null);
        if (!targetPages) return;
        let active = true;
        apiRequest("/tray-targets").then(data => {
          if (active) setTargets(data);
        }).catch(() => { if (active) setTargets(false); });
        return () => { active = false; };
      }, [targetPages, attempt]);

      useEffect(() => {
        const onLocaleChange = () => refreshPage((t) => t + 1);
        localeListeners.add(onLocaleChange);
        return () => {
          localeListeners.delete(onLocaleChange);
        };
      }, []);

      const flash = useCallback((text, isError = false) => {
        setFeedback({ text, isError });
        if (flashTimerRef.current) {
          clearTimeout(flashTimerRef.current);
          flashTimerRef.current = null;
        }
        if (!isError) {
          flashTimerRef.current = setTimeout(() => {
            setFeedback(null);
            flashTimerRef.current = null;
          }, 3500);
        }
      }, []);

      const dismissFeedback = useCallback(() => {
        if (flashTimerRef.current) {
          clearTimeout(flashTimerRef.current);
          flashTimerRef.current = null;
        }
        setFeedback(null);
      }, []);

      useEffect(() => () => {
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      }, []);

      const refresh = useCallback(async () => {
        setLoading(true);
        try {
          // The standalone manager doesn't need a PowerShell shortcut lookup.
          const data = await apiRequest(standalone ? "/tray-pins" : "/state");
          saved.current = { ...data.settings, trayRevision: data.trayRevision };
          setSettings({ ...saved.current });
          setRuntime(standalone ? {} : data.runtime);
          dismissFeedback();
        } catch (err) {
          flash(err.message, true);
        } finally {
          setLoading(false);
        }
      }, [flash, dismissFeedback, standalone]);

      useEffect(() => {
        ensureStyles();
        refresh();
      }, [refresh]);

      // Keep rapid edits in click order, including on disk. A failed final edit
      // must fall back to a confirmed value, never to another optimistic edit.
      const updateSetting = useCallback((patch, revision) => {
        const pins = "trayPlugins" in patch;
        if (pins && pending.current.trayPlugins) return;
        if (pins) setSavingPins(true);
        const keys = Object.keys(patch);
        for (const key of keys) pending.current[key] = patch;
        setSettings(cur => ({ ...cur, ...patch }));
        const commit = async () => {
          let message;
          try {
            const data = await apiRequest("/settings", "POST", pins ? { ...patch, trayRevision: revision } : patch);
            for (const key of keys) saved.current[key] = data.settings[key];
            if (pins) saved.current.trayRevision = data.trayRevision;
          } catch (err) {
            if (pins && err.pins) {
              saved.current.trayPlugins = err.pins.settings.trayPlugins;
              saved.current.trayRevision = err.pins.trayRevision;
              message = zh ? "固定列表已在其他窗口更改，已刷新。请核对后重试。"
                : "Pins changed in another window. Review the refreshed list and try again.";
            } else message = err.message;
          }
          const confirmed = {};
          for (const key of keys) {
            if (pending.current[key] !== patch) continue;
            delete pending.current[key];
            confirmed[key] = saved.current[key];
          }
          if (pins) {
            confirmed.trayRevision = saved.current.trayRevision;
            setSavingPins(false);
          }
          if (!Object.keys(confirmed).length) return;
          setSettings(cur => ({ ...cur, ...confirmed }));
          flash(message || (zh ? "已保存并实时生效" : "Saved and synced"), !!message);
        };
        queue.current = queue.current.then(commit, commit);
        return queue.current;
      }, [flash, zh]);

      const toggleShortcut = useCallback(
        async (target, enabled) => {
          setBusy(true);
          try {
            const data = await apiRequest("/shortcut", "POST", { target, enabled });
            setRuntime((r) => (r ? { ...r, ...data.runtime, shortcuts: data.shortcuts } : r));
            flash(
              enabled
                ? zh ? "快捷方式已启用" : "Shortcut enabled"
                : zh ? "快捷方式已移除" : "Shortcut removed"
            );
          } catch (err) {
            flash(err.message, true);
          } finally {
            setBusy(false);
          }
        },
        [flash, zh]
      );

      const triggerTestNotify = useCallback(
        async (kind) => {
          setBusy(true);
          try {
            const data = await apiRequest("/test-notify", "POST", { kind });
            flash(data.message, !data.delivered);
          } catch (err) {
            flash(err.message, true);
          } finally {
            setBusy(false);
          }
        },
        [flash]
      );

      const runAction = useCallback(
        async (action, okMsg) => {
          setBusy(true);
          try {
            const data = await apiRequest("/action", "POST", { action });
            if (action === "launch-tray" && data.connected) {
              setRuntime(r => ({ ...r, isManagedByTray: true, attached: true }));
              flash(zh ? "DSH WebDesk 已连接，请保留原终端" : "DSH WebDesk is connected. Keep this terminal open.");
            } else if (action === "launch-tray" && data.connected === false) {
              flash(zh ? "尚未连接当前服务，请检查托盘是否已连接其他端口。" : "Not connected yet. Check whether WebDesk is using another port.", true);
            } else if (data.delivered === false) {
              flash(zh ? "请先从开始菜单以托盘版启动" : "Launch via DSH WebDesk first", true);
            } else {
              flash(okMsg);
            }
          } catch (err) {
            flash(err.message, true);
          } finally {
            setBusy(false);
          }
        },
        [flash, zh]
      );

      if (loading) {
        return h(
          "div",
          { className: "dsh-webdesk-wrap" },
          h("p", { className: "dsh-webdesk-subtitle" }, zh ? "加载中..." : "Loading...")
        );
      }

      if (!settings || !runtime) {
        return h(
          "div",
          { className: "dsh-webdesk-wrap" },
          h(
            "div",
            {
              role: "alert",
              "aria-live": "polite",
              className: "dsh-webdesk-notice dsh-webdesk-notice-err"
            },
            h(
              "span",
              null,
              feedback?.text || (zh ? "无法加载 DSH WebDesk 状态" : "Failed to load DSH WebDesk status")
            ),
            h(
              "button",
              {
                type: "button",
                className: "dsh-webdesk-btn",
                onClick: refresh
              },
              zh ? "重试" : "Retry"
            )
          )
        );
      }

      const shortcuts = trayShortcuts({ ctx, zh, settings, update: updateSetting, choosing: choosingPages,
        setChoosing: setChoosingPages, search, setSearch, forms, targets, standalone, savingPins,
        retryForms: () => setAttempt(n => n + 1) });
      if (standalone) return h("div", { className: "dsh-webdesk-wrap dsh-webdesk-manager" },
        feedback ? h("div", { role: feedback.isError ? "alert" : "status",
          className: "dsh-webdesk-notice" + (feedback.isError ? " dsh-webdesk-notice-err" : "") }, feedback.text) : null,
        shortcuts);
      const isWin = runtime.supported;
      const inTray = runtime.isManagedByTray;
      const startupEnabled = Boolean(runtime.shortcuts?.startup);
      const silentStartMode =
        settings.silentStart === "always" ||
        settings.silentStart === "off" ||
        settings.silentStart === "startup"
          ? settings.silentStart
          : "startup";
      const silentStartOptions = [
        { value: "startup", label: zh ? "仅开机时" : "On startup" },
        { value: "always", label: zh ? "任何时候" : "Always" },
        { value: "off", label: zh ? "关闭" : "Off" }
      ];
      const silentStartDesc =
        silentStartMode === "always"
          ? zh
            ? "开机自启与手动首次启动时仅显示托盘图标，双击托盘或再次启动可打开窗口。"
            : "Start both login and manual cold launches in the tray without opening a WebView; double-click tray to open."
          : silentStartMode === "off"
          ? zh
            ? "每次启动均直接打开主窗口，包括开机自启。"
            : "Always open the main window on launch, including at login."
          : zh
          ? startupEnabled
            ? "仅在 Windows 开机自启时静默驻留托盘，手动启动直接打开窗口。"
            : "仅在 Windows 开机自启时静默驻留托盘，手动启动直接打开窗口（需开启上方开机自启后生效）。"
          : startupEnabled
          ? "Stay silent in tray only on Windows login; manual launches open the window directly."
          : "Stay silent in tray only on Windows login; manual launches open the window directly (enable Launch at login above).";

      return h(
        "div",
        { className: "dsh-webdesk-wrap" },
        h(
          "p",
          { className: "dsh-webdesk-subtitle" },
          zh
            ? "轻量桌面托盘外壳与交互审批提醒。外观自动跟随通用设置，无需单独配置。"
            : "Lightweight tray shell & interactive approval toasts. Appearance follows DSH General settings automatically."
        ),

        feedback
          ? h(
              "div",
              {
                role: feedback.isError ? "alert" : "status",
                "aria-live": "polite",
                className: `dsh-webdesk-notice ${feedback.isError ? "dsh-webdesk-notice-err" : ""}`
              },
              h("span", null, feedback.text),
              h(
                "button",
                {
                  type: "button",
                  className: "dsh-webdesk-notice-close",
                  "aria-label": zh ? "关闭提示" : "Dismiss notification",
                  onClick: dismissFeedback
                },
                "×"
              )
            )
          : null,

        // Compact Status Banner
        h(
          "div",
          { className: "dsh-webdesk-banner" },
          h(
            "div",
            { className: "dsh-webdesk-status-left" },
            h("span", {
              className: `dsh-webdesk-dot ${inTray ? "dsh-webdesk-dot-on" : "dsh-webdesk-dot-off"}`,
              "aria-hidden": "true"
            }),
            h(
              "div",
              null,
              h(
                "div",
                { className: "dsh-webdesk-status-title" },
                inTray
                  ? zh ? "DSH WebDesk 运行中" : "DSH WebDesk Active"
                  : zh ? "浏览器模式" : "Browser Mode"
              ),
              h(
                "div",
                { className: "dsh-webdesk-status-sub" },
                `Profile · ${runtime.activeProfile} · ${runtime.attached
                  ? zh ? "已连接当前服务，请保留原终端" : "Connected to this service. Keep the terminal open."
                  : inTray
                    ? zh ? "由 DSH WebDesk 管理后台服务" : "Service managed by DSH WebDesk"
                    : runtime.canAttach
                      ? zh ? "复用当前服务，原终端需保持运行" : "Reuse this service and keep the terminal open"
                      : zh ? "可从 Windows 开始菜单打开 DeepSeek Harness" : "Launch DeepSeek Harness from the Windows Start menu"}`
              )
            )
          ),
          h(
            "div",
            { className: "dsh-webdesk-actions" },
            inTray
              ? [
                  h(
                    "button",
                    {
                      key: "app",
                      type: "button",
                      className: "dsh-webdesk-btn dsh-webdesk-btn-primary",
                      disabled: busy,
                      onClick: () => triggerTestNotify("approval")
                    },
                    zh ? "预览审批弹窗" : "Preview Approval"
                  ),
                  h(
                    "button",
                    {
                      key: "done",
                      type: "button",
                      className: "dsh-webdesk-btn",
                      disabled: busy,
                      onClick: () => triggerTestNotify("completed")
                    },
                    zh ? "预览完成弹窗" : "Preview Complete"
                  ),
                  h(
                    "button",
                    {
                      key: "log",
                      type: "button",
                      className: "dsh-webdesk-btn",
                      disabled: busy,
                      onClick: () => runAction("show-log", zh ? "已打开运行日志" : "Log window opened")
                    },
                    zh ? "运行日志" : "Logs"
                  )
                ]
              : isWin && runtime.canAttach
              ? h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-webdesk-btn dsh-webdesk-btn-primary",
                    disabled: busy,
                    onClick: () => runAction("launch-tray", zh ? "已发送托盘启动请求" : "Tray launch requested")
                  },
                  zh ? "用 DSH WebDesk 打开" : "Open in DSH WebDesk"
                )
              : null
          )
        ),

        // Group 1: Memory & Window
        h(
          "div",
          { className: "dsh-webdesk-group" },
          h("div", { className: "dsh-webdesk-group-label" }, zh ? "内存与窗口" : "Memory & Window"),
          h(
            "div",
            { className: "dsh-webdesk-card" },
            h(SettingRow, {
              title: zh ? "关窗时释放前端" : "Release the WebView on close",
              desc: zh
                ? "开启后，关闭主窗口会释放主页面，保留独立设置页。关闭此选项可加快下次打开。要释放全部前端，请先保存，再点托盘「休眠界面」。"
                : "Release the main WebView on close and keep open settings pages. Turn off for faster reopening. To release both, save your edits and select 休眠界面 in the tray.",
              control: h(ToggleSwitch, {
                checked: settings.releaseOnClose,
                label: zh ? "关窗时释放前端" : "Release the WebView on close",
                onChange: (v) => updateSetting({ releaseOnClose: v })
              })
            }),
            h(SettingRow, {
              title: zh ? "服务异常退出后自动恢复" : "Recover after a backend crash",
              desc: zh ? "只恢复托盘启动的服务。5 分钟内最多重试 3 次。中断的任务需要手动确认。"
                : "Only restart a tray-owned service, up to three times in five minutes. Review interrupted tasks manually.",
              control: h(ToggleSwitch, {
                checked: settings.recoverBackend !== false,
                label: zh ? "服务异常退出后自动恢复" : "Recover after a backend crash",
                onChange: v => updateSetting({ recoverBackend: v })
              })
            })
          )
        ),

        isWin ? h(TrayDisplay, { settings, update: updateSetting, zh }) : null,
        isWin ? shortcuts : null,

        // Group 2: Notifications & Direct Approval
        h(
          "div",
          { className: "dsh-webdesk-group" },
          h("div", { className: "dsh-webdesk-group-label" }, zh ? "提醒与快捷审批" : "Notifications & Approvals"),
          h(
            "div",
            { className: "dsh-webdesk-card" },
            h(SettingRow, {
              title: zh ? "启用 Windows 原生通知" : "Windows Native Notifications",
              desc: zh
                ? "后台任务完成或需要审批时，通过 Windows 原生通知中心弹出提醒，无需打开窗口即可处理。"
                : "Deliver native Windows 10/11 notifications for approvals and completions.",
              control: h(ToggleSwitch, {
                checked: settings.notifyEnabled,
                label: zh ? "启用 Windows 原生通知" : "Windows Native Notifications",
                onChange: (v) => updateSetting({ notifyEnabled: v })
              })
            }),
            h(SettingRow, {
              title: zh ? "审批与计划评审" : "Approvals & Plan Reviews",
              desc: zh
                ? "在 Windows 原生通知中直接预览待执行命令、文件或计划内容，并提供原生「允许 / 拒绝」按钮。"
                : "Preview command/file details right inside the Windows toast with native Allow / Reject buttons.",
              control: h(ToggleSwitch, {
                checked: settings.notifyOnApproval,
                disabled: !settings.notifyEnabled,
                label: zh ? "审批与计划评审" : "Approvals & Plan Reviews",
                onChange: (v) => updateSetting({ notifyOnApproval: v })
              })
            }),
            h(SettingRow, {
              title: zh ? "Agent 提问" : "Agent Questions",
              desc: zh ? "Agent 需要你补充信息或做选择时提醒。" : "Notify when the agent asks a question.",
              control: h(ToggleSwitch, {
                checked: settings.notifyOnQuestion,
                disabled: !settings.notifyEnabled,
                label: zh ? "Agent 提问" : "Agent Questions",
                onChange: (v) => updateSetting({ notifyOnQuestion: v })
              })
            }),
            h(SettingRow, {
              title: zh ? "任务完成" : "Task Completed",
              desc: zh ? "主会话任务结束时附带耗时与摘要提醒，自动过滤子 Agent。" : "Notify on top-level turn completion.",
              control: h(ToggleSwitch, {
                checked: settings.notifyOnComplete,
                disabled: !settings.notifyEnabled,
                label: zh ? "任务完成" : "Task Completed",
                onChange: (v) => updateSetting({ notifyOnComplete: v })
              })
            }),
            h(SettingRow, {
              title: zh ? "异常与上限提醒" : "Errors & Limits",
              desc: zh ? "发生执行错误或达到输出上限时提醒。" : "Notify on errors or max-tokens.",
              control: h(ToggleSwitch, {
                checked: settings.notifyOnError,
                disabled: !settings.notifyEnabled,
                label: zh ? "异常与上限提醒" : "Errors & Limits",
                onChange: (v) => updateSetting({ notifyOnError: v })
              })
            }),
            h(SettingRow, {
              title: zh ? "提示音" : "Sound",
              desc: zh ? "弹出提醒时播放系统提示音。" : "Play subtle sound on notification.",
              control: h(ToggleSwitch, {
                checked: settings.notifySound,
                disabled: !settings.notifyEnabled,
                label: zh ? "提示音" : "Sound",
                onChange: (v) => updateSetting({ notifySound: v })
              })
            }),
            h(SettingRow, {
              title: zh ? "前台免打扰" : "Mute When Focused",
              desc: zh ? "窗口正处于当前激活状态时，不重复弹出系统通知。" : "Suppress notifications while viewing the window.",
              control: h(ToggleSwitch, {
                checked: !settings.notifyWhenFocused,
                disabled: !settings.notifyEnabled,
                label: zh ? "前台免打扰" : "Mute When Focused",
                onChange: (v) => updateSetting({ notifyWhenFocused: !v })
              })
            })
          )
        ),

        // Group 3: Startup & System Integration
        isWin
          ? h(
              "div",
              { className: "dsh-webdesk-group" },
              h(
                "div",
                { className: "dsh-webdesk-group-label" },
                zh ? "启动与系统集成" : "Startup & System Integration"
              ),
              h(
                "div",
                { className: "dsh-webdesk-card" },
                h(SettingRow, {
                  title: zh ? "开机自启" : "Launch at login",
                  desc: zh
                    ? "登录 Windows 后通过 DeepSeek Harness 快捷方式启动。可在下方设置是否静默启动。"
                    : "Use the DeepSeek Harness shortcut at sign-in. Window behavior follows Silent start below.",
                  control: h(ToggleSwitch, {
                    checked: startupEnabled,
                    disabled: busy,
                    label: zh ? "开机自启" : "Launch at login",
                    onChange: (v) => toggleShortcut("startup", v)
                  })
                }),
                h(SettingRow, {
                  title: zh ? "静默启动" : "Silent start",
                  desc: silentStartDesc,
                  wrap: true,
                  control: h(SegmentedControl, {
                    value: silentStartMode,
                    options: silentStartOptions,
                    disabled: busy,
                    label: zh ? "静默启动" : "Silent start",
                    onChange: (mode) => updateSetting({ silentStart: mode })
                  })
                }),
                h(SettingRow, {
                  title: zh ? "开始菜单快捷方式" : "Start Menu Shortcut",
                  desc: zh
                    ? "在 Windows 开始菜单创建 DeepSeek Harness 快捷方式，使用像素鲸图标。"
                    : "Add DeepSeek Harness to the Start menu with the pixel whale icon.",
                  control: h(ToggleSwitch, {
                    checked: Boolean(runtime.shortcuts?.startMenu),
                    disabled: busy,
                    label: zh ? "开始菜单快捷方式" : "Start Menu Shortcut",
                    onChange: (v) => toggleShortcut("startMenu", v)
                  })
                }),
                h(SettingRow, {
                  title: zh ? "桌面快捷方式" : "Desktop Shortcut",
                  desc: zh
                    ? "在桌面创建 DeepSeek Harness 快捷方式，使用像素鲸图标。"
                    : "Add DeepSeek Harness to the desktop with the pixel whale icon.",
                  control: h(ToggleSwitch, {
                    checked: Boolean(runtime.shortcuts?.desktop),
                    disabled: busy,
                    label: zh ? "桌面快捷方式" : "Desktop Shortcut",
                    onChange: (v) => toggleShortcut("desktop", v)
                  })
                })
              )
            )
          : null
      );
    }

    const slotTypes = {
      "settings.section": "section", "settings.plugins.tab": "tab", "settings.general.item": "item",
      "plugins.item": "plugin", "plugins.bundle.config": "bundle", "plugins.row.config": "row"
    };
    const groupSlot = "settings.general.group";
    const sectionFactory = "settings.section.view";
    const standaloneSlot = "webdesk.pluginPage";
    const shellPages = new Set(["section:general", "section:models", "section:plugins",
      "section:agent-presets", "section:dsh-webdesk", "tab:all"]);

    function slotEntries(slots, slot) {
      try {
        return (slots.entriesOfSlot ? slots.entriesOfSlot(slot) : slots.entries(slot)) || [];
      } catch { return []; }
    }

    // Groups (including third-party groups) own their item slots. Discover
    // only declared children, and only while the picker or editor is mounted.
    function pageSlots(slots) {
      const types = new Map(Object.entries(slotTypes));
      for (const group of slotEntries(slots, groupSlot)) {
        for (const name of Object.keys(group.children ?? {})) {
          const match = /^settings\.general\.group\.([\w.-]{1,128})\.item$/.exec(name);
          if (match) types.set(name, "group:" + match[1]);
        }
      }
      return types;
    }

    function watchPages(ctx, refresh) {
      let stops = [];
      const bind = () => {
        for (const stop of stops) stop();
        stops = [...pageSlots(ctx.slots).keys()].map(slot => ctx.slots.subscribe(slot, refresh));
      };
      bind();
      const off = ctx.slots.subscribe(groupSlot, () => { bind(); refresh(); });
      return () => { off(); for (const stop of stops) stop(); };
    }

    function registeredPages(ctx, target) {
      const pages = new Map(), conflicts = new Set();
      for (const [slot, type] of pageSlots(ctx.slots)) {
        const grouped = type.startsWith("group:");
        const prefix = type + (grouped ? "#" : ":");
        if (target && !target.startsWith(prefix)) continue;
        const keyed = type === "bundle" || type === "row";
        for (const entry of slotEntries(ctx.slots, slot)) {
          const id = keyed ? entry?.options?.key : entry?.options?.id;
          if (!entry?.component || typeof id !== "string") continue;
          let formId;
          if (keyed) {
            const [pkg, row, extra] = id.split("#");
            if (pkg === "dsh-webdesk" || pkg.length > 214 || !/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(pkg)) continue;
            if (type === "row") {
              if (!row || extra !== undefined || !/^[^\s\x00-\x1f\x7f:]{1,128}$/u.test(row)) continue;
              formId = row;
            } else if (row !== undefined) continue;
          } else {
            if (!/^[^\s\x00-\x1f\x7f]{1,128}$/u.test(id) || (grouped && /[:#]/.test(id))) continue;
            if (type === "plugin") formId = id;
          }
          const key = prefix + id;
          if (shellPages.has(key) || (target && key !== target)) continue;
          // Let DSH render a section in place, preserving its child slots.
          // Older shells only support transplanting self-contained entries.
          const factory = type === "section" && !!ctx.slots.factory?.(sectionFactory);
          if (!factory && Object.keys(entry.children ?? {}).length) continue;
          let label = entry.options.label;
          try { if (typeof label === "function") label = label(); } catch { label = undefined; }
          label = typeof label === "string" && label.trim();
          if ((type === "item" || grouped) && !label) continue;
          if (pages.has(key)) conflicts.add(key);
          pages.set(key, { key, entry, factory, config: keyed || type === "plugin", formId, label: label || formId || id });
        }
      }
      for (const key of conflicts) pages.delete(key);
      return pages;
    }

    // Use the host's shared, revision-aware form for a plugin without its own page.
    function QuickForm({ ctx, ns, zh }) {
      const [fields, setFields] = useState(null);
      const [form, setForm] = useState(null);
      const [, render] = useState(0);
      const [pending, setPending] = useState(false);
      const [error, setError] = useState(false);
      useEffect(() => {
        let active = true, unsubscribe;
        ensureStyles();
        apiRequest("/tray-options").then(({ forms }) => {
          if (!active) return;
          const options = forms?.find(item => item.ns === ns)?.fields;
          if (!options?.length) { setFields([]); return; }
          const entry = ctx.get("configForms").get(ns);
          unsubscribe = entry.subscribe(() => render(n => n + 1));
          setForm(entry);
          setFields(options);
        }).catch(() => { if (active) setFields([]); });
        return () => { active = false; unsubscribe?.(); };
      }, [ns]);
      const status = form?.getSnapshot();
      if (!fields || status?.status === "loading") return h("p", null, zh ? "加载中…" : "Loading…");
      if (!fields.length || status?.status !== "ready") return h("p", { role: "status" },
        zh ? "当前没有可编辑的快捷设置。" : "No quick settings are currently available.");
      const change = async (field, value) => {
        setPending(true);
        setError(false);
        try {
          const ok = await form.mutate([{ op: "set", path: [field], value }], status.revision);
          setError(!ok);
        } catch { setError(true); }
        finally { setPending(false); }
      };
      return h("div", { className: "dsh-webdesk-wrap" },
        h("div", { className: "dsh-webdesk-group-label" }, ns),
        h("div", { className: "dsh-webdesk-card" },
          ...fields.map(({ key, label, choices }) => h(SettingRow, {
            key, title: label, desc: key === label ? null : key,
            control: choices ? h("select", {
              className: "dsh-webdesk-btn", "aria-label": label, disabled: pending || !status.writable,
              value: choices.findIndex(option => option.value === status.value?.[key]),
              style: { maxWidth: "min(45vw, 220px)" },
              onChange: e => change(key, choices[e.target.value].value)
            }, ...choices.map((option, i) => h("option", { key: i, value: i }, option.label))) :
              h(ToggleSwitch, { label, checked: status.value?.[key] === true,
              disabled: pending || !status.writable || typeof status.value?.[key] !== "boolean",
              onChange: value => change(key, value) })
          }))),
        error ? h("p", { role: "alert" }, zh ? "未能保存，请核对当前状态后重试。" : "Check the current state and retry.") : null);
    }

    // Only the dedicated WebView receives the native bootstrap marker. Keep the
    // normal workspace, settings navigation and user session completely separate.
    function mountPluginPage(ctx, webview, key) {
      // The standalone root has no workspace bottom panel. Its floating
      // toggle can still mount outside the root, even after this page renders.
      ctx.effect(() => {
        const style = document.createElement("style");
        style.textContent = `
          :is(button, [role="button"]):not([data-webdesk-page] *):is(
            [aria-label="展开底部面板"], [aria-label="折叠底部面板"],
            [title="展开底部面板"], [title="折叠底部面板"],
            [aria-label="Expand bottom panel" i], [aria-label="Collapse bottom panel" i],
            [title="Expand bottom panel" i], [title="Collapse bottom panel" i]
          ) { display: none !important; }
        `;
        document.head.appendChild(style);
        return () => style.remove();
      });
      const close = () => webview.postMessage("webdesk.page.close");
      if (key === "webdesk:manage" || key.startsWith("form:")) {
        const manage = key === "webdesk:manage";
        const Manager = () => DshWebDeskSettingsSection(ctx, true);
        ctx.slots.register({ name: "root", priority: -10000 }, () => {
          const zh = isZhLocale();
          useEffect(() => {
            document.title = manage ? (zh ? "管理托盘插件" : "Manage tray plugins") : key.slice(5);
            webview.postMessage("webdesk.page.ready");
          }, []);
          return h("main", { "data-webdesk-page": key, style: {
            height: "100dvh", overflow: "auto", padding: "18px", boxSizing: "border-box",
            color: "var(--dsw-alias-label-primary, inherit)", background: "var(--dsw-alias-bg-base, transparent)"
          } }, manage ? h(Manager) : h(QuickForm, { ctx, ns: key.slice(5), zh }));
        });
        return;
      }
      function PluginPage({ renderSlot, renderFactorySlot }) {
        const [page, setPage] = useState(null);
        const [failed, setFailed] = useState(false);
        const [checked, setChecked] = useState(false);
        useEffect(() => {
          let current, unregister, unsubscribe;
          const refresh = () => {
            const target = key.includes(":") ? key : "section:" + key;
            const requested = registeredPages(ctx, target).get(target);
            if (current?.entry === requested?.entry) return;
            unregister?.();
            unsubscribe?.();
            current = requested;
            unregister = unsubscribe = undefined;
            setPage(null);
            setFailed(false);
            if (!requested) return;
            if (requested.factory) { setPage(requested); return; }
            // Use DSH's renderer to supply the original component's injected props,
            // store and locale. A dedicated slot avoids taking over settings.section.
            const { component, inject, store, locale } = requested.entry;
            try {
              unregister = ctx.slots.register({ name: standaloneSlot, inject, store, locale }, component);
              // DSH gives item and row pages a live form for their entry ID.
              // Bundle pages span multiple entries and have no single form.
              const form = requested.formId && ctx.get("configForms")?.get(requested.formId);
              const update = () => {
                const state = form?.getSnapshot();
                setPage({ ...requested, form: state?.status === "ready"
                  ? { state, mutate: (ops, revision) => form.mutate(ops, revision) } : undefined });
              };
              unsubscribe = form?.subscribe(update);
              update();
            } catch { setFailed(true); }
          };
          const off = watchPages(ctx, refresh);
          const offError = ctx.slots.onEntryError?.((slot, entry) => {
            if (slot === standaloneSlot || (current?.factory && entry === current.entry)) setFailed(true);
          });
          const timer = setTimeout(() => setChecked(true), 1800);
          refresh();
          return () => {
            clearTimeout(timer);
            off();
            offError?.();
            unsubscribe?.();
            unregister?.();
          };
        }, []);
        const zh = isZhLocale();
        const missing = !page && checked;
        useEffect(() => {
          if (!page && !missing && !failed) return;
          document.title = page?.label || (zh ? "插件设置" : "Plugin settings");
          webview.postMessage("webdesk.page.ready");
        }, [page, missing, failed, zh]);
        const message = failed
          ? (zh ? "此插件的设置页无法独立加载。" : "This settings page cannot run independently.")
          : (zh ? "未找到这个设置页，请确认插件已安装并启用。" : "Page unavailable. Check that the plugin is installed and enabled.");
        return h("main", {
          "data-webdesk-page": key, "data-plugin-config": page?.config || undefined,
          style: { width: "100%", height: "100dvh", overflow: "auto", boxSizing: "border-box",
            padding: "18px clamp(14px, 3.6vw, 30px) 30px", color: "var(--dsw-alias-label-primary, inherit)",
            background: "var(--dsw-alias-bg-base, transparent)" }
        }, page && !failed ? (page.factory
          ? renderFactorySlot(sectionFactory, { id: page.entry.options.id, close })
          : renderSlot(standaloneSlot, page.config ? { view: "page", form: page.form } : { close })) :
          failed || missing ? h("p", { role: "status" }, message) : null);
      }
      ctx.slots.register({
        name: "root", priority: -10000, children: { [standaloneSlot]: { kind: "single", scope: "root" } }
      }, PluginPage);
    }

    const inject = ["slots"];

    function apply(ctx) {
      if (typeof ctx.effect === "function") ctx.effect(usePageIcons);
      if (globalThis.chrome?.webview?.postMessage && typeof globalThis.__webdeskPluginPage === "string") {
        mountPluginPage(ctx, globalThis.chrome.webview, globalThis.__webdeskPluginPage);
        return;
      }
      let hasAuthoritativeTheme = false;
      let hasAuthoritativeLocale = false;

      // The native tray delegates session navigation to the DSH workspace.
      const webview = globalThis.chrome?.webview;
      if (webview?.postMessage && typeof ctx.inject === "function") {
        ctx.inject(["uiWorkspace"], wctx => {
          let retry;
          const receive = ({ data }) => {
            if (data?.type !== "webdesk.openSession" || typeof data.id !== "string" ||
                !data.id || data.id.length > 256 || !Number.isSafeInteger(data.serial)) return;
            clearTimeout(retry);
            // The workspace can be ready before the session catalogue has arrived.
            const open = remaining => {
              try {
                wctx.uiWorkspace.openSession(data.id);
                webview.postMessage("webdesk.opened:" + data.serial);
              } catch (error) {
                if (remaining > 0 && /unknown session/i.test(error?.message || "")) retry = setTimeout(() => open(remaining - 1), 250);
                else webview.postMessage("webdesk.failed:" + data.serial);
              }
            };
            open(32);
          };
          wctx.effect(() => {
            webview.addEventListener("message", receive);
            webview.postMessage("webdesk.ready");
            return () => { clearTimeout(retry); webview.removeEventListener("message", receive); };
          });
        });
      }

      // Authoritative sync from DSH ui-theme service (handles system / dark / light + third-party themes cleanly).
      if (typeof ctx.inject === "function") {
        ctx.inject(["theme"], (tctx) => {
          hasAuthoritativeTheme = true;
          try {
            if (typeof tctx.theme?.getTheme === "function") {
              syncFromThemeSnapshot(tctx.theme.getTheme());
            }
          } catch {}
        });

        ctx.inject(["locale"], (lctx) => {
          try {
            if (typeof lctx.locale?.getLocale === "function") {
              const snap = lctx.locale.getLocale();
              if (extractLocaleCode(snap)) {
                hasAuthoritativeLocale = true;
                setAuthoritativeLocale(snap);
              }
            }
          } catch {}
        });
      }

      if (typeof ctx.on === "function") {
        ctx.on("theme/change", (snapshot) => {
          hasAuthoritativeTheme = true;
          syncFromThemeSnapshot(snapshot);
        });
        ctx.on("locale/change", (snapshot) => {
          hasAuthoritativeLocale = true;
          setAuthoritativeLocale(snapshot);
        });
      }

      if (typeof document !== "undefined" && typeof MutationObserver === "function") {
        const observers = [];
        if (document.body) {
          if (!hasAuthoritativeTheme) syncDshThemeToHost();
          const bodyObs = new MutationObserver(() => {
            if (!hasAuthoritativeTheme) syncDshThemeToHost();
          });
          bodyObs.observe(document.body, {
            attributes: true,
            attributeFilter: ["data-ds-dark-theme"]
          });
          observers.push(bodyObs);
        }
        if (document.documentElement) {
          const docObs = new MutationObserver(() => {
            if (!hasAuthoritativeTheme) syncDshThemeToHost();
            if (!hasAuthoritativeLocale) notifyLocaleListeners();
          });
          docObs.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["data-ds-theme-source", "lang"]
          });
          observers.push(docObs);
        }
        if (observers.length > 0 && typeof ctx.effect === "function") {
          ctx.effect(() => () => {
            for (const o of observers) o.disconnect();
          });
        }
      }

      const label = () => (isZhLocale() ? "托盘与提醒" : "DSH WebDesk");

      ctx.slots.inject("settings.section.icon", () =>
        ctx.slots.register(
          {
            name: "settings.section.icon",
            id: "dsh-webdesk",
            order: 85,
            label
          },
          (props) => h(NavIcon, { size: props && props.size })
        )
      );

      ctx.slots.inject("settings.section", () =>
        ctx.slots.register(
          {
            name: "settings.section",
            id: "dsh-webdesk",
            order: 85,
            label
          },
          () => DshWebDeskSettingsSection(ctx)
        )
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
