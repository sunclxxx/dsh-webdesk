// A pin addresses a DSH settings slot or a public, live configuration form.
// Its optional bundle is a user selection, never an import path.
const validBundle = name => typeof name === "string" && name.length <= 214 &&
  /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name) && name !== "dsh-webdesk";
const validId = id => typeof id === "string" && /^[^\s\x00-\x1f\x7f:]{1,128}$/u.test(id);
const validField = key => typeof key === "string" && /^[\w-]{1,96}$/.test(key) &&
  !["__proto__", "constructor", "prototype"].includes(key);
const clean = text => typeof text === "string" ? text.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 64) : "";
const reserved = new Set(["section:general", "section:models", "section:plugins",
  "section:agent-presets", "section:dsh-webdesk", "tab:all", "form:dsh-webdesk"]);

function validPage(page) {
  if (typeof page !== "string" || reserved.has(page)) return false;
  if (page.startsWith("bundle:")) return validBundle(page.slice(7));
  if (page.startsWith("row:")) {
    const [bundle, row, extra] = page.slice(4).split("#");
    return validBundle(bundle) && validId(row) && extra === undefined;
  }
  return /^(section|tab|item|form|plugin):[^\s\x00-\x1f\x7f]{1,128}$/u.test(page) ||
    /^group:[\w.-]{1,128}#[^\s\x00-\x1f\x7f:#]{1,128}$/u.test(page);
}

export function trayPlugins(input) {
  const pins = new Map();
  if (Array.isArray(input)) for (const pin of input) {
    const page = pin?.page;
    if (!validPage(page) || pins.has(page)) continue;
    const next = { page, label: clean(pin.label) || page.slice(page.indexOf(":") + 1) };
    if (validBundle(pin.bundle)) next.bundle = pin.bundle;
    pins.set(page, next);
    if (pins.size === 64) break;
  }
  return [...pins.values()];
}

// Schemastery serializes nodes as references. Only expose explicitly editable
// booleans and finite choice lists. Never export the user's values or secrets.
function publicFields(row) {
  const { schema, value } = row;
  if (row.secrets != null && (!Array.isArray(row.secrets) ||
      row.secrets.some(secret => !Array.isArray(secret?.path) || !secret.path.length))) return [];
  const resolve = ref => typeof ref === "number" ? schema?.refs?.[ref] : ref;
  const root = resolve(schema?.uid ?? schema);
  const publicNode = node => node && !node.meta?.hidden && !node.meta?.disabled &&
    !node.meta?.readonly && !node.meta?.readOnly && !node.meta?.secret &&
    !["hidden", "secret", "password"].includes(node.meta?.role);
  if (!publicNode(root) || root.type !== "object" || !value || typeof value !== "object") return [];
  const fields = [];
  for (const [key, ref] of Object.entries(root.dict ?? {})) {
    const node = resolve(ref);
    if (!validField(key) || !publicNode(node) || !Object.hasOwn(value, key) ||
        row.secrets?.some(secret => secret.path[0] === key)) continue;
    const label = clean(node.meta?.title) || clean(node.meta?.description) || key;
    if (node.type === "boolean" && typeof value[key] === "boolean") fields.push({ key, label });
    if (node.type !== "union" || !Array.isArray(node.list) || node.list.length < 2 || node.list.length > 32) continue;
    const choices = node.list.map(resolve);
    if (choices.every(c => publicNode(c) && c.type === "const" &&
        (Number.isFinite(c.value) || (typeof c.value === "string" && c.value.length <= 96))) &&
        choices.some(c => c.value === value[key])) {
      fields.push({ key, label, choices: choices.map(c => ({
        value: c.value, label: clean(c.meta?.title) || clean(c.meta?.description) || String(c.value)
      })) });
    }
  }
  return fields;
}

// Match only the identities DSH publishes. Do not use translated display names,
// module paths on disk, fuzzy substrings or a plugin's own "enabled" setting.
function targetsFor(manager, bundles) {
  if (typeof manager?.setBundleEnabled !== "function") return [];
  const result = [];
  for (const row of bundles) {
    if (typeof row?.name !== "string") continue;
    const ids = new Set([row.name]);
    for (const item of Array.isArray(row.rows) ? row.rows : []) {
      for (const id of [item?.rowId, item?.moduleName]) if (validId(id)) ids.add(id);
    }
    // Keep blocked IDs in the lookup. Otherwise an exact match on a locked
    // bundle could fall through to a similarly named, writable bundle.
    const writable = validBundle(row.name) && !ids.has("dsh-webdesk") &&
      !row.readOnlyReason && row.availability !== "missing" &&
      (row.installed || row.optional || row.availability === "profile") &&
      typeof row.enabled === "boolean" && (row.enabled || !row.error);
    result.push({ name: row.name, enabled: row.enabled, ids: [...ids], writable });
  }
  return result;
}

