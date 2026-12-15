// @agnti/isolation: the macOS adapter is sandbox-runtime, pinned (R1). Settings, job environment and masking.
export const part = "isolation";
export { SANDBOX_RUNTIME_VERSION, SANDBOX_RUNTIME_PACKAGE, SANDBOX_RUNTIME_CLI, buildSettings, assertSafe, settingsFile, doorsFor, SettingsError } from "./settings.ts";
export type { Doors, JobPaths, SandboxSettings } from "./settings.ts";
export { jobEnvironment, wrappedCommand, shellWord } from "./environment.ts";
export { maskCredentials } from "./mask.ts";
