// How the helper starts an engine that speaks ACP, by adapter name (order R1).
// Product names live here and in the engine's own launch file, never in the helper.
import { gooseAcpArgv } from "./goose-launch.ts";
import type { GooseLaunch } from "./goose-launch.ts";

export type LaunchSettings = GooseLaunch;

/** Adapters the helper can start over ACP today: the one stage 0 proved. */
export const LAUNCHABLE: readonly string[] = ["goose"];

/** The command for the job, as plain words for agnti-priv's run. Throws for an adapter it cannot start. */
export function acpLaunchArgv(adapter: string, o: LaunchSettings): string[] {
  if (adapter === "goose") return gooseAcpArgv(o);
  throw new Error(`no ACP launch for adapter: ${adapter}`);
}
