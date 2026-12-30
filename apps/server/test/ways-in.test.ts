// Every way in which the app is opened today. None of them may ever be refused for its Host name.
// The names and addresses are ones kept for examples, in the place of real private ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";

const TAILNET = "https://mac.tailnet.example";
const WAYS: { way: string; host: string; origin: string; origins?: string[]; listen?: string }[] = [
  { way: "after setup, on the computer itself", host: "127.0.0.1", origin: "http://127.0.0.1" },
  { way: "the same, typed as a name", host: "localhost", origin: "http://localhost" },
  { way: "the same, over IPv6", host: "[::1]", origin: "http://[::1]" },
  { way: "setup phone: the private network's name, passed on as it is", host: "mac.tailnet.example", origin: TAILNET, origins: [TAILNET] },
  { way: "the same, after the computer got another name there", host: "mac-1.tailnet.example", origin: "https://mac-1.tailnet.example", origins: [TAILNET] },
  { way: "the private network set up by hand, with nothing in the settings", host: "mac.tailnet.example", origin: TAILNET },
  { way: "its short name", host: "mac", origin: "http://mac", listen: "0.0.0.0" },
  { way: "its address", host: "198.51.100.7", origin: "http://198.51.100.7", listen: "0.0.0.0" },
  { way: "a home network, by address", host: "192.0.2.20", origin: "http://192.0.2.20", listen: "0.0.0.0" },
  { way: "a home network, by the Mac's own name", host: "macbook.home.example", origin: "http://macbook.home.example", listen: "0.0.0.0" },
  { way: "a home network, by the router's name for it", host: "macbook.fritz.box", origin: "http://macbook.fritz.box", listen: "0.0.0.0" },
  { way: "a proxy that keeps the name, listed in the settings", host: "agnti.example.com", origin: "https://agnti.example.com", origins: ["https://agnti.example.com"] },
  { way: "a proxy that keeps the name, not listed", host: "agnti.example.com", origin: "https://agnti.example.com" },
  { way: "a proxy that puts its own name for AGNTI", host: "agnti-box", origin: "https://agnti.example.com", origins: ["https://agnti.example.com"], listen: "0.0.0.0" },
];

for (const { way, host, origin, origins, listen } of WAYS) {
  // macOS asks its owner about each program that listens to the whole network. A test must not put that question.
  const skip = listen !== undefined && process.platform === "darwin";
  test(`the owner gets in: ${way}`, { skip }, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "agnti-ways-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const s = await startServer({ dataDir: join(dir, "data"), port: 0, host: listen ?? "127.0.0.1", allowedOrigins: origins ?? [], aiEnv: {} });
    try {
      const a = s.server.address() as { port: number };
      // A proxy at the usual port sends a name alone; opened directly, the port is part of it.
      const at = origin.startsWith("https:") ? "" : `:${a.port}`;
      const ask = (method: string, path: string, body: unknown, headers: Record<string, string> = {}) => new Promise<{ status: number; cookie: string }>((ok, no) => {
        const text = body === undefined ? "" : JSON.stringify(body);
        const r = request({ host: "127.0.0.1", port: a.port, path, method, headers: { "X-AGNTI": "1", Host: `${host}${host === "agnti-box" ? `:${a.port}` : at}`, Origin: `${origin}${at}`, ...(body === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }), ...headers } }, (reply) => {
          reply.resume();
          reply.on("end", () => ok({ status: reply.statusCode ?? 0, cookie: String(reply.headers["set-cookie"]?.[0] ?? "").split(";")[0]! }));
        });
        r.on("error", no);
        r.end(text);
      });
      const code = readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8").trim();
      const signedIn = await ask("POST", "/api/session", { code });
      assert.equal(signedIn.status, 200);
      assert.equal((await ask("GET", "/api/projects", undefined, { Cookie: signedIn.cookie })).status, 200);
      assert.equal((await ask("POST", "/api/records", { text: "A note." }, { Cookie: signedIn.cookie })).status, 201);
    } finally { await s.close(); }
  });
}
