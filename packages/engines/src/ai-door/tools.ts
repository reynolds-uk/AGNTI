// The AI tools the door knows: each is a company's own program, run unmodified and signed in by the owner.
// This file is a list. A tool that prints plain text needs no code here: it can be named in the door's own
// tools file on the computer (see `extraTools`). A program to run can never be named over the network.
import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ReaderName, StatusReader } from "./readers.ts";

export type SignIn =
  /** The tool prints an address and a short code; the app may show them. */
  | { how: "code"; argv: string[]; hosts: string[] }
  /** The owner runs the tool's own command on the computer itself. */
  | { how: "command"; command: string };

export interface ToolSpec {
  id: string;
  name: string;
  company: string;
  /** Program names looked for in the door's folders, or one absolute path. */
  bins: string[];
  /** The words after the program's name. `model` is null for the tool's own choice. */
  ask: (o: { model: string | null; system: string; pictures: string[]; web?: boolean }) => string[];
  /** Whether it can be asked to look things up on the web as it is now, through its own company. */
  web?: true;
  /** Whether the instructions go in the words above; otherwise they go at the top of what is written to the tool. */
  systemInArgs: boolean;
  env: Record<string, string>;
  /** How it is handed a picture: files named in its words, or with the question on its input. Null when it takes none. */
  pictures: "files" | "input" | null;
  /** How the question is written to the program's input. It is never in the words of a command. */
  input: "text" | "json-event";
  reader: ReaderName;
  status: { argv: string[]; reader: StatusReader } | null;
  signIn: SignIn;
  /**
   * For a tool that turns to free models, whose makers may keep what is asked, when nobody is signed in or no model is named:
   * how the models of the plan begin, and the words that list them. Nothing is asked of any other model.
   */
  planOnly?: { models: string; list: string[] };
  /** How it is asked to change the files of a project. A tool without this does not build. */
  build?: {
    words: (o: { model: string | null; system: string; /** Folders of programs its commands may read, where its wall is the closer one below. */ closer?: string[] }) => string[];
    /**
     * For one with a wall of its own, where the door runs as a person: a closer wall, in which its commands read nothing of the
     * person's, and the words that run one command inside it. It is tried before each change it is relied on for.
     */
    /** Files that, where they are there, mean that the closer wall cannot be relied on. */
    closerNot?: string[];
    tryCloser?: (o: { folder: string; programs: string[]; command: string[] }) => string[];
    env: Record<string, string>;
    /**
     * Who keeps it in the project. "own": it puts the system's wall round each command it runs, with no way to the internet, and
     * that wall cannot stand inside another. "ours": it runs no commands at all, and AGNTI puts a wall round the whole of it.
     */
    wall: "own" | "ours";
    /** Its own names for running a command. One that ran all the same stops the work. */
    never: string[];
    /** What it keeps in the home folder, and must be able to change there. */
    keeps: string[];
  };
  /** Model names offered on the screen; any other may be typed. */
  models: string[];
  /** The company's own page about the tool, where the owner gets it. */
  page: string | null;
  /** Said on the screen when there is something the owner should know. */
  note: string | null;
  /**
   * Its own tools can't be switched off for sure: it is stopped only once it says that it used one. Strangers can write to the
   * owner's mailbox, so it is not told of mail.
   */
  loose?: true;
}

/** The commands of this tool read the project, the system's own programs and the folders named here, write in the project, and reach no network. */
const closerWall = (programs: string[]): string[] => [
  "-c", "default_permissions=\"agnti\"",
  "-c", `permissions.agnti.filesystem={":root"="deny",":minimal"="read",":tmpdir"="write",":workspace_roots"={"."="write"}${programs.map((p) => `,${JSON.stringify(p)}="read"`).join("")}}`,
];

/** What it could reach beside the question by itself: the owner's connected apps, plugins from a list elsewhere, and commands set to run on their own. */
const ALONE = ["-c", "features.apps=false", "-c", "features.remote_plugin=false", "-c", "features.hooks=false", "-c", "features.multi_agent=false"];

