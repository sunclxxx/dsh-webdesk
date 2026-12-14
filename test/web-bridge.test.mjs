import { it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { localWebEntry, serveWebBridge } from "../lib/web-bridge.js";

it("asks the scoped DSH WebServer for a fresh local browser entry and preserves legacy Connection support", () => {
  const origin = "http://127.0.0.1:3080";
  let count = 0;
  const ctx = {
    webServer: {}, connection: {},
    emit(subject, name, baseUrl, entries) {
      assert.equal(subject, this.webServer);
      assert.equal(name, "webserver/entry-url");
      assert.equal(baseUrl, origin);
      entries.push({ open: false, url: origin + "/unavailable" },
        { open: true, url: "invalid" }, { open: true, url: origin + "0/" },
        { open: true, url: "http://external.example:3080/" },
        { open: true, url: "http://user@127.0.0.1:3080/" });
      if (++count < 3) entries.push({ open: true, label: "dsh web", url: origin + "/?token=" + count });
    }
  };
  assert.equal(localWebEntry(ctx, origin), origin + "/?token=1");
  assert.equal(localWebEntry(ctx, origin), origin + "/?token=2");
  assert.equal(localWebEntry(ctx, origin), null);
  ctx.connection.authenticatedUrl = base => base + "/?token=legacy";
  assert.equal(localWebEntry(ctx, origin), origin + "/?token=legacy");
  assert.equal(count, 3);
});

it("offers the desktop connection only for local web profiles", () => {
  for (const origin of ["https://example.org:3080", "http://0.0.0.0:3080", "ftp://localhost:3080"]) {
    assert.equal(serveWebBridge({ origin, profile: "web" }), null);
  }
  assert.equal(serveWebBridge({ origin: "http://localhost:3080", profile: "../web" }), null);
});

it("rejects an invalid key, rotates the decision secret and keeps login URLs out of the descriptor",
  { skip: process.platform !== "win32", timeout: 10000 }, async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-webdesk-bridge-"));
    const saved = process.env.DSH_HOME;
    process.env.DSH_HOME = home;
    const file = path.join(home, "dsh-webdesk", "bridge-web-3080.json");
    const origin = "http://127.0.0.1:3080";
    const url = origin + "/?token=test-only";
    const secrets = [];
    let disconnected = 0;
    const errors = [];
    const bridge = serveWebBridge({
      profile: "web", origin, authenticatedUrl: () => url,
      onConnect: (_, secret) => secrets.push(secret),
      onDisconnect: () => disconnected++,
      onError: err => errors.push(err)
    });
    try {
      while (!fs.existsSync(file) && !errors.length) await delay(10);
      assert.deepEqual(errors, []);
      const record = fs.readFileSync(file, "utf8");
      assert.doesNotMatch(record, /http|token|secret/);
      const { key, pipe, pid } = JSON.parse(record);
      assert.equal(pid, process.pid);
      const connect = () => net.createConnection("\\\\.\\pipe\\" + pipe);
      const invalid = connect();
      invalid.write("x".repeat(64));
      await once(invalid, "close");
      assert.equal(secrets.length, 0);
      for (let n = 1; n <= 2; n++) {
        const socket = connect();
        socket.write(key);
        const [data] = await once(socket, "data");
        assert.deepEqual(JSON.parse(data), { url, secret: secrets.at(-1) });
        socket.destroy();
        while (disconnected < n) await delay(10);
      }
      assert.notEqual(secrets[0], secrets[1]);
      assert.deepEqual(errors, []);
      bridge.close();
      assert.ok(!fs.existsSync(file));
    } finally {
      bridge.close();
      if (saved === undefined) delete process.env.DSH_HOME;
      else process.env.DSH_HOME = saved;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
