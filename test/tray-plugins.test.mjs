import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeSettings } from "../lib/defaults.js";
import { createTrayControls, trayPlugins } from "../lib/tray-plugins.js";

const page = { page: "section:alpha", label: "My page" };
const pin = { ...page, field: "active" };
const request = { id: pin.page, field: pin.field };

function fixture() {
  const doc = {
    ns: "alpha", autoGenerate: true, applies: "live", revision: 12,
    schema: { uid: 1, refs: {
      1: { type: "object", dict: { active: 2, private: 2, hidden: 3, nested: 1, text: 4, locked: 5 } },
      2: { type: "boolean", meta: { description: "Active" } },
      3: { type: "boolean", meta: { hidden: true } },
      4: { type: "string" }, 5: { type: "boolean", meta: { readonly: true } }
    } },
    value: { active: false, private: true, hidden: true, text: "sensitive", locked: true },
    secrets: [{ path: ["private"] }]
  };
  const documents = [doc];
  const config = sanitizeSettings({ trayPlugins: [pin] });
  const service = {
    writable: true, reads: 0, writes: 0,
    describe(options) {
      assert.deepEqual(options, { redactSecrets: true });
      this.reads++;
      return documents;
    },
    async mutate() { this.writes++; throw new Error("Tray switches must not edit form values"); }
  };
  return { doc, documents, config, service, tray: createTrayControls(() => service, () => config) };
}

test("unconfigured pages and legacy switches grant no permissions or automatic discovery", async () => {
  assert.deepEqual(sanitizeSettings({}).trayPlugins, []);
  const upgraded = sanitizeSettings({ allowTraySwitches: true, trayPlugins: ["alpha", page, page, null] });
  assert.deepEqual(upgraded.trayPlugins, [page]);
  assert.ok(!("allowTraySwitches" in upgraded));
  const { config, tray, service } = fixture();
  config.trayPlugins = upgraded.trayPlugins;
  assert.equal((await tray.control(request)).reason, "unsupported");
  assert.equal(service.reads, 0);
});

test("pins carry only slot identities, labels and optional DSH bundle names", () => {
  assert.deepEqual(trayPlugins([
    { ...pin, label: " My\npage ", url: "https://example.org", value: true },
    { page: "tab:x", field: "constructor" }, { page: "item:pref" }, { page: "form:extra", field: "one.two" },
    { page: "section:dsh-webdesk" }, { page: "tab:all" }, { page: "webdesk:manage" }, { page: "tab:" },
    { page: "https://example.org" }, { page: "section:bad key" }
  ]), [page, { page: "tab:x", label: "x" }, { page: "item:pref", label: "pref" }, { page: "form:extra", label: "extra" }]);
  assert.deepEqual(trayPlugins([{ ...page, bundle: "@sample/tool" }]), [{ ...page, bundle: "@sample/tool" }]);
  for (const name of ["dsh-webdesk", "../folder", "https://example.org"])
    assert.deepEqual(trayPlugins([{ ...page, bundle: name }]), [page]);
  assert.equal(trayPlugins(Array.from({ length: 80 }, (_, i) => ({ page: "section:" + i }))).length, 64);
});

test("visibility preferences persist independently and ignore non-booleans", () => {
  const values = Object.keys(sanitizeSettings({})).filter(key => key.startsWith("trayShow"));
  assert.equal(values.length, 7);
  const config = sanitizeSettings({ trayPlugins: [page], ...Object.fromEntries(values.map(key => [key, false])) });
  const saved = sanitizeSettings({ trayShowTasks: "yes", notifyEnabled: false }, config);
  assert.ok(values.every(key => saved[key] === false));
  assert.deepEqual(saved.trayPlugins, [page]);
});

test("catalog returns only labels for safe live booleans, respects host policy and unloads", async () => {
  const { doc, documents, service, tray } = fixture();
  assert.deepEqual(tray.catalog(), [{ ns: "alpha", fields: [{ key: "active", label: "Active" }] }]);
  service.writable = false;
  assert.deepEqual(tray.catalog(), []);
  service.writable = true;
  doc.autoGenerate = false;
  assert.deepEqual(tray.catalog(), []);
  doc.autoGenerate = true;
  documents.push({ ...doc });
  assert.deepEqual(tray.catalog(), []);
  documents.length = 0;
  assert.equal((await tray.control(request)).reason, "unsupported");
  assert.equal(service.writes, 0);
});

