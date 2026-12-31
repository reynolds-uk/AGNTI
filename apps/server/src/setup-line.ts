// How AGNTI's own set-up is started in Terminal, for the sign-in page of the computer it runs on.
import { existsSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";

/** "~/agnti/setup", or null where this copy was not set up that way. */
export function setupLine(app: string, home = homedir()): string | null {
  const path = join(app, "setup");
  if (!existsSync(path)) return null;
  const short = path.startsWith(`${home}/`) ? `~/${path.slice(home.length + 1)}` : path;
  return /^[A-Za-z0-9_./~@+-]+$/.test(short) ? short : `'${path.replace(/'/g, "'\\''")}'`;
}

const OWN = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;
/** Whether a request comes from a browser on this computer, and through nothing that passes others' requests on. */
export function fromHere(req: Pick<IncomingMessage, "headers"> & { socket: { remoteAddress?: string } }): boolean {
  const from = req.socket.remoteAddress ?? "";
  return (from === "::1" || /^(?:::ffff:)?127\./.test(from)) && OWN.test(req.headers.host ?? "")
    && !Object.keys(req.headers).some((h) => h === "forwarded" || h === "via" || h.startsWith("x-forwarded"));
}
