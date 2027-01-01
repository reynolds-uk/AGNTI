# Every setting

AGNTI reads these when it starts. The set-up step writes the ones it needs into the file that starts AGNTI, so most people never open this page.

| Where it is changed | How |
|---|---|
| **In the app** | Under **System**, **Settings**. It counts at once |
| **Where AGNTI is started** | In the settings file or the environment, as `NAME=value`. Then start AGNTI again |

What is set in the app goes before what is set where AGNTI is started. From a terminal, in the folder of AGNTI:

```
node tools/settings.mjs list
node tools/settings.mjs explain AGNTI_DATA_DIR
node tools/settings.mjs check --file deploy/record/record.env.example
```

The value of a setting marked **private** is never shown: not in the app, not in a log and not in the summary you can send with a question.

## Notes

| Setting | What it is for | Values | Changed |
|---|---|---|---|
| `AGNTI_DATA_DIR` | **Folder of your notes.** The folder that holds your notes and sign-in code. | a path on this computer; **needed** | Where AGNTI is started |
| `AGNTI_HOST` | **Listening address.** The network address the server listens on. | an address; `127.0.0.1` when it is not set | Where AGNTI is started |
| `AGNTI_PORT` | **Port.** The network port number the server listens on. | from 1 to 65535; `4317` when it is not set | Where AGNTI is started |

## Chat

| Setting | What it is for | Values | Changed |
|---|---|---|---|
| `AGNTI_MODEL` | **Chat model.** The chat model to use, or empty to turn chat off. | a model that your model server has | In the app |
| `AGNTI_MODEL_URL` | **Chat model address.** The web address of the chat model on this machine. | an address; `http://127.0.0.1:11434` when it is not set | Where AGNTI is started |
| `AGNTI_MODEL_KEY_PATH` | **Chat model key file.** The path of the private file that lets the server use the chat model. | a path on this computer; **private** | Where AGNTI is started |
| `AGNTI_MODEL_HEADERS` | **Extra chat model headers.** Extra header lines for the chat model, each as Name: words, with semicolons between. | pairs, with a semicolon between them; **private** | Where AGNTI is started |
| `AGNTI_AI_DOOR_URL` | **Address for paid plans.** The address of the part that runs the tools of the AI plans you already pay for. | an address | Where AGNTI is started |
| `AGNTI_AI_DOOR_TOKEN_PATH` | **Private file for paid plans.** The path of the private file shared with the part that runs the tools of your paid plans. | a path on this computer; **private** | Where AGNTI is started |
| `AGNTI_MODEL_TIMEOUT_MS` | **Answer time limit.** How long, in milliseconds, a chat answer may take before it is stopped. | from 1000 to 300000 ms; `60000` when it is not set | In the app |
| `AGNTI_MODEL_MAX_TOKENS` | **Answer length limit.** The most tokens a chat answer may use. | from 16 to 4000 tokens; `800` when it is not set | In the app |
| `AGNTI_CONTEXT_WORDS` | **Words of your notes with a question.** How many words of your notes go with a chat question. | from 100 to 3000 words; `600` when it is not set | In the app |

## Jobs

| Setting | What it is for | Values | Changed |
|---|---|---|---|
| `AGNTI_MODEL_RULES` | **Model rules file.** The path of the file that says which model each job type should use. | a path on this computer | Where AGNTI is started |
| `AGNTI_PLAN_FACTS` | **Newer plan facts.** Set to off to stop fetching newer facts about AI plans once a day. | text | Where AGNTI is started |
| `AGNTI_WORKERS` | **Worker profiles folder.** The folder that holds the worker profiles, one file per worker. | a path on this computer | Where AGNTI is started |
| `AGNTI_JOB_MODELS` | **Models jobs may use.** The model names a job may use, separated by commas. | comma-separated values; needed when `AGNTI_HELPER_URL` is set | Where AGNTI is started |
| `AGNTI_JOB_TIME_LIMIT_S` | **Job time limit.** How many seconds a job may take before it is stopped. | from 60 to 7200 seconds; `1800` when it is not set | In the app |

## Job runner