test("one malformed host descriptor cannot hide unrelated public settings", () => {
  const { doc, documents, tray } = fixture();
  documents.unshift({ ...doc, ns: "incomplete", secrets: {} });
  assert.deepEqual(tray.catalog(), [{ ns: "alpha", fields: [{ key: "active", label: "Active" }] }]);
});

function bundle(name, extra = {}) {
  return { name, installed: true, availability: "profile", enabled: true, rows: [], ...extra };
}

function hostTest(pins = [page], rows = [bundle("alpha")]) {
  const config = sanitizeSettings({ trayPlugins: pins });
  const changes = [];
  const manager = {
    reads: 0,
    async listBundles() { this.reads++; return rows; },
    async setBundleEnabled(name, enabled) {
      changes.push([name, enabled]);
      rows.find(bundle => name === bundle.name).enabled = enabled;
      return { application: "applied" };
    }
  };
  const tray = createTrayControls(() => { throw Error("Must not access settings"); }, () => config, () => manager);
  return { tray, changes, manager, rows, config };
}
const read = { read: true };
const disable = { id: page.page, bundle: "alpha", enabled: false };

test("preserves DSH 0.3 configuration identities and binds a keyed page only to its own package", async () => {
  const keys = ["bundle:@fixture/pkg", "row:@fixture/pkg#box", "plugin:alpha", "group:notifications#alpha"];
  const bad = ["row:box", "row:x#box#other", "row:#box", "bundle:dsh-webdesk", "group:#other", "group:bad id#id"];
  const { tray, rows, config } = hostTest([...keys, ...bad].map(page => ({ page })),
    [bundle("@fixture/pkg"), bundle("box"), bundle("alpha")]);
  assert.deepEqual(config.trayPlugins.map(p => p.page), keys);
  const status = await tray.control(read);
  assert.deepEqual(status.states.map(s => s.bundle), ["@fixture/pkg", "@fixture/pkg", "alpha", "alpha"]);
  rows.shift();
  assert.deepEqual((await tray.control(read)).states.slice(0, 2), [{ id: keys[0] }, { id: keys[1] }]);
});

test("one host inventory powers all capsule switches without reading plugin settings", async () => {
  const { tray, manager, changes } = hostTest([
    { ...page, field: "active" }, { page: "tab:custom", bundle: "alpha" }, { page: "section:beta-settings" },
    { page: "form:box" }, { page: "item:unknown" }
  ], [bundle("alpha", { source: "private", meta: { messages: "private" } }),
      bundle("dsh-beta", { enabled: false }), bundle("@sample/package", { rows: [{ rowId: "box" }] })]);
  const status = await tray.control(read);
  assert.equal(manager.reads, 1);
  assert.deepEqual(status.states, [
    { id: page.page, bundle: "alpha", enabled: true }, { id: "tab:custom", bundle: "alpha", enabled: true },
    { id: "section:beta-settings", bundle: "dsh-beta", enabled: false },
    { id: "form:box", bundle: "@sample/package", enabled: true }, { id: "item:unknown" }
  ]);
  assert.doesNotMatch(JSON.stringify(await tray.choices()), /private/);
  const off = await tray.control(disable);
  assert.ok(off.ok && !off.states[0].enabled && !off.states[1].enabled);
  assert.ok((await tray.control(disable)).ok, "A repeated click never flips the state back");
  const on = await tray.control({ ...disable, enabled: true });
  assert.ok(on.ok && on.states[0].enabled && on.states[1].enabled);
  assert.deepEqual(changes, [["alpha", false], ["alpha", true]]);
});

