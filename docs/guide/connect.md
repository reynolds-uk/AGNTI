# Connect an AI

Open **System**, then **Your AIs**. There are three kinds, and you can have as many as you like.

## A plan you already pay for

This costs nothing more. AGNTI runs the company's own program, unchanged, on your Mac, and you sign in with the company yourself. AGNTI never sees your password.

| Plan | The company's program | How you sign in |
|---|---|---|
| ChatGPT | [Codex](https://learn.chatgpt.com/docs) | In AGNTI, with a code |
| Claude | [Claude Code](https://code.claude.com/docs) | `claude auth login` in Terminal |
| Google AI | [Antigravity](https://antigravity.google/docs) | `agy login` in Terminal |
| OpenCode Go | [OpenCode](https://opencode.ai/docs) | `opencode auth login` in Terminal |

1. Install the program as its own page says, on the computer AGNTI runs on. If you already use it there, AGNTI finds it.
2. Sign in to it.
3. In **Your AIs**, press **Try it**, then **Use it for Chat**.

An OpenCode Go plan also needs a model. Choose one from the plan's list. That plan is made for building software, and a lot of everyday chat on it may be seen as the wrong use. The programs of Google AI and OpenCode Go keep a history of their own on your computer.

Read the company's terms before you do this. A plan is for your own use, and a company can decide that it does not allow a program such as AGNTI. An AI with a key is the safer way.

This works on a Mac for now.

## An AI with a key

A key is a long password that a company gives you on its site. It bills you for each use.

Press **Add an AI with a key** and choose OpenAI, Anthropic, Google, Mistral or OpenRouter. For any other company, choose **Another AI** and give its address: most offer the same kind.

1. Paste the key. It is kept in a file only you can read, and never shown again.
2. Choose a model.
3. Type its two prices from the company's price page, so that AGNTI can stop at your [monthly limit](limit.md). With OpenRouter they are filled in.

## An AI on your own computer

Free for each question, and nothing leaves the computer. AGNTI leaves out models that Ollama passes on to a company, whose names end in "cloud". It goes by the name, so don't rename such a model, and don't put a program here that passes your questions on to a company: AGNTI would take it for an AI on your computer, which may read everything that isn't confidential. Install [Ollama](https://ollama.com), fetch a model with it, and choose that model in AGNTI under **System**, **Settings**, **Chat model**. Other model servers that offer the same kind of address work too.

A small model answers simple questions about your notes. It is weaker than the companies' models.
