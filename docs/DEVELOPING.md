# Developing

From a clone to a running copy and a passing test. [AGENTS.md](../AGENTS.md) then says how the code fits together, where to add things, and the rules.

You need [Node](https://nodejs.org) 22.18 or newer, which brings npm, and git. The server is TypeScript that Node runs as it is, with no packages. Only the web app has packages and a build.

## Run it with made-up data

1. Clone the repository. Its address is under [Install](../README.md#install).

```
git clone <the address> agnti
cd agnti
```

2. Get the web app's packages and build it.

```
npm ci
npm run build:web
```

3. Start a copy with a made-up owner and made-up projects.

```
node tools/try-it.mjs
```

It prints an address, `http://127.0.0.1:4517`, and a sign-in code. Open the address and paste the code. Ctrl+C stops it and takes the made-up data away. Your own settings and notes are not read.

No AI is connected in this copy. If a model server runs on your computer, add `--model-url http://127.0.0.1:11434 --model <a model's name>` to ask it in Chat.

4. Run a test, in another terminal.

```
node --test apps/server/test/record.test.ts
```

It ends with `pass 16` and `fail 0`.

## See your change

**On the server:** stop it and start it again. There is nothing to build.

**In the web app:** keep a copy running on port 4317, and start the web app's own development server beside it. Open `http://127.0.0.1:5173`, which shows a change as you save it.

```
node tools/try-it.mjs --port 4317
```

```
npm run dev:web
```

Without it, run `npm run build:web` again and reload the page. If an AGNTI of your own runs on this computer, it may have port 4317. Stop it first, with `setup off` in its folder.

## Run it by hand, with notes that stay

`./setup` is for using AGNTI. To work on it, start the server yourself, with a folder of its own. `~/.agnti-data` is where `setup` keeps your real notes, so use another.

```
AGNTI_DATA_DIR=~/.agnti-dev AGNTI_PORT=4318 npm start
```

The folder is made if it is not there, and must be outside every git repository. The sign-in code is in `sign-in-code.txt` in it.

| To | Run |
|---|---|
| Check the settings and the folder | `AGNTI_DATA_DIR=~/.agnti-dev npm run doctor` |
| See every setting | `node tools/settings.mjs list` |
| Read about one | `node tools/settings.mjs explain AGNTI_PORT` |
| Make the [page of settings](SETTINGS.md) anew, after a change to the list | `node tools/settings.mjs page > docs/SETTINGS.md` |

## The checks

| Command | What it does |
|---|---|
| `npm test` | Every test but those in `tools/`. Run it as an ordinary user: some tests of file permissions fail for root |
| `npm run check` | Looks for secrets, personal details, vendor names in the wrong place, and files that must not be in the repository |
| `npm run typecheck:web` | Type-checks the web app |
| `node tools/typecheck-server.mjs` | Type-checks the server and the AI door. It wants Node's own types first: `npm install --no-save --ignore-scripts @types/node@26.6.3` |
| `npm run build:web` | Builds the web app into `apps/web/dist` |
| `npm run build` | Builds nothing. It loads each package, checks the example job, and checks that Node's SQLite can search |
| `node tools/check-all.mjs --only design-check` | One of the smaller checks. `--list` names them. |

They run in CI on a push to `main` and to a branch that begins with `agnti/`. Of the smaller ones, CI runs those for the design system, plain words, labels and links. Nothing runs on a pull request, so run them before you open one.

`npm run check` looks for four things:

| | What it refuses |
|---|---|
| **secrets** | Anything that looks like a key, a token or a private key |
| **names** | Email addresses, private network addresses and host names, home folders, and every name on your private list |
| **vendors** | A name from `tools/checks/vendors.txt` outside the places that `tools/checks/run.mjs` allows |
| **excluded** | A path on `tools/public-tree-exclusions.txt`, such as data files, keys and archives |

### Work on AGNTI from AGNTI

AGNTI can [change its own code](guide/building.md) like any other project. Its checks run without a network there, and about a quarter of the test files start a small server, so those can't run. Name these two checks, under **Work**, the three dots, **Your code and its key**:

```
npm run typecheck:web
node tools/test-without-network.mjs
```

Then put the change **on a branch**. AGNTI's branches begin with `agnti/`, and CI runs every test on those too. When it has passed, press **Put it in**. Leave the files of CI and the walls themselves (`packages/engines/src/ai-door`) to a person: AGNTI can't change the first, and its checks say little about the second.

### Before each commit

A hook can check what you are about to commit:

```
git config core.hooksPath .githooks
git config agnti.denylist ~/agnti-private-names.txt
```

The second line names your private list: people, computers and places that must never appear. **With the hook on, every commit is refused until that file has at least one name in it.** Keep it outside the repository. One name goes on a line and is matched as a whole word, with its capitals. `i:` in front ignores capitals, and a line that starts with `#` is a note. A match is reported by its place in the list, never by the name.
