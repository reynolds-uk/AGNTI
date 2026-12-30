// Lets the person's own phone reach AGNTI through Tailscale: an https address only devices in their own private network
// can open. Never the open internet, and never in place of something else that is already served there.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { asTyped } from "../files.mjs";
import { quiet } from "../service.mjs";

export const NAME = "Tailscale";
export const PAGE = "https://tailscale.com/download";
const DNS_PAGE = "https://login.tailscale.com/admin/dns";
const PLACES = ["/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/usr/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"];
// The Mac app holds its command too, and answers as one when told to.
const AS_COMMAND = { TAILSCALE_BE_CLI: "1" };
const ask = (ts, args) => quiet(ts, args, { env: AS_COMMAND });

const json = (r) => { if (!r.ok) return null; try { return JSON.parse(r.out.trim() || "{}") ?? {}; } catch { return null; } };

/** The one that is connected, where there are several: a command left by an earlier way of installing it knows nothing of the app. */
export const connected = (here, status) => here.find((p) => status(p)?.BackendState === "Running") ?? here[0] ?? null;
function program() {
  const here = [...(ask("tailscale", ["version"]).ok ? ["tailscale"] : []), ...PLACES.filter((p) => existsSync(p))];
  return connected(here, (p) => json(ask(p, ["status", "--json"])));
}

/** This computer's own name there, or the reason there is none. */
export function nameOf(status) {
  if (status === null || status.BackendState !== "Running") return { problem: `${NAME} is not connected. Open it, sign in, and run this again.` };
  const host = String(status.Self?.DNSName ?? "").replace(/\.$/, "").toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return { problem: `${NAME} gives this computer no name. Turn on MagicDNS at ${DNS_PAGE}, and run this again.` };
  if (!Array.isArray(status.CertDomains) || status.CertDomains.length === 0) return { host, problem: `${NAME} has HTTPS certificates off. Turn on MagicDNS and HTTPS certificates at ${DNS_PAGE}, and run this again.` };
  return { host };
}

/** What is served on the https port now: nothing, AGNTI or something else (null when it cannot be told), whether the whole internet can open it, and whether AGNTI is among what it leads to. */
export function servedNow(serve, host, port) {
  if (serve === null) return { what: null, internet: false, reaches: false };
  const internet = Object.entries(serve.AllowFunnel ?? {}).some(([at, on]) => on === true && at.endsWith(":443"));
  const web = Object.entries(serve.Web ?? {}).filter(([at]) => at.endsWith(":443"));
  if (web.length === 0) return { what: serve.TCP?.["443"] === undefined ? "nothing" : "other", internet, reaches: false };
  const all = web.flatMap(([at, w]) => Object.entries(w?.Handlers ?? {}).map(([path, h]) => ({ at, path, to: h?.Proxy })));
  const ours = all.length === 1 && all[0].at === `${host}:443` && all[0].path === "/" && all[0].to === `http://127.0.0.1:${port}`;
  // Beside something else, or under another path, AGNTI can still be reached.
  const reaches = all.some(({ to }) => new RegExp(`^(https?(\\+insecure)?://)?(127\\.0\\.0\\.1|localhost|\\[::1\\]):${port}(/|$)`).test(String(to ?? "")));
  return { what: ours ? "agnti" : "other", internet, reaches };
}

const served = (ts, host, port) => servedNow(json(ask(ts, ["serve", "status", "--json"])), host, port);

/** Whether AGNTI can be served here, and why not. */
export function look(port) {
  const ts = program();
  if (ts === null) return { problem: `This uses ${NAME}, which is free for one person and is not on this computer. Get it from ${PAGE} for the computer and the phone, sign in to both, and run this again.` };
  const name = nameOf(json(ask(ts, ["status", "--json"])));
  if (name.problem) return name;
  const now = served(ts, name.host, port);
  const problem = now.what === null ? `${NAME} would not say what it serves now, so nothing was changed.`
    : now.internet ? `${NAME} has this computer's https address open to the whole internet. Turn that off first: ${asTyped(ts, homedir())} funnel --https=443 off. Nothing was changed.`
    : now.what === "other" ? `${NAME} already serves something else on this computer's https address. AGNTI does not take its place, so nothing was changed.` : undefined;
  return { ts, host: name.host, now: now.what, problem };
}

/** Serves AGNTI to the person's own devices. What the program says is shown, because it may ask for something. */
export function open({ ts, host }, port) {
  const r = spawnSync(ts, ["serve", "--bg", "--https=443", `http://127.0.0.1:${port}`], { stdio: ["ignore", "inherit", "inherit"], timeout: 120_000, env: { ...process.env, ...AS_COMMAND } });
  const now = served(ts, host, port);
  return r.status === 0 && now.what === "agnti" && !now.internet ? null : `${NAME} did not take it. What it said is above.`;
}

/** Stops serving AGNTI, and nothing else. Gives null when it is no longer served, else what the person should know. */
export function close(port) {
  const ts = program();
  const unsure = (why) => `${why}, so AGNTI may still be reached through it. Look with: ${asTyped(ts ?? "tailscale", homedir())} serve status`;
  if (ts === null) return unsure(`${NAME}'s command was not found`);
  const { host } = nameOf(json(ask(ts, ["status", "--json"])));
  const before = served(ts, host, port);
  if (before.what === null) return unsure(`${NAME} would not say what it serves`);
  if (!before.reaches) return null;
  if (before.what === "agnti") {
    if (before.internet) ask(ts, ["funnel", "--https=443", "off"]);
    ask(ts, ["serve", "--https=443", "off"]);
  }
  const after = served(ts, host, port);
  if (after.what === null) return unsure(`${NAME} would not say what it serves`);
  return after.reaches ? `${NAME} still leads to AGNTI${after.internet ? ", from the whole internet" : ""}${before.what === "agnti" ? "" : ", beside something else that it serves"}. Look with: ${asTyped(ts, homedir())} serve status` : null;
}
