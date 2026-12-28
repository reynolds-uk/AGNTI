// The command that starts Goose over ACP inside the sandbox, talking to AGNTI's gateway (order R1).
// The gateway key is never on a command line (Review M2): the shell copies it from the job's own
// variable AGNTI_GATEWAY_KEY, which agnti-priv hands the job from a root-only file.
// Every other setting is plain, checked here, and quoted.
import { profileFor } from "./profiles.ts";

export interface GooseLaunch {
  /** Absolute path of the pinned goose program, inside a root-owned folder agnti-priv lets jobs read. */
  bin: string;
  /** The gateway's jobs door on loopback: the job's only way to a model. */
  gatewayPort: number;
  /** The one model this job uses; the gateway key allows it and nothing else the job did not ask for. */
  model: string;
  /** The most tokens one reply may ask for; the gateway refuses more than the key's own limit. */
  maxTokens: number;
}

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;
const PLAIN_PATH = /^\/[A-Za-z0-9._/-]+$/;

function quote(word: string): string {
  return `'${word.replace(/'/g, `'\\''`)}'`;
}

/** ["/bin/sh", "-c", "<settings> exec <goose> acp"]. Throws on anything that is not plain. */
export function gooseAcpArgv(o: GooseLaunch): string[] {
  if (!PLAIN_PATH.test(o.bin) || o.bin.split("/").includes("..")) throw new Error("goose: the program must be a plain absolute path");
  if (!Number.isInteger(o.gatewayPort) || o.gatewayPort < 1 || o.gatewayPort > 65535) throw new Error("goose: bad gateway port");
  if (!MODEL.test(o.model)) throw new Error("goose: bad model name");
  if (!Number.isInteger(o.maxTokens) || o.maxTokens < 1 || o.maxTokens > 32768) throw new Error("goose: max tokens must be 1 to 32768");
  const acp = profileFor("goose", o.bin).acp;
  if (acp === null) throw new Error("goose: no ACP command");
  const settings = [
    "GOOSE_PROVIDER=openai",
    `OPENAI_HOST=${quote(`http://127.0.0.1:${o.gatewayPort}`)}`,
    "OPENAI_BASE_PATH=v1/chat/completions",
    `GOOSE_MODEL=${quote(o.model)}`,
    `GOOSE_MAX_TOKENS=${o.maxTokens}`,
    // Ask before every tool; the helper answers from the job's authority, and this job has none.
    "GOOSE_MODE=approve",
    "GOOSE_DISABLE_KEYRING=1",
    // Review 09:20 (J3-a): telemetry off, by Goose 1.63's own name (found in the program by Hardware's R2 check).
    // The sandbox holds every host but the gateway door anyway; this keeps Goose from trying.
    "GOOSE_TELEMETRY_OFF=1",
    // Review 18th December, 19:30 (route (a)): no automatic session naming, so no second model request per prompt.
    // The value is the word true, not 1: Goose 1.63.0 reads this name as a boolean, and its own reader turns 1
    // into a number, which is then not a boolean and leaves naming on (config/base.rs, parse_env_value).
    "GOOSE_DISABLE_SESSION_NAMING=true",
    'OPENAI_API_KEY="$AGNTI_GATEWAY_KEY"',
  ];
  // Route (a), the tools: this line names no extension and passes no flag after `acp`. The session itself is
  // opened with every extension off, in acp/client.ts (session/new), which is where Goose 1.63.0 takes it.
  return ["/bin/sh", "-c", `${settings.join(" ")} exec ${acp.map(quote).join(" ")}`];
}
