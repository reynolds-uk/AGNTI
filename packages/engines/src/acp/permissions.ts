// Pure permission decisions for ACP engines: the job's authority decides, never "always".

export interface Authority {
  read: string[];
  write: string[];
  tools: { name: string; readOnly: boolean }[];
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always";
}

export type Decision =
  | { outcome: { outcome: "selected"; optionId: string } }
  | { outcome: { outcome: "cancelled" } };

function allowed(a: Authority, toolKind: string | undefined): boolean {
  switch (toolKind) {
    case "read":
    case "search":
    case "think":
      return true;
    case "edit":
    case "delete":
    case "move":
      return a.write.length > 0;
    case "fetch":
      return a.tools.some((t) => t.name === "web-search" || t.name === "fetch");
    case "execute":
      return a.tools.some((t) => t.name === "shell");
    default:
      return false;
  }
}

function reject(options: PermissionOption[]): Decision {
  const once = options.find((o) => o.kind === "reject_once");
  if (once) return { outcome: { outcome: "selected", optionId: once.optionId } };
  const always = options.find((o) => o.kind === "reject_always");
  if (always) return { outcome: { outcome: "selected", optionId: always.optionId } };
  return { outcome: { outcome: "cancelled" } };
}

export function decide(a: Authority, toolKind: string | undefined, options: PermissionOption[]): Decision {
  if (allowed(a, toolKind)) {
    const once = options.find((o) => o.kind === "allow_once");
    if (once) return { outcome: { outcome: "selected", optionId: once.optionId } };
  }
  return reject(options);
}