export const TOOLS: readonly ToolSpec[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    company: "OpenAI",
    bins: ["codex"],
    web: true,
    ask: ({ model, pictures, web }) => [
      "exec", ...pictures.map((p) => `--image=${p}`), "--json", "--sandbox", "read-only", "--ephemeral", "--ignore-user-config", "--ignore-rules",
      "--skip-git-repo-check", "-c", "features.shell_tool=false", "-c", "features.unified_exec=false", ...ALONE, "-c", "approval_policy=\"never\"",
      // Left alone, it looks things up in its company's own store of pages, with words of its own making, so that is off.
      "-c", `web_search="${web === true ? "live" : "disabled"}"`,
      ...(model === null ? [] : ["--model", model]), "-",
    ],
    build: {
      words: ({ model, closer }) => [
        "exec", "--json", ...(closer === undefined ? ["--sandbox", "workspace-write"] : closerWall(closer)), "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
        // Left alone, its commands could also write in the folder that every program on the computer shares.
        ...(closer === undefined ? ["-c", "sandbox_workspace_write.exclude_slash_tmp=true"] : []), "-c", "approval_policy=\"never\"", "-c", "web_search=\"disabled\"", ...ALONE, ...(model === null ? [] : ["--model", model]), "-",
      ],
      // An organisation's settings can put the older wall in the closer one's place, and the trial would not show it.
      closerNot: ["/etc/codex", "/Library/Managed Preferences/com.openai.codex.plist"],
      tryCloser: ({ folder, programs, command }) => [...closerWall(programs), "sandbox", "--permissions-profile", "agnti", "--include-managed-config", "-C", folder, "--", ...command],
      env: {}, wall: "own", never: ["mcp_tool_call"], keeps: [".codex"],
    },
    systemInArgs: false,
    env: {},
    pictures: "files",
    input: "text",
    reader: "codex",
    status: { argv: ["login", "status"], reader: "codex" },
    signIn: { how: "code", argv: ["login", "--device-auth"], hosts: ["auth.openai.com", "chatgpt.com"] },
    page: "https://learn.chatgpt.com/docs",
    models: [],
    note: null,
  },
  {
    id: "claude",
    name: "Claude",
    company: "Anthropic",
    bins: ["claude"],
    ask: ({ model, system, pictures }) => [
      "-p", ...(pictures.length > 0 ? ["--input-format", "stream-json"] : []), "--safe-mode", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
      "--output-format", "stream-json", "--include-partial-messages", "--verbose",
      ...(model === null ? [] : ["--model", model]), "--system-prompt", system, "--tools", "",
    ],
    build: {
      // Its files only: none of its own ways to run a command, and none of the project's settings for it.
      words: ({ model, system }) => [
        "-p", "--safe-mode", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--output-format", "stream-json", "--include-partial-messages", "--verbose",
        "--permission-mode", "acceptEdits", ...(model === null ? [] : ["--model", model]), "--append-system-prompt", system, "--tools", "Read,Edit,Write,Glob,Grep",
      ],
      env: {}, wall: "ours", never: ["Bash"], keeps: [".claude", ".claude.json", ".local/share/claude", ".local/state/claude", ".cache/claude", "Library/Keychains"],
    },
    systemInArgs: true,
    // Without the first, this tool opens any file named after an @ in the question and sends it along.
    env: { CLAUDE_CODE_DISABLE_ATTACHMENTS: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1", DISABLE_AUTOUPDATER: "1" },
    pictures: "input",
    input: "text",
    reader: "claude",
    status: { argv: ["auth", "status"], reader: "claude" },
    signIn: { how: "command", command: "claude auth login" },
    page: "https://code.claude.com/docs",
    models: ["sonnet", "opus", "haiku"],
    note: null,
  },
  {
    id: "google",
    name: "Google AI",
    company: "Google",
    bins: ["agy"],
    ask: ({ model }) => [
      "-p", "--sandbox", "--mode", "plan", "--disable-slash-commands",
      "--input-format", "stream-json", "--output-format", "stream-json",
      ...(model === null ? [] : ["--model", model]),
    ],
    systemInArgs: false,
    env: {},
    pictures: null,
    input: "json-event",
    reader: "antigravity",
    status: null,
    signIn: { how: "command", command: "agy login" },
    page: "https://antigravity.google/docs",
    models: [],
    note: "Its tool keeps a history of its own on your computer.",
    loose: true,
  },
  {
    id: "opencode",
    name: "OpenCode Go",
    company: "OpenCode",
    bins: ["opencode"],
    ask: ({ model }) => ["run", "--format", "json", ...(model === null ? [] : ["--model", model])],
    systemInArgs: false,
    // Every tool of its own is refused, and nothing is shared or updated.
    env: {
      OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { "*": "deny" }, share: "disabled", autoupdate: false }),
      OPENCODE_DISABLE_AUTOUPDATE: "1",
    },
    build: {
      words: ({ model }) => ["run", "--format", "json", ...(model === null ? [] : ["--model", model])],
      env: {
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          permission: { "*": "allow", bash: "deny", shell: "deny", external_directory: "deny", webfetch: "deny", websearch: "deny", task: "deny", question: "deny" }, share: "disabled", autoupdate: false,
        }),
      },
      wall: "ours", never: ["bash", "shell"], keeps: [".local/share/opencode", ".local/state/opencode", ".cache/opencode", ".config/opencode"],
    },
    pictures: null,
    input: "text",
    reader: "opencode",
    status: { argv: ["auth", "list"], reader: "opencode" },
    planOnly: { models: "opencode-go/", list: ["models"] },
    signIn: { how: "command", command: "opencode auth login" },
    page: "https://opencode.ai/docs",
    models: [],
    note: "This plan is made for building software. A lot of everyday chat on it may be seen as the wrong use. Its tool keeps a history of its own on your computer.",
  },
];

