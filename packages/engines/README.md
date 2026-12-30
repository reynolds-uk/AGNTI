# packages/engines

The code that runs other people's agents, and one of the few places where a company or its product may be named. [How AGNTI runs an agent](../../docs/ENGINES.md) says how the parts work together.

**The AI door**, `src/ai-door/`, runs the companies' own programs for Chat, standing jobs and changes to code. [The AI tools the door can run](AI-TOOLS.md) explains it.

| File | What it is |
|---|---|
| `tools.ts` | The list of programs, and the words each is started with. Add one here |
| `readers.ts` | Reads what each program prints |
| `run.ts` | Runs one program for one question, and stops it with what it started |
| `build.ts` | Has a program change a project's code, and runs the project's checks |
| `walls.ts` | The walls for building, with the Mac's own sandbox, and the trial of each |
| `door.ts`, `proof.ts`, `main.ts` | The door itself, how the server and the door know each other, and the start |

**For jobs on a second computer**, which are not switched on, `apps/helper` uses:

| File | What it is |
|---|---|
| `acp/` | Talks to an engine in the Agent Client Protocol. A session is always opened with no tool server and no extension |
| `launch.ts`, `goose-launch.ts`, `profiles.ts` | Which engines can be started, today only Goose, and the command for it |
| `files-research.ts` | Research from files: the prompt, and the check of each quote and figure |
| `web-research.ts`, `web-text.ts` | The same from web pages: the search phrases, and a page as plain words |

The server uses `research-prompt.ts`, `result.ts` and `redirect.ts` when it writes a job down for the helper.

`research-job.ts`, `build-job.ts`, `build-prompt.ts`, `build-report.ts`, `frozen.ts`, `judge.ts` and `touched.ts` are an older design. Only their tests use them.
