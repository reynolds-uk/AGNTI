import { spawnSync } from "node:child_process";

export type CliRun = { status: number | null; stdout: string; stderr: string };

export function runCli(cli: string, args: string[] = []): CliRun {
  const result = spawnSync(
    process.execPath,
    ["--no-warnings=ExperimentalWarning", cli, ...args],
    { encoding: "utf8" },
  );
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}
