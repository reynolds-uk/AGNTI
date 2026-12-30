# Security

## Which version is looked after

The newest release, and what is on `main`. A fault that matters is mended in a new release; older ones are not changed. [The list of changes](../CHANGELOG.md) says what each release mended.

AGNTI is young. It is made and read with the help of AIs, and no outside security company has looked at it yet.

## Reporting a problem

**Do not open a public issue for a security problem.**

Report it privately: open this repository's **Security** tab and choose **Report a vulnerability**.
Say what you found, how to reproduce it, and what it could let someone do.

You will get a reply, but there is no fixed response time.

Problems in a program AGNTI borrows belong to that program's own project.
They are listed in [THIRD-PARTY.md](THIRD-PARTY.md). If you are not sure, report it here.

## What is a boundary

AGNTI does not trust an AI. The operating system and AGNTI's own server are the boundary. [Security, in the guide](guide/security.md) says in plain words what protects your notes.

| Boundary | What it is meant to stop |
|---|---|
| Sign-in on every address that holds something, for one owner. Another AI app needs a key of its own, and that is off until you switch it on | Anyone else on your network reading or changing notes |
| AGNTI listens on its own computer only, unless you change that setting. A phone comes in over a private network you set up | Anyone on the internet reaching it |
| Each company's AI starts without your notes, and what is confidential goes to none outside your computer | A company getting what you did not mean to give it |
| Company programs answer in an empty folder, with their own tools switched off where the program has a switch for each, and on a Mac behind the system's sandbox | A program reading the record, or acting on words it was sent |
| Notes or the web, never both at once | Words of yours ending up in what an AI searches for |
| Software is built on a copy and checked without a network. Only the owner puts it in | A change that nobody looked at |
| A notice holds a fixed title and a page, is encrypted for one device, and goes only to devices that are signed in, never to an address inside your network | The maker of a phone reading it; a page using AGNTI to reach into your home |
| Calendars and mail are only ever read | An AI, or a fault, sending or deleting something |

**For jobs on a second computer,** planned for 0.2 and off until then:

| Boundary | What it is meant to stop |
|---|---|
| A separate user for jobs, which owns nothing | An agent reading the owner's files |
| A sandbox on files and network | Writing outside the job's folder; reaching anything except the local model gateway and the local search service |
| A firewall, on a Mac | Traffic the sandbox missed |
| A spending key per job, held outside the sandbox | Spending past the job's budget; using a model that was not allowed |
| A lease, and a verified stop | A job running on after the program that started it has stopped, and processes that escape |
| Checks run outside the agent, with test files it cannot change | An agent passing its own work |
| No route from the machine that runs jobs to the machine that holds the record | A job reaching the owner's data, even if everything else fails |

What looks like a key or a password is masked before it is kept with a job. The parts of web pages that a job used are kept as they were.

## What is not a boundary

- **An AI.** Its instructions and promises are not a security control. Assume it will try anything its permissions allow.
- **Anything an AI reads,** including web pages, mail, invitations and files. It is untrusted input, and it can make an answer wrong.
- **Dependencies.** Every package in the code is pinned to an exact version. The companies' programs and a model server are not, because you install those yourself. None is trusted.
- **Hosted models.** Anything sent to a hosted model leaves your machine.
- **Your own sign-in on the computer.** Someone signed in as you can read what you can. AGNTI does not encrypt the record.

## Known weak points

- **What was found on the web stays in the conversation.** When you ask about your notes after it, an AI is shown both, and words from a page could steer that answer. It still cannot look anything up or act.
- **Company programs change.** A new version of one could bring a tool that AGNTI does not know yet. The empty folder and the sandbox are there for that.
- **On Linux** company programs are not used, because there is no such sandbox there yet.
- **The monthly limit** is checked before each question, so the last one can go a little past it.
- **A phone that never reaches AGNTI again** keeps the last things it showed.
- **On one machine,** user separation and the firewall do the work a second machine would. That is weaker.
