// The names that no change may touch, as each company and program calls them.

/** Folders and files no change may touch: what git, a git hook or a build service would run. Lower case. */
export const NEVER_PARTS = new Set([".git", ".github", ".gitlab", ".circleci", ".buildkite", ".forgejo", ".gitea", ".woodpecker", ".husky", ".githooks", "node_modules"]);
export const NEVER_NAMES = new Set([
  ".gitmodules", ".gitattributes", ".gitlab-ci.yml", ".gitlab-ci.yaml", ".travis.yml", ".drone.yml", ".woodpecker.yml", ".woodpecker.yaml",
  // What a package program reads its own settings from, and would run programs out of.
  ".npmrc", ".yarnrc", ".yarnrc.yml", ".pnpmfile.cjs", ".pnpmfile.mjs", "bunfig.toml",
  "jenkinsfile", "azure-pipelines.yml", "azure-pipelines.yaml", "bitbucket-pipelines.yml", "appveyor.yml", ".appveyor.yml", "cloudbuild.yaml",
]);
/** What an AI tool reads its own settings from, and would run programs out of. It is kept away from the tool, and out of a change. */
export const TOOL_PARTS = new Set([".claude", ".codex", ".opencode", ".agents", ".gemini", ".cursor", ".cursorrules", ".mcp.json", "opencode.json", "opencode.jsonc", ".goose", ".goosehints", `.goosehints.${"local"}`]);
