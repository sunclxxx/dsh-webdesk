import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { getRuntimeDir, isValidProfile } from "./defaults.js";

// Ask the same WebServer instance that DSH uses at startup. Never send a
// different origin (e.g. an advertised public address) to the local tray.
export function localWebEntry(ctx, origin) {
  const entries = [];
  if (typeof ctx.connection.authenticatedUrl === "function") {
    // Older hosts issued the URL on Connection itself.
    entries.push({ open: true, url: ctx.connection.authenticatedUrl(origin) });
  } else {
    ctx.emit(ctx.webServer, "webserver/entry-url", origin, entries);
  }
  for (const entry of entries) {
    if (entry?.open !== true || typeof entry.url !== "string") continue;
    try {
      const address = new URL(entry.url);
      if (["http:", "https:"].includes(address.protocol) && address.origin === origin &&
          !address.username && !address.password) return address.href;
    } catch { /* Never include a malformed credential-bearing URL in logs. */ }
  }
  return null;
}

// A terminal-owned dsh web can share its event stream with the local WebDesk
// process. Only the temporary rendezvous key lives on disk. The browser URL
// and decision secret are sent over the authenticated pipe.
export function serveWebBridge({ profile, origin, authenticatedUrl, onConnect, onDisconnect, onError }) {
  const url = new URL(origin);
  if (!isValidProfile(profile) || !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname) ||
      !["http:", "https:"].includes(url.protocol) || !url.port) return null;

  const port = Number(url.port);
  const dir = getRuntimeDir();
  const record = path.join(dir, "bridge-" + profile.toLowerCase() + "-" + port + ".json");
  const key = crypto.randomBytes(32).toString("hex");
  const pipe = "dsh-webdesk-" + crypto.randomUUID();
  let active;
  let closed = false;
  const connections = new Set();
  const server = net.createServer(socket => {
    connections.add(socket);
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      connections.delete(socket);
      if (active === socket) {
        active = null;
        onDisconnect();
      }
    });
    socket.setTimeout(3000, () => socket.destroy());
    let input = "";
    socket.on("data", function handshake(chunk) {
      input += chunk.toString("ascii");
      if (input.length > key.length || active) return socket.destroy();
      if (input.length < key.length) return;
      if (!crypto.timingSafeEqual(Buffer.from(input), Buffer.from(key))) return socket.destroy();
      socket.off("data", handshake);
      socket.setTimeout(0);
      try {
        const secret = crypto.randomBytes(32).toString("hex");
        const entry = authenticatedUrl();
        if (!entry) throw new Error("No local dsh web entry available");
        const address = new URL(entry);
        if (address.origin !== url.origin || address.username || address.password)
          throw new Error("Unexpected dsh service origin");
        active = socket;
        socket.write(JSON.stringify({ url: address.href, secret }) + "\n");
        onConnect(socket, secret);
      } catch (err) {
        socket.destroy();
        onError(err);
      }
    });
  });

  function close() {
    if (closed) return;
    closed = true;
    process.off("exit", close);
    for (const socket of connections) socket.destroy();
    if (server.listening) server.close();
    try {
      if (JSON.parse(fs.readFileSync(record, "utf8")).pipe === pipe) fs.unlinkSync(record);
    } catch (err) {
      if (err.code !== "ENOENT") onError(err);
    }
  }

  server.on("error", err => { close(); onError(err); });
  server.listen("\\\\.\\pipe\\" + pipe, () => {
    if (closed) return server.close();
    const tmp = record + "." + pipe + ".tmp";
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ pid: process.pid, pipe, key }), { mode: 0o600, flag: "wx" });
      fs.renameSync(tmp, record);
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch {}
      close();
      onError(err);
    }
  });
  process.once("exit", close);
  server.unref();
  return { port, close };
}
