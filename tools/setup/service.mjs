// Starts, stops and looks at AGNTI's services through the computer's own service manager, always as the person and never as root.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { dirname, join } from "node:path";
import { launchAgent, systemdUnit } from "./files.mjs";

export const quiet = (program, args, { input, env } = {}) => {
  const r = spawnSync(program, args, { encoding: "utf8", input, env: { ...process.env, ...env }, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], timeout: 60_000 });
  return { ok: r.status === 0, out: r.stdout ?? "", err: (r.stderr ?? "").trim() || r.error?.message || "" };
};
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Waits until `is` says yes, looking twice a second, for so many seconds and one last look. */
export async function until(is, seconds) {
  for (const end = performance.now() + seconds * 1000; ;) {
    if (await is()) return true;
    if (performance.now() >= end) return false;
    await wait(500);
  }
}

const answers = (port, host) => new Promise((done) => {
  const s = connect({ port, host, timeout: 2000 });
  const end = (yes) => { s.destroy(); done(yes); };
  s.once("connect", () => end(true)).once("error", () => end(false)).once("timeout", () => end(false));
});
const canOpen = (port, host) => new Promise((done) => {
  const probe = createServer();
  probe.once("error", () => done(false));
  probe.listen(port, host, () => probe.close(() => done(true)));
});
/** A Mac lets a port be opened here that another program holds on every address, and takes that program's calls. So it is called first. */
export const free = async (port, host = "127.0.0.1") => !await answers(port, host) && await canOpen(port, host)
  // A browser asks for localhost at ::1 first, and would show what another program has there.
  && !(host === "127.0.0.1" && await answers(port, "::1"));

function mac({ home, uid }) {
  const file = (label) => join(home, "Library", "LaunchAgents", `${label}.plist`);
  const at = (label) => `gui/${uid}/${label}`;
  const running = (label) => quiet("launchctl", ["print", at(label)]).ok;
  const pid = (label) => /^\s*pid = (\d+)$/m.exec(quiet("launchctl", ["print", at(label)]).out)?.[1] ?? null;
  const stop = async (label) => {
    if (!running(label)) return true;
    quiet("launchctl", ["bootout", at(label)]);
    return await until(() => !running(label), 45);
  };
  return {
    kind: "mac", file, running, stop, pid,
    async start(label, spec) {
      if (!await stop(label)) return `the earlier ${label} would not stop`;
      try {
        mkdirSync(dirname(file(label)), { recursive: true });
        rmSync(file(label), { force: true });
        writeFileSync(file(label), launchAgent({ label, ...spec }), { mode: 0o600 });
      } catch (e) {
        // Some installers make this folder as the administrator, and it is then theirs.
        if (e.code !== "EACCES" && e.code !== "EPERM") throw e;
        return `${dirname(file(label))} belongs to somebody else. Make it yours with: sudo chown $(id -un) ~/Library/LaunchAgents   and run this again`;
      }
      // macOS 27 does not start a file with the mark of a download, which some apps put on all that is written in their Terminal.
      quiet("xattr", ["-d", "com.apple.quarantine", file(label)]);
      // One switched off by hand under Login Items stays off until it is allowed again.
      quiet("launchctl", ["enable", at(label)]);
      if (!quiet("launchctl", ["print", `gui/${uid}`]).ok) return "nobody is signed in at this Mac's own screen. Sign in there and run this again";
      // For a moment after one is stopped, macOS refuses to start it again.
      let r;
      for (let i = 0; i < 6; i++) {
        r = quiet("launchctl", ["bootstrap", `gui/${uid}`, file(label)]);
        if (r.ok || running(label)) return null;
        await wait(1000);
      }
      return `macOS refused it: ${r.err.split("\n")[0] || "no reason given"}. Open System Settings, General, Login Items & Extensions. If run.sh is off there, turn it on and run this again. If not, restart this Mac and run this again`;
    },
    async remove(label) { const ok = await stop(label); if (ok) rmSync(file(label), { force: true }); return ok; },
  };
}

function linux({ home }) {
  const file = (label) => join(home, ".config", "systemd", "user", `${label}.service`);
  const ctl = (...args) => quiet("systemctl", ["--user", ...args]);
  const running = (label) => ctl("is-active", "--quiet", label).ok;
  const stop = async (label) => { if (existsSync(file(label))) ctl("stop", label); return !running(label); };
  return {
    kind: "linux", file, running, stop,
    pid: (label) => ctl("show", "--property=MainPID", "--value", label).out.trim() || null,
    async start(label, spec) {
      mkdirSync(dirname(file(label)), { recursive: true });
      writeFileSync(file(label), systemdUnit(spec), { mode: 0o600 });
      for (const step of [["daemon-reload"], ["enable", label], ["restart", label]]) {
        const r = ctl(...step);
        if (!r.ok) return r.err || "the service manager refused it";
      }
      return null;
    },
    /** Whether it goes on when the person signs out. Asked for first, because many computers let a person say so for themselves. */
    stays() {
      const says = () => /^yes$/m.test(quiet("loginctl", ["show-user", String(process.getuid()), "--property=Linger", "--value"]).out);
      if (says()) return true;
      quiet("loginctl", ["--no-ask-password", "enable-linger"]);
      return says();
    },
    async remove(label) {
      if (existsSync(file(label))) ctl("disable", "--now", label);
      if (running(label)) return false;
      rmSync(file(label), { force: true }); ctl("daemon-reload");
      return true;
    },
  };
}

/** The service manager this computer has, or null when there is none for a person to use. */
export function services({ platform, home, uid }) {
  if (platform === "darwin") return mac({ home, uid });
  if (platform === "linux" && quiet("systemctl", ["--user", "show-environment"]).ok) return linux({ home });
  return null;
}
