# Connect an AI

Open **System**, then **Your AIs**. On top stands [Routes](proof.md#see-what-is-left-with-routes), which shows what is left of each plan and who goes on when one runs out. Under it are the AIs you have, and the ones you can add. There are four kinds, and you can have as many as you like. AGNTI favours none of them: they stand in the order of the alphabet, and each is trusted [only as far as it has shown](proof.md).

## A plan you already pay for

This costs nothing more. AGNTI runs the company's own program, unchanged, on your Mac, and you sign in with the company yourself. AGNTI never sees your password.

| Plan | The company's program | How you sign in, in AGNTI |
|---|---|---|
| ChatGPT | [Codex](https://learn.chatgpt.com/docs) | AGNTI shows a code. You type it on OpenAI's page |
| Claude | [Claude Code](https://code.claude.com/docs) | Anthropic's page shows a code. You paste it in AGNTI |
| Google AI | [Antigravity](https://antigravity.google/docs) | Google's page shows a code. You paste it in AGNTI |
| OpenCode Go | [OpenCode](https://opencode.ai/docs) | You make a key on OpenCode's page, and paste it in AGNTI. Turn **Use balance** off there first. Its program calls it Extra Usage |

1. In **Your AIs**, open the one you have.
2. If its program is not on the computer AGNTI runs on, press **Install it**. AGNTI runs the company's own installer, and shows its address first. If you already use the program there, AGNTI finds it.
3. Press **Sign in**, and follow the steps.
4. It is then added and ready. AGNTI asks it one short question to see that it answers. To have it answer Chat, press **Use it** under **What it does for you**.

**Extra usage at Claude:** when your plan is used up and your account there goes on for more money, AGNTI stops instead. Its promise is that a plan costs nothing beside the plan.

You can do all of it from your phone. Each page also has the line for Terminal, if you would rather do it there, and a way to **sign out**.

An OpenCode Go plan also needs a model. AGNTI begins with the one your plan goes furthest with, and says beside each other one how much further or less far it goes. Change it whenever you like. That plan is made for building software, and a lot of everyday chat on it may be seen as the wrong use. The programs of Google AI and OpenCode Go keep a history of their own on your computer.

Read the company's terms before you do this. A plan is for your own use, and a company can decide that it does not allow a program such as AGNTI. An AI with a key is the safer way.

**What the plan gives, and its rules** is on each AI's page: the price, what happens when it is used up, and whether it may work with nobody there or for a business. Where a company does not say, AGNTI tells you that it does not. These facts come from [Routes](https://routes.sh), an open list that gives the company's page and the day it was read. Once a day AGNTI looks for newer prices, dates and rules there. Words and links come only with AGNTI itself, so a changed list can't lead you anywhere; the page then says that something has changed. When the maker of your model says that it ends, its page says when.

This works on a Mac for now.

## A plan that comes with a key

Some companies sell many models for a fixed price a month. AGNTI knows these plans: what each gives, which models are in it, and what its own rules allow. Under **Add another**, press **Another plan, or a key** and choose one.

| Plan | From AGNTI | Look out for |
|---|---|---|
| Alibaba Token Plan | No | Its rules keep it for coding tools that a person sits at |
| NanoGPT Pro | Yes | Personal use only. Set the key to "Subscription only" |
| Ollama Pro or Max | Yes | Buy no extra credits |
| Synthetic | Yes | Every plan allows use beyond it at an extra price. Synthetic does not say whether that can be turned off |
| Vercel Token Pass | Yes | Turn on "Restrict to Token Pass only" when you make the key. Business use needs its Pro plan as well |
| Z.ai GLM Coding Plan | No | Its rules keep it for the coding tools on its own list |

A key that is made the ordinary way can go on from your credit when the plan is used up, and AGNTI could not see that. So it asks you to say that the key is made as described before it is added.

Kilo Pass is different: it gives you credit in dollars. AGNTI treats Kilo as an AI that is paid by use, so your [monthly limit](limit.md) counts it.

What each costs, gives and allows stands in AGNTI, with the day it was read. Companies change these things; their page wins.

## An AI with a key, paid by use

A key is a long password that a company gives you on its site. This kind bills you for each use.

Under **Add another**, press **Another plan, or a key** and choose OpenAI, Anthropic, Google, Mistral, Kilo or OpenRouter. For any other company, choose **Another AI** and give its address: most offer the same kind.

1. Paste the key. It is kept in a file only you can read, and never shown again.
2. Choose a model.
3. Look at its two prices, so that AGNTI can stop at your [monthly limit](limit.md). For the companies AGNTI knows they are filled in, with the day they were read. Change them if the company's page says something else. For another company, type them.

## An AI on your own computer

Free for each question, and nothing leaves the computer. AGNTI leaves out models that Ollama passes on to a company, whose names end in "cloud". It goes by the name, so don't rename such a model, and don't put a program here that passes your questions on to a company: AGNTI would take it for an AI on your computer, which may read everything that isn't confidential.

It needs [Ollama](https://ollama.com), a free program that runs models. In **Your AIs**, open **Local AI**. AGNTI looks at what is on the computer first:

- **Nothing yet, on a Mac:** choose a model, and press **Set it up**. AGNTI runs the installer of Ollama's makers, from ollama.com, opens Ollama, and fetches the model. It shows how far each step is, and says beforehand how much there is to fetch. Ollama goes in your Applications folder.
- **Ollama is there and closed:** press **Open it**.
- **Ollama is running:** choose one of its models, or press one that AGNTI suggests to fetch it.
- **On Linux:** install Ollama as its own page says, then press **Look again**.

The suggestions fit the computer's memory. You can leave while something is fetched, and AGNTI uses the model when it is there.

Other model servers that offer the same kind of address work too. Their models are listed there, and are fetched with the server's own program.

**What it is good for.** A small model is weaker than the companies' models, but it is free, and it can be given anything that isn't confidential. AGNTI uses it for this:

- It [sorts the notes you bring in](bring-in.md#agnti-sorts-them) into your projects.
- It writes where each project stands, when the AI that answers Chat may not read your notes.
- It finds what was decided in [a recording](recordings.md), for the same reason.
- It answers in Chat when your other AIs are at their limit, if you [let another one take over](proof.md#use).
- It answers Chat all the time, if you choose it. It does well with simple questions about your notes.
- With Goose, a larger one [builds software](#goose-for-building-with-a-model-of-your-own).

## Goose, for building with a model of your own

[Goose](https://github.com/aaif-goose/goose) is a free, open program that [builds software](building.md). With it, a change to your code is made by a model on your own computer: it costs nothing, and the code goes to no company.

1. In **Your AIs**, open **Goose**, and press **Install it**.
2. AGNTI gives it the largest model your **Local AI** has, and you can choose another. Without a local model, it sends you to **Local AI** first.
3. Choose Goose when you ask for a change.

It works behind a wall that lets it reach the copy of the project and the one model you chose, and nothing else. It does not use the settings of a Goose you may have already. A small model gets less right than the companies' own, so look closely at what it changed. Goose answers no questions in Chat.
