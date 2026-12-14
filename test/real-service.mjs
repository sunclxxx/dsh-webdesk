import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

async function until(predicate, message) {
  for (let i = 0; i < 250; i++) {
    if (predicate()) return;
    await delay(100);
  }
  throw new Error(message);
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

// Use only the disposable profile's pipe. A preview exercises the real HTTP
// admission path and receipt without asking a model or posting a system toast.
async function checkTrayDecision(bridge, origin, cookie) {
  const { pipe, key } = JSON.parse(fs.readFileSync(bridge, "utf8"));
  const socket = net.createConnection("\\\\.\\pipe\\" + pipe);
  const lines = createInterface({ input: socket });
  let welcome, requestId;
  lines.on("line", line => {
    if (!welcome) welcome = JSON.parse(line);
    else if (line.startsWith("__DSH_WEBDESK_NOTIFY__ ")) {
      const data = JSON.parse(line.slice(line.indexOf(" ") + 1));
      if (data.kind === "approval") requestId = data.requestId;
    }
  });
  const post = (path, body, headers) => fetch(origin + "/dsh-webdesk/api/" + path, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(5000)
  });
  try {
    socket.write(key);
    await until(() => welcome, "Missing isolated tray handshake");
    assert.ok(new URL(welcome.url).origin === origin);
    const native = { "x-dsh-webdesk-secret": welcome.secret };
    const invalid = { "x-dsh-webdesk-secret": "wrong", cookie, origin };
    const blocked = await post("test-notify", { kind: "approval" }, native);
    assert.ok([401, 403].includes(blocked.status));
    const preview = await post("test-notify", { kind: "approval" }, { cookie, origin });
    assert.equal((await preview.json()).delivered, true);
    await until(() => requestId, "No approval preview on the isolated pipe");
    const decision = { requestId, decision: "reject" };
    assert.equal((await post("decision", decision, invalid)).status, 403);
    const receipt = await post("decision", decision, native);
    assert.equal(receipt.status, 200);
    assert.deepEqual(await receipt.json(), { ok: true, resolved: true, decision: "reject" });
    return native;
  } finally {
    lines.close();
    socket.destroy();
  }
}