test("read-only, missing, ambiguous, unpinned and host-owned bundles cannot be toggled", async () => {
  for (const rows of [
    [bundle("alpha", { readOnlyReason: "management-required" })],
    [bundle("alpha", { readOnlyReason: "protected" }), bundle("dsh-alpha")],
    [bundle("alpha", { availability: "missing" })],
    [bundle("alpha", { installed: false, availability: "installation" })],
    [bundle("alpha", { enabled: false, error: { code: "unsupported-platform" } })],
    [bundle("dsh-webdesk", { rows: [{ rowId: "alpha" }] })],
    [bundle("alpha", { rows: [{ moduleName: "dsh-webdesk" }] })],
    [bundle("alpha"), bundle("ambiguous", { rows: [{ rowId: "alpha" }] })]
  ]) {
    const { tray, changes } = hostTest([page], rows);
    assert.deepEqual((await tray.control(read)).states, [{ id: page.page }]);
    assert.equal((await tray.control(disable)).ok, false);
    assert.equal(changes.length, 0);
  }
  const { tray, changes, config } = hostTest([page], [bundle("alpha"), bundle("another")]);
  for (const request of [{ ...disable, id: "tab:other" }, { ...disable, bundle: "another" },
    { ...disable, enabled: 1 }, { ...disable, field: "active" }, { ...disable, bundle: "dsh-webdesk" }])
    assert.equal((await tray.control(request)).ok, false);
  config.trayShowPlugins = false;
  assert.equal((await tray.control(disable)).reason, "unsupported");
  assert.equal(changes.length, 0);
});

test("manual bundle selection survives disabled pages without retargeting old clicks", async () => {
  const { tray, config, changes, rows } = hostTest([page], [
    bundle("alpha"), bundle("@demo/other", { enabled: false }), bundle("locked", { readOnlyReason: "locked" })
  ]);
  config.trayPlugins = [{ ...page, bundle: "@demo/other" }];
  assert.deepEqual(await tray.choices(), { bundles: ["@demo/other", "alpha"], matches: [{ page: page.page, bundle: "alpha" }] });
  assert.equal((await tray.control(disable)).reason, "stale");
  assert.ok((await tray.control({ id: page.page, bundle: "@demo/other", enabled: true })).ok);
  rows.splice(1, 1);
  assert.deepEqual((await tray.control(read)).states, [{ id: page.page }]);
  assert.deepEqual(changes, [["@demo/other", true]]);
});

test("rejects stale and concurrent writes and distinguishes applied, failed and deferred changes", async () => {
  const { tray, changes, manager, config, rows } = hostTest();
  const first = tray.control(disable);
  assert.equal((await tray.control(disable)).reason, "busy");
  config.trayPlugins = [];
  assert.equal((await first).ok, false);
  assert.equal(changes.length, 0);
  config.trayPlugins = [page];
  manager.setBundleEnabled = async () => ({ application: "applied" });
  assert.equal((await tray.control(disable)).reason, "failed", "must confirm actual saved state");
  manager.setBundleEnabled = async () => ({ application: "overridden" });
  assert.equal((await tray.control(disable)).reason, "failed");
  manager.setBundleEnabled = async () => { rows[0].enabled = false; return { application: "restart-required" }; };
  assert.equal((await tray.control(disable)).restart, true);
  manager.setBundleEnabled = async () => { config.trayPlugins = []; return { application: "applied" }; };
  assert.equal((await tray.control({ ...disable, enabled: true })).reason, "stale");
});

test("only finite public choices are available in quick forms and never as switches", async () => {
  const { doc, config, tray } = fixture();
  const schema = doc.schema.refs;
  schema[1].dict.mode = 6;
  schema[6] = { type: "union", list: [7, 8] };
  schema[7] = { type: "const", value: "plain" };
  schema[8] = { type: "const", value: "detail" };
  doc.value.mode = "plain";
  assert.deepEqual(tray.catalog()[0].fields[1].choices.map(item => item.value), ["plain", "detail"]);
  config.trayPlugins = [{ ...pin, field: "mode" }];
  assert.equal((await tray.control({ ...request, field: "mode" })).reason, "unsupported");
  schema[8].meta = { secret: true };
  assert.equal(tray.catalog()[0].fields.length, 1);
});
