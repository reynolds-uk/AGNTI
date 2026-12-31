# How AGNTI runs an agent

An agent is a program that lets a model do things. AGNTI runs other people's agents in two places, and the code for each is separate.

| | The AI door | Jobs on a second computer |
|---|---|---|
| **What for** | Answering in Chat and standing jobs on a plan the owner pays for, and changing a project's code | Research jobs |
| **Code** | `packages/engines/src/ai-door` | `apps/helper`, `apps/gateway`, `packages/isolation`, and the rest of `packages/engines` |
| **State** | Switched on by `setup`, on a Mac | Built, and not switched on. Two jobs have run, with a person watching |

[What works today](guide/what-works.md) says how far each has been proved.

## The AI door

The door is a small server on `127.0.0.1`, started apart from AGNTI's own. AGNTI and the door each show that they hold the same password before anything is said, and neither sends it. The door starts a company's own program for one question or one change, reads what it prints, and stops it with everything it started that can be found.

- **A question** is asked in an empty folder, with the program's own tools switched off as far as the company lets that be done. One that uses a tool all the same is stopped.
- **A question about a project's code** (`read-code.ts`) uses the same program, walls and copy as a change, with fewer of its tools. Only its words come back.
- **A change to a project** is made on a copy. The project's checks run on another copy, without a network, and what they say goes back to the agent, three rounds at most. The door puts nothing anywhere: it hands back whole files. The server looks at them again (`apps/server/src/building`), and only the owner puts them in.

[The AI tools the door can run](../packages/engines/AI-TOOLS.md) says what each program is given, what the walls do and don't do, and how to add one.

## Jobs on a second computer

The server sends the job to the helper on the second computer, which runs one engine over the Agent Client Protocol: JSON messages on its input and output. In order:

1. **The helper checks** the job, the sandbox, the firewall and the engine's own file. If anything is not as it was recorded, nothing is started.
2. **A key is made** at the gateway for this job alone, with the job's budget and one model. [The gateway](GATEWAY.md) says what it does.
3. **The engine starts** in the sandbox, as a user that is there for jobs only. The sandbox is set to let it reach the gateway and nothing else.
4. **It is given words.** They come from files the owner chose, or from web pages that the helper searched for and read itself, when that is switched on. The engine has no tools: each permission it asks for is refused.
5. **Plain software checks the answer.** Each quote must stand in the file it names, and each figure too. The engine gets one chance to put it right. If at least half of the points hold, those are kept and the rest is left out.
6. **It is always stopped,** whatever happened. The key is closed, every process of the job's user is ended, and the helper looks whether anything is left.

[apps/helper](../apps/helper/README.md) has every step and every limit.

### What it does not do

- The helper does research from given files or from the web, and refuses every other job. Changes to code are made through the AI door.
- It can't take a new instruction for a job that is running. The app and the helper have the route for it, and the runner answers that it can't.
- An older design for research and build jobs is still in `packages/engines/src`: `research-job.ts`, `build-job.ts`, `build-prompt.ts`, `build-report.ts`, `frozen.ts`, `judge.ts` and `touched.ts`. Only tests use these files.

### Add an engine

1. Add a row to `packages/engines/src/profiles.ts`, with its command.
2. Write the file that makes its command line, as the `-launch.ts` file beside it does, and name it in `LAUNCHABLE` in `launch.ts`.
3. Pin its version and list it in [THIRD-PARTY.md](THIRD-PARTY.md).
4. Test how it starts, that it is refused every permission, and that it stops.