// Run only against a disposable DSH_HOME. Use a real local DSH distribution,
// with a fresh profile and no model calls, shortcuts or toast registration.
export async function testServices(t, { root, home, exe, cli, measure }) {
  const runtime = path.join(home, "dsh-webdesk");
  const profile = path.join(home, "profiles", "web");
  const pkg = path.join(profile, "node_modules", "dsh-webdesk");
  fs.mkdirSync(pkg, { recursive: true });
  for (const item of ["package.json", "lib", "cordis.patch.yml"])
    fs.cpSync(path.join(root, item), path.join(pkg, item), { recursive: true });
  fs.mkdirSync(path.join(pkg, "native"));
  fs.copyFileSync(path.join(root, "native", "tray.ico"), path.join(pkg, "native", "tray.ico"));
  fs.writeFileSync(path.join(profile, "package.json"), JSON.stringify({
    name: "webdesk-test", private: true,
    dependencies: { "fixture-a": "1.0.0", "fixture-b": "1.0.0", "dsh-webdesk": JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).version },
    dsh: { profile: { bundles: ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-webdesk", "fixture-a", "fixture-b"] } }
  }));
  // Disposable DSH entries declare ordinary live settings, with no tray-specific code.
  const schema = createRequire(cli).resolve("@deepseek-ai/schemastery");
  for (const name of ["fixture-a", "fixture-b", "fixture-form"]) {
    const folder = path.join(profile, "node_modules", name);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "package.json"), JSON.stringify({ name, version: "1.0.0", main: "index.cjs",
      dsh: { manifestVersion: 1, bundle: { patch: "./cordis.patch.yml" } } }));
    fs.writeFileSync(path.join(folder, "index.cjs"), `
      const z = require(${JSON.stringify(schema)});
      exports.Config = z.object({
        active: z.boolean().default(${name === "fixture-b"}).volatile(),
        mode: z.union(["simple", "detail"]).default("simple").volatile()
      });
      exports.apply = ctx => {
        const log = ${JSON.stringify(path.join(home, name + "-"))} + process.pid + ".txt";
        const record = state => require("node:fs").appendFileSync(log, state);
        ctx.effect(() => { record("1"); return () => record("0"); });
      };
    `);
    const rowId = name === "fixture-b" ? "fixture-control" : name;
    if (name !== "fixture-form") fs.writeFileSync(path.join(folder, "cordis.patch.yml"),
      "- insert:\n    - id: " + rowId + "\n      name: " + name + "\n");
    else fs.appendFileSync(path.join(pkg, "cordis.patch.yml"), `\n    - id: ${name}\n      name: '${name}'\n`);
  }
  const client = path.join(pkg, "lib", "client.js");
  const select = "wctx.uiWorkspace.openSession(data.id);";
  const code = fs.readFileSync(client, "utf8");
  assert.ok(code.includes(select));
  // Fixtures use host slots only. 0.3 replaced the old tab slot with the
  // plugin manager's pages and introduced grouped General preferences.
  const settings = `
      for (const [name, id, key] of [
        ["settings.section", "fixture-a", "section:fixture-a"],
        ["settings.section", "fixture-b", "section:fixture-b"],
        ["settings.section", "fixture-third", "section:fixture-third"],
        ["settings.plugins.tab", "fixture-tab", "tab:fixture-tab"],
        ["settings.general.item", "fixture-item", "item:fixture-item"],
        ["settings.general.group.notifications.item", "fixture-inbox", "group:notifications#fixture-inbox"]
      ]) {
        ctx.slots.inject(name, () => ctx.slots.register(
          { name, id, order: 91, label: () => id, inject: () => ({ pageKey: key }),
            ...(id === "fixture-third" && ctx.slots.factory?.("settings.section.view")
              ? { children: { "fixture.detail": { kind: "single", scope: "root" } } } : {}) },
          ({ pageKey, close }) => h("button", {
            id: "test-" + pageKey, onClick: () => { localStorage.setItem("test-page", pageKey); close(); }
          }, id)
        ));
      }
      window.webdeskTestSlot = name => !!ctx.slots.spec(name);
      for (const [name, identity, pageKey] of [
        ["plugins.item", { id: "fixture-a", label: "Fixture config", order: 92 }, "plugin:fixture-a"],
        ["plugins.bundle.config", { key: "fixture-a" }, "bundle:fixture-a"],
        ["plugins.row.config", { key: "fixture-b#fixture-control" }, "row:fixture-b#fixture-control"]
      ]) {
        ctx.slots.inject(name, () => ctx.slots.register(
          { name, ...identity, inject: () => ({ pageKey }) },
          ({ pageKey, view, form }) => {
            if (view !== "page") return null;
            if (name === "plugins.bundle.config" ? form !== undefined :
                form?.state?.status !== "ready" || typeof form.mutate !== "function") return null;
            return h("button", { id: "test-" + pageKey, onClick: () => {
              localStorage.setItem("test-page", pageKey);
              window.chrome.webview.postMessage("webdesk.page.close");
            } }, pageKey);
          }
        ));
      }
  `;
  fs.writeFileSync(client, code.replace(select, select + " window.webdeskTestSelected = data.id;")
    .replace("function apply(ctx) {", "function apply(ctx) {" + settings));
  const marker = path.join(home, "services.txt");
  // Register two inert promises in the real job registry of the isolated managed
  // instance. Short jobs exercise event delivery between reconciliation ticks.
  const host = path.join(pkg, "lib", "index.js");
  const plugin = fs.readFileSync(host, "utf8");
  const hook = 'ctx.inject(["jobs"], jctx => {';
  assert.ok(plugin.includes(hook));
  const readySessions = path.join(home, "test-sessions.txt");
  const withSessions = plugin.replace('  const activeTurns = new Set();', `
    if (!launchedByWebDesk) ctx.inject(["sessionController"], sc => {
      Promise.resolve(sc.get("loader")?.await?.()).then(async () => {
        for (const id of ["webdesk-fixture-1","webdesk-fixture-2"]) {
          await sc.sessionController.create({ sessionId: id, cwd: process.cwd() });
        }
        mark(${JSON.stringify(readySessions)}, "ready");
      }).catch(e => mark(${JSON.stringify(readySessions)}, e.name));
    });
    const activeTurns = new Set();
  `);
  fs.writeFileSync(host, withSessions.replace(hook, hook + `
    if (launchedByWebDesk) {
      // This empty profile has no agent composition to control unowned jobs.
      jctx.jobs.attachController("webdesk-test");
      setTimeout(() => {
        for (const ms of [500, 1000]) {
          jctx.jobs.start({
            kind: "test", label: "WebDesk counter fixture",
            run: () => ({ done: delay(ms, { status: "completed" }), cancel() {} })
          });
        }
      }, 700);
    }
  `));
  fs.appendFileSync(host,
    '\nimport { appendFileSync as mark } from "node:fs";\nmark(' + JSON.stringify(marker) + ', process.pid+"\\n");\n');
  const pids = () => fs.existsSync(marker) ? fs.readFileSync(marker, "utf8").trim().split(/\s+/).map(Number) : [];
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const bridge = path.join(runtime, "bridge-web-" + port + ".json");
  const logPath = path.join(runtime, "dsh-webdesk.log");
  const log = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
  fs.writeFileSync(path.join(runtime, "settings.json"), JSON.stringify({ port, silentStart: "always" }));
  const env = { ...process.env, DSH_HOME: home, DSH_WEBDESK_TEST_CLI: path.resolve(cli) };
  delete env.DSH_WEBDESK_LAUNCHER;
  delete env.DSH_WEBDESK_IPC_SECRET;
  const opts = { env, cwd: home, windowsHide: true, stdio: "ignore" };
  const signal = flag => execFileSync(exe, [flag], { ...opts, timeout: 5000 });
  const server = spawn(process.execPath, [cli, "--profile", "web", "--no-open", "--host", "127.0.0.1",
    "--port", String(port)], { ...opts, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  server.stdout.on("data", chunk => { output += chunk; });
  server.stderr.on("data", chunk => { output += chunk; });
  let tray;
  try {
    await until(() => server.exitCode !== null || (fs.existsSync(bridge) && /dsh web: http/.test(output)),
      "Missing local bridge or service announcement");
    assert.equal(server.exitCode, null);
    const address = output.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\S+)/)?.[1];
    assert.ok(address?.startsWith(origin + "/"));
    const login = await fetch(address, { redirect: "manual" });
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    const icon = await fetch(origin + "/dsh-webdesk/api/icon.png", { headers: { cookie, origin } });
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await icon.arrayBuffer()), fs.readFileSync(path.join(runtime, "app-256.png")));
    const state = async () => {
      const res = await fetch(origin + "/dsh-webdesk/api/state", { headers: { cookie, origin } });
      assert.equal(res.status, 200);
      return (await res.json()).runtime;
    };
    assert.equal((await state()).canAttach, true);
    const options = await fetch(origin + "/dsh-webdesk/api/tray-options", { headers: { cookie, origin } });
    const forms = (await options.json()).forms.filter(row => row.ns.startsWith("fixture-"));
    assert.equal(forms.length, 3, "Expected DSH live form metadata");
    assert.ok(forms.every(form => form.fields.length === 2 && form.fields[0].key === "active" && form.fields[1].choices.length === 2));
    assert.equal(JSON.parse(fs.readFileSync(bridge)).pid, server.pid);
    assert.doesNotMatch(fs.readFileSync(bridge, "utf8"), /token=|secret|https?:/);
    tray = spawn(exe, ["--no-open"], opts);
    await until(() => /已就绪|ERROR/.test(log()), "WebDesk did not connect");
    assert.ok(log().includes("复用当前终端"));
    assert.equal((await state()).attached, true);
    assert.deepEqual(pids(), [server.pid]);
    signal("--stop");
    await until(() => tray.exitCode !== null, "Tray did not stop");
    assert.equal((await state()).attached, false);
    assert.equal(server.exitCode, null);
    t.diagnostic("One terminal backend remained responsive after the tray disconnected");
    const previousSecret = await checkTrayDecision(bridge, origin, cookie);
    assert.equal((await state()).attached, false);
    const expired = await fetch(origin + "/dsh-webdesk/api/decision", {
      method: "POST", headers: previousSecret, body: "{}"
    });
    assert.equal(expired.status, 403);
    t.diagnostic("Verified owner-only preview, cookie-free tray rejection and credential expiry on disconnect");
    await until(() => fs.existsSync(readySessions), "No session creation callbacks");
    assert.equal(fs.readFileSync(readySessions, "utf8"), "ready");
    await measure(address);
    t.diagnostic("Verified public DSH form descriptors in a clean profile");
    assert.equal((await state()).attached, false);
    const bytes = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      "(Get-Process -Id " + server.pid + ").PrivateMemorySize64"], { windowsHide: true, encoding: "utf8" });
    t.diagnostic("After closing the real dsh web page, backend privateMiB=" + (Number(bytes) / 1048576).toFixed(1));
    const next = net.createServer();
    await new Promise((resolve, reject) => next.once("error", reject).listen(0, "127.0.0.1", resolve));
    const secondPort = next.address().port;
    await new Promise(resolve => next.close(resolve));
    fs.writeFileSync(path.join(runtime, "settings.json"), JSON.stringify({ port: secondPort, silentStart: "always",
      notifyEnabled: false, trayPlugins: [{ page: "bundle:fixture-a", label: "Fixture A" },
        { page: "row:fixture-b#fixture-control", label: "Fixture B" }] }));
    const previous = log().length;
    tray = spawn(exe, ["--no-open"], opts);
    await until(() => /已就绪|ERROR/.test(log().slice(previous)), "WebDesk did not start its own backend");
    assert.ok(log().slice(previous).includes("已就绪"));
    assert.equal(pids().length, 2);
    await until(() => log().slice(previous).includes("[PROBE] scoped metrics ready"), "Missing live tray readings");
    const jobCounts = () => [...log().slice(previous).matchAll(/\[PROBE\] jobs=(\d+)/g)].map(m => m[1]).join("");
    await until(() => jobCounts().includes("01210"), "Unexpected DSH job counts " + jobCounts());
    t.diagnostic("Verified the managed PID, private bytes, zero WebViews and DSH job counts 0-1-2-1-0");
    const trayResult = () => log().slice(previous).match(/\[PROBE\] tray plugins (.+)/)?.[1];
    await until(trayResult, "Missing tray plugin result");
    assert.equal(trayResult(), "OK");
    const owned = pids()[1];
    assert.ok(alive(owned));
    for (const name of ["fixture-a", "fixture-b"]) {
      const activity = fs.readFileSync(path.join(home, name + "-" + owned + ".txt"), "utf8");
      assert.equal(activity, "101", name + " must load, unload and load again");
    }
    t.diagnostic("Both tray bundle switches unloaded and restored DSH bundles without opening a WebView");
    const waitForProbe = async marker => {
      await until(() => {
        const probe = log().slice(previous);
        const failure = probe.match(/\[PROBE\] frontend failed (.+)/);
        if (failure) assert.fail(failure[1]);
        return probe.includes("[PROBE] " + marker);
      }, "Missing frontend probe: " + marker);
    };
    await waitForProbe("ready for release signal");
    assert.ok(log().slice(previous).includes("[PROBE] hidden editor released"));
    const released = log().slice(previous).match(/\[PROBE\] (settings-only release OK .+ -> 0 MiB)/);
    assert.ok(released);
    t.diagnostic(released[1]);
    signal("--no-open");
    signal("--release");
    await waitForProbe("frontend released");
    assert.deepEqual(pids(), [server.pid, owned]);
    assert.ok(alive(owned));
    t.diagnostic("Verified hidden settings cleanup, visible editor retention, settings-only tray release and full CLI release with all WebView2 PIDs gone");
    // This PID was recorded by our own disposable profile. Exercise unexpected exit.
    const offset = log().length;
    process.kill(owned);
    await until(() => log().slice(offset).includes("已恢复受管服务"), "No automatic recovery after crash");
    const replacement = pids()[2];
    assert.equal(pids().length, 3);
    assert.ok(replacement !== owned && alive(replacement) && !alive(owned));
    assert.ok(alive(server.pid));
    signal("--stop");
    await until(() => tray.exitCode !== null && !alive(replacement), "Owned service did not stop");
    await delay(2400);
    assert.equal(pids().length, 3);
    t.diagnostic("Recovered the failed managed backend once. Manual exit did not restart it");
    assert.equal(server.exitCode, null);
    t.diagnostic("Silent repeat launch and release retained the owned PID. Stop ended only that PID");
    assert.doesNotMatch(log(), /[?&]token=[a-z0-9]{12}/i);
  } catch (err) {
    t.diagnostic("Service exit=" + server.exitCode + ", plugin loads=" + pids().length +
      ", local bridge=" + fs.existsSync(bridge) + ", ready=" + log().includes("已就绪"));
    throw err;
  } finally {
    if (tray?.exitCode === null) tray.kill();
    if (server.exitCode === null) server.kill();
  }
}
