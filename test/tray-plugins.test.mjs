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
    async mutate(ns, ops, expectedRevision) {
      assert.equal(ns, doc.ns);
      assert.equal(expectedRevision, doc.revision);
      assert.deepEqual(ops, [{ op: "set", path: ["active"], value: true }]);
      this.writes++;
      doc.value.active = true;
      doc.revision++;
    }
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

test("pins carry only slot identities, labels and optional simple keys", () => {
  assert.deepEqual(trayPlugins([
    { ...pin, label: " My\npage ", url: "https://example.org", value: true },
    { page: "tab:x", field: "constructor" }, { page: "item:pref" }, { page: "form:extra", field: "one.two" },
    { page: "section:dsh-webdesk" }, { page: "tab:all" }, { page: "webdesk:manage" }, { page: "tab:" },
    { page: "https://example.org" }, { page: "section:bad key" }
  ]), [pin, { page: "tab:x", label: "x" }, { page: "item:pref", label: "pref" }, { page: "form:extra", label: "extra" }]);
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
  assert.equal((await tray.control(request)).reason, "missing");
  assert.equal(service.writes, 0);
});

test("one malformed host descriptor cannot hide unrelated public settings", () => {
  const { doc, documents, tray } = fixture();
  documents.unshift({ ...doc, ns: "incomplete", secrets: {} });
  assert.deepEqual(tray.catalog(), [{ ns: "alpha", fields: [{ key: "active", label: "Active" }] }]);
});

test("one explicit boolean is writable with its host revision and confirmed by a fresh read", async () => {
  const { service, tray, config } = fixture();
  assert.deepEqual(await tray.control(request), { ok: true, enabled: false, revision: 12, label: "Active" });
  for (const patch of [{ id: "tab:alpha" }, { field: "other" }, { enabled: 1 }, { revision: 10 }])
    assert.equal((await tray.control({ ...request, enabled: true, revision: 12, ...patch })).ok, false);
  assert.equal(service.writes, 0);
  const changed = tray.control({ ...request, enabled: true, revision: 12 });
  assert.equal((await tray.control(request)).reason, "busy");
  assert.deepEqual(await changed, { ok: true, enabled: true, revision: 13, label: "Active" });
  config.trayShowPlugins = false;
  assert.equal((await tray.control({ ...request, enabled: false, revision: 13 })).reason, "unsupported");
  assert.equal(service.writes, 1);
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
  assert.equal((await tray.control({ ...request, field: "mode" })).reason, "missing");
  schema[8].meta = { secret: true };
  assert.equal(tray.catalog()[0].fields.length, 1);
});

test("revoking an in-flight pin never publishes a stale confirmation", async () => {
  const { config, tray } = fixture();
  const result = tray.control({ ...request, revision: 12, enabled: true });
  config.trayPlugins = [];
  assert.equal((await result).reason, "missing");
});