/** Whether a tool could use tools of its own. Of one the owner added in a file nothing is known, so that counts as yes. */
export const isLoose = (id: string): boolean => { const tool = TOOLS.find((t) => t.id === id); return tool === undefined || tool.loose === true; };

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const MAX_FILE = 64 * 1024;

const line = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() !== "" && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : null;

/**
 * Tools the owner adds in a file on the computer: `[{ "id", "name", "company", "program", "words", "signIn" }]`.
 * The program is an absolute path; it is given the question as text and answers in text. A wrong entry is left out
 * and named in `problems`; a file others can write to is refused whole.
 */
export function extraTools(path: string | null): { tools: ToolSpec[]; problems: string[] } {
  if (path === null) return { tools: [], problems: [] };
  let data: unknown;
  try {
    const info = statSync(path);
    if ((info.mode & 0o022) !== 0) return { tools: [], problems: ["the tools file can be changed by others; make it writable by its owner only"] };
    if (info.size > MAX_FILE) return { tools: [], problems: ["the tools file is too large"] };
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return { tools: [], problems: [] };
    return { tools: [], problems: ["the tools file cannot be read"] };
  }
  if (!Array.isArray(data)) return { tools: [], problems: ["the tools file must hold a list"] };
  const tools: ToolSpec[] = [];
  const problems: string[] = [];
  const taken = new Set(TOOLS.map((t) => t.id));
  data.slice(0, 20).forEach((raw: unknown, i) => {
    const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof o.id === "string" && ID.test(o.id) && !taken.has(o.id) ? o.id : null;
    const name = line(o.name, 40);
    const program = line(o.program, 500);
    const words = o.words === undefined ? [] : o.words;
    const good = Array.isArray(words) && words.length <= 40 && words.every((w) => typeof w === "string" && w.length <= 500 && !w.includes("\0"));
    if (id === null || name === null || program === null || !isAbsolute(program) || !good) {
      problems.push(`entry ${i + 1} of the tools file is not usable`);
      return;
    }
    taken.add(id);
    tools.push({
      id, name, company: line(o.company, 40) ?? name, bins: [program],
      ask: () => [...(words as string[])], systemInArgs: false, env: {}, pictures: null, input: "text", reader: "text", status: null,
      signIn: { how: "command", command: line(o.signIn, 200) ?? program }, models: [], page: null, note: null,
    });
  });
  return { tools, problems };
}