function resolveBundle(pin, targets) {
  if (pin.bundle) return targets.find(row => row.writable && row.name === pin.bundle);
  // Keyed configuration pages already identify the package. Never match a
  // different bundle by row ID when the original package disappears.
  const key = pin.page.slice(pin.page.indexOf(":") + 1);
  if (pin.page.startsWith("bundle:") || pin.page.startsWith("row:")) {
    const name = key.split("#")[0];
    return targets.find(row => row.writable && row.name === name);
  }
  const id = pin.page.startsWith("group:") ? key.split("#")[1] : key;
  const base = id.replace(/[-.]settings$/, "");
  // Prefer an exact registered ID. Only use a conventional settings suffix
  // or a package prefix when the host identifies one unambiguous candidate.
  for (const aliases of [[id], [base, "dsh-" + base]]) {
    const matches = targets.filter(row => row.ids.some(key => aliases.includes(key)));
    if (matches.length) return matches.length === 1 && matches[0].writable ? matches[0] : undefined;
  }
}

export function createTrayControls(getService, getSettings, getManager = () => null) {
  let changing = false;

  function catalog() {
    const service = getService();
    const found = new Map(), seen = new Set();
    if (!service?.writable || typeof service.mutate !== "function") return [];
    for (const row of service.describe({ redactSecrets: true })) {
      if (!validId(row?.ns) || row.ns === "dsh-webdesk") continue;
      if (seen.has(row.ns)) { found.delete(row.ns); continue; }
      seen.add(row.ns);
      if (row.autoGenerate !== true || row.applies !== "live" || !Number.isSafeInteger(row.revision)) continue;
      const fields = publicFields(row);
      if (fields.length) found.set(row.ns, { ns: row.ns, fields });
    }
    return [...found.values()];
  }

  async function targets(manager = getManager()) {
    if (typeof manager?.listBundles !== "function") return [];
    return targetsFor(manager, await manager.listBundles());
  }

  // A single inventory read feeds the entire flyout, including multiple pages
  // belonging to one bundle. There is no background polling.
  function snapshot(rows, reason) {
    const config = getSettings();
    if (!config.trayShowPlugins) return { ok: false, reason: "unsupported" };
    const states = config.trayPlugins.map(pin => {
      const target = resolveBundle(pin, rows);
      return target ? { id: pin.page, bundle: target.name, enabled: target.enabled } : { id: pin.page };
    });
    return { ok: !reason, states, ...(reason && { reason }) };
  }

  async function control(body) {
    const { id, bundle, enabled } = body;
    const read = body.read === true && Object.keys(body).length === 1;
    const pin = () => {
      const config = getSettings();
      return config.trayShowPlugins && config.trayPlugins.find(p => p.page === id);
    };
    if (!getSettings().trayShowPlugins || !getSettings().trayPlugins.length ||
        (!read && (Object.keys(body).length !== 3 || typeof enabled !== "boolean" ||
          !validBundle(bundle) || !pin()))) return { ok: false, reason: "unsupported" };
    if (changing) return { ok: false, reason: "busy" };
    if (!read) changing = true;
    try {
      const manager = getManager();
      const rows = await targets(manager);
      if (read) return snapshot(rows);
      const current = pin();
      if (!current) return { ok: false, reason: "unsupported" };
      const target = resolveBundle(current, rows);
      // The client echoes the bundle it actually saw. Never retarget a stale
      // click when a pin is edited, replaced, or already changed in DSH.
      if (!target || target.name !== bundle) return snapshot(rows, "stale");
      if (target.enabled === enabled) return snapshot(rows);
      const result = await manager.setBundleEnabled(target.name, enabled);
      const latest = await targets();
      const saved = pin();
      if (!saved || resolveBundle(saved, latest)?.name !== bundle) return snapshot(latest, "stale");
      const state = latest.find(row => row.name === bundle);
      if (state?.enabled !== enabled || !["applied", "restart-required"].includes(result?.application))
        return snapshot(latest, "failed");
      return { ...snapshot(latest), restart: result.application === "restart-required" };
    } catch { return { ok: false, reason: "unavailable" }; }
    finally { if (!read) changing = false; }
  }

  return { catalog, control, async choices() {
    const rows = await targets();
    return { bundles: rows.filter(row => row.writable).map(row => row.name).sort(),
      matches: getSettings().trayPlugins.map(({ page }) =>
        ({ page, bundle: resolveBundle({ page }, rows)?.name })) };
  } };
}
