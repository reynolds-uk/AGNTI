// Starts, stops and looks at AGNTI's services through the computer's own service manager, always as the person and never as root.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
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
      mkdirSync(dirname(file(label)), { recursive: true });
      writeFileSync(file(label), launchAgent({ label, ...spec }), { mode: 0o600 });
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
      return r.err || "the service manager refused it";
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
