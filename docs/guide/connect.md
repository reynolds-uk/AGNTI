# Connect an AI

Open **System**, then **Your AIs**. There are four kinds, and you can have as many as you like. AGNTI favours none of them: they stand in the order of the alphabet, and each is trusted [only as far as it has shown](proof.md).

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

## A plan that comes with a key

Some companies sell many models for a fixed price a month. AGNTI knows these plans: what each gives, which models are in it, and what its own rules allow. Press **Add an AI with a key** and choose one.

| Plan | From AGNTI | Look out for |
|---|---|---|
| Alibaba Token Plan | No | Its rules keep it for coding tools that a person sits at |
| NanoGPT Pro | Yes | Personal use only. Set the key to "Subscription only" |
| Ollama Pro or Max | Yes | Buy no extra credits |
| Synthetic | Yes | Turn off use beyond the plan, if your account lets you |
| Vercel Token Pass | Yes | Turn on "Restrict to Token Pass only" when you make the key. Business use needs its Pro plan as well |
| Z.ai GLM Coding Plan | No | Its rules keep it for the coding tools on its own list |

A key that is made the ordinary way can go on from your credit when the plan is used up, and AGNTI could not see that. So it asks you to say that the key is made as described before it is added.

Kilo Pass is different: it gives you credit in dollars. AGNTI treats Kilo as an AI that is paid by use, so your [monthly limit](limit.md) counts it.

These were read on the companies' own pages on the 30th of December 2026. Companies change them; their page wins.

## An AI with a key, paid by use

A key is a long password that a company gives you on its site. This kind bills you for each use.

Press **Add an AI with a key** and choose OpenAI, Anthropic, Google, Mistral, Kilo or OpenRouter. For any other company, choose **Another AI** and give its address: most offer the same kind.

1. Paste the key. It is kept in a file only you can read, and never shown again.
2. Choose a model.
3. Type its two prices from the company's price page, so that AGNTI can stop at your [monthly limit](limit.md). With OpenRouter they are filled in.

## An AI on your own computer

Free for each question, and nothing leaves the computer. AGNTI leaves out models that Ollama passes on to a company, whose names end in "cloud". It goes by the name, so don't rename such a model, and don't put a program here that passes your questions on to a company: AGNTI would take it for an AI on your computer, which may read everything that isn't confidential. Install [Ollama](https://ollama.com), fetch a model with it, and choose that model in AGNTI under **System**, **Settings**, **Chat model**. Other model servers that offer the same kind of address work too.

A small model answers simple questions about your notes. It is weaker than the companies' models.