| Setting | What it is for | Values | Changed |
|---|---|---|---|
| `AGNTI_HELPER_URL` | **Job runner address.** The web address of the job runner; the link is off when this is empty. | an address | Where AGNTI is started |
| `AGNTI_HELPER_TOKEN_PATH` | **Job runner key file.** The path of the private file that lets the server reach the job runner. | a path on this computer; needed when `AGNTI_HELPER_URL` is set; **private** | Where AGNTI is started |
| `AGNTI_HELPER_EVERY_MS` | **How often jobs are checked.** How often, in milliseconds, the server checks on jobs sent to the job runner. | from 1000 to 60000 ms; `5000` when it is not set | Where AGNTI is started |
| `AGNTI_HELPER_MAX_RUNNING` | **Jobs at once.** The most jobs the server sends to the job runner at once. | from 1 to 4 jobs; `1` when it is not set | Where AGNTI is started |
| `AGNTI_ENGINE_RESEARCH` | **Research engine.** The engine that runs research jobs. | text; needed when `AGNTI_HELPER_URL` is set | Where AGNTI is started |
| `AGNTI_ENGINE_BUILD` | **Build engine.** The engine that runs build jobs. | text; needed when `AGNTI_HELPER_URL` is set | Where AGNTI is started |
| `AGNTI_ENGINE_VERSION` | **Engine version.** The version of the engine that jobs ask for. | text; needed when `AGNTI_HELPER_URL` is set | Where AGNTI is started |

## Phone notices

| Setting | What it is for | Values | Changed |
|---|---|---|---|
| `AGNTI_PUSH_URL` | **Notice address.** A web address of another notice app, which gets each notice as well. | an address | Where AGNTI is started |
| `AGNTI_NOTICE_JOB_FINISHED` | **When a job finishes.** Sends a phone notice when a job finishes or fails. | true, false, 1 or 0; `true` when it is not set | In the app |
| `AGNTI_NOTICE_APPROVAL` | **When a job needs your yes.** Sends a phone notice when a job needs your yes. | true, false, 1 or 0; `true` when it is not set | In the app |
| `AGNTI_NOTICE_BRIEF` | **When the morning brief is ready.** Sends a phone notice when the morning brief is ready. | true, false, 1 or 0; `true` when it is not set | In the app |
| `AGNTI_NOTICE_FACTORY` | **When the factory needs you.** Sends a phone notice when the factory runs out of work or a task needs you. | true, false, 1 or 0; `true` when it is not set | In the app |
| `AGNTI_NOTICE_QUIET_HOURS` | **Quiet hours.** The hours when phone notices are held, in the time of the computer AGNTI runs on. | one of: none, 22:00-07:00, 20:00-08:00; `none` when it is not set | In the app |

## Sign-in

| Setting | What it is for | Values | Changed |
|---|---|---|---|
| `AGNTI_SECURE` | **Secure connection only.** Only sends your sign-in over a secure connection. | true, false, 1 or 0 | Where AGNTI is started |
| `AGNTI_ORIGINS` | **Extra allowed addresses.** Extra web addresses allowed to make changes through a proxy. | comma-separated values | Where AGNTI is started |
| `AGNTI_RP_ID` | **Site name for Face ID.** The name Face ID and Touch ID use for this site. | text | Where AGNTI is started |

## Other

| Setting | What it is for | Values | Changed |
|---|---|---|---|
| `AGNTI_RELEASE` | **Release name.** The release name shown in the account sheet. | text | Where AGNTI is started |
| `AGNTI_FACTORY_FILE` | **Factory status file.** The path of the file that shows what the factory is working on today. | a path on this computer | Where AGNTI is started |
| `AGNTI_FACTORY_INBOX` | **Factory inbox folder.** The folder where task files queued for the factory wait to be collected. | a path on this computer | Where AGNTI is started |
| `AGNTI_FACTORY_CHANGES` | **Factory changes folder.** The folder of changes waiting to be applied, read so you can review them. | a path on this computer | Where AGNTI is started |
| `AGNTI_MCP` | **Other apps may read your notes.** Offers your notes, read-only, to other apps through the Model Context Protocol; off unless set to on. | text; `off` when it is not set | Where AGNTI is started |
| `AGNTI_MCP_KEY_PATH` | **Key file for other apps.** The path of the private file that lets another app read your notes. | a path on this computer; **private** | Where AGNTI is started |
| `AGNTI_MCP_OFFERS` | **What other apps are offered.** Which projects other apps may read: work, personal or all; confidential items are never offered. | text; `work` when it is not set | Where AGNTI is started |
| `AGNTI_FACTORIES` | **Factories folder.** A folder that holds one folder for each further factory, each with its status file, inbox and changes. | a path on this computer | Where AGNTI is started |
