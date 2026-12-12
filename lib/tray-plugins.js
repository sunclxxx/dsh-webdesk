// A pin addresses a DSH settings slot or a public, live configuration form.
// Old bare IDs do not authorize a write, even when the namespace happens to match.
const validId = id => typeof id === "string" && /^[^\s\x00-\x1f\x7f:]{1,128}$/u.test(id);
const validField = key => typeof key === "string" && /^[\w-]{1,96}$/.test(key) &&
  !["__proto__", "constructor", "prototype"].includes(key);
const clean = text => typeof text === "string" ? text.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 64) : "";
const reserved = new Set(["section:general", "section:models", "section:plugins",
  "section:agent-presets", "section:dsh-webdesk", "tab:all", "form:dsh-webdesk"]);

export function trayPlugins(input) {
  const pins = new Map();
  if (Array.isArray(input)) for (const pin of input) {
    const page = pin?.page;
    if (typeof page !== "string" || !/^(section|tab|item|form):[^\s\x00-\x1f\x7f]{1,128}$/u.test(page) ||
        reserved.has(page) || pins.has(page)) continue;
    const next = { page, label: clean(pin.label) || page.slice(page.indexOf(":") + 1) };
    if (validField(pin.field)) next.field = pin.field;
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

export function createTrayControls(getService, getSettings) {
  const changing = new Set();
  function forms(service, target) {
    const found = new Map(), seen = new Set();
    if (!service?.writable || typeof service.mutate !== "function") return found;
    for (const row of service.describe({ redactSecrets: true })) {
      if (!validId(row?.ns) || row.ns === "dsh-webdesk" || (target && row.ns !== target)) continue;
      if (seen.has(row.ns)) { found.delete(row.ns); continue; }
      seen.add(row.ns);
      if (row.autoGenerate !== true || row.applies !== "live" || !Number.isSafeInteger(row.revision)) continue;
      const fields = publicFields(row);
      if (fields.length) found.set(row.ns, { row, fields });
    }
    return found;
  }

  function catalog() {
    return Array.from(forms(getService()), ([ns, { fields }]) => ({ ns, fields }));
  }

  async function control({ id, field, enabled, revision }) {
    const pinned = () => {
      const config = getSettings();
      return config.trayShowPlugins && validField(field) &&
        config.trayPlugins.some(pin => pin.page === id && pin.field === field);
    };
    if (!pinned() || (enabled !== undefined && typeof enabled !== "boolean"))
      return { ok: false, reason: "unsupported" };
    const ns = id.slice(id.indexOf(":") + 1);
    if (changing.has(ns)) return { ok: false, reason: "busy" };
    let label;
    const read = service => {
      const form = forms(service, ns).get(ns);
      const option = form?.fields.find(item => !item.choices && item.key === field);
      label = option?.label;
      return option ? form.row : null;
    };
    const write = enabled !== undefined;
    if (write) changing.add(ns);
    try {
      const service = getService();
      let row = read(service);
      if (!row) return { ok: false, reason: "missing" };
      if (write) {
        if (revision !== row.revision) return { ok: false, reason: "stale" };
        await service.mutate(ns, [{ op: "set", path: [field], value: enabled }], revision);
        row = pinned() ? read(getService()) : null;
      }
      return row ? { ok: true, enabled: row.value[field], revision: row.revision, label } :
        { ok: false, reason: "missing" };
    } catch { return { ok: false, reason: "unavailable" }; }
    finally { if (write) changing.delete(ns); }
  }
  return { catalog, control };
}
