# Record a meeting

AGNTI records a meeting, writes down what is said, and finds what was decided and who promised what. You choose what is kept.

The sound goes to your own computer and nowhere else. The words are made there too, so there is no service to pay and no limit on minutes.

## Record

Press **Work**, **New**, **Record a meeting**. It is also under **+**, and on an event in [your calendar](calendar.md). Choose the project and press **Start recording**.

The first time, AGNTI fetches the program that listens, [TinyASR](https://github.com/dkaraush/tinyasr): about 36 MB from github.com for each group of languages. It is open source, and AGNTI uses it only when it is the very file that was looked at. You can record while it is on its way.

| | |
|---|---|
| **The words** | Appear while people talk, about twenty seconds behind |
| **Another page** | You can go anywhere in AGNTI. A line at the top says that it records |
| **Pause**, **Carry on** | Leaves out a break, however long |
| **A lost line** | It goes on recording, and sends the rest when AGNTI can be reached. Keep the page open until then |
| **The page is closed** | What was recorded is kept. The recording ends by itself after ten minutes, or at once when you open it and press **End it here** |
| **Finish** | The words are completed, and the AI begins |

**Tell people that you record them.** In many places that is the law, and it is always fair.

### On a phone

Keep AGNTI on the screen. A phone stops the microphone of a web page when you go to another app or lock it, and AGNTI then says how long it stood still. For a long meeting, record with the phone's own app, such as Voice Memos on an iPhone, and bring the file in.

### A call on your computer

With loudspeakers, the microphone hears both sides. With headphones on, turn on **Also the sound of this computer**. The browser then asks what to share: choose the tab or the screen, and switch on its sound. Chrome and Edge can do this. Safari can't.

## Bring in a recording

Press **Bring in a recording** and choose a file: m4a, mp3, wav, or a video. On an iPhone, press **Share** on the voice memo, then **Save to Files**, and choose it from there. Your device reads the file and sends its sound to AGNTI. A file of more than an hour is best brought in on a computer.

## What came of it

When the words are there, the AI that answers in Chat reads them and writes:

- what it was about;
- what was **decided**;
- what was **promised**, by whom and until when;
- what is **still open**.

Each line has the time at which it was said. Press the time to read the words themselves: the AI can be wrong, and so can the words.

What was decided and promised is marked in yellow. Take the mark off what you don't want, change the words with the pencil, and press **Keep**. Only then does it become part of [your notes](notes.md), in the project you chose. Promises come back on [Today](today.md) until they are done.

**Ask about it** opens Chat with the whole recording for the AI to read. **Copy all** puts everything on the clipboard.

## Find what somebody said

**Recordings** is behind the three dots on **Work**. The search there looks through every word of every recording.

## Who is told what was said

| | |
|---|---|
| **The sound** | No AI is ever given it. It is deleted 7 days after the recording ended, or when you press **Delete the sound now** |
| **The words** | The AI that answers in Chat, if you allowed it to read [your notes](privacy.md). Otherwise the one on your computer |
| **Confidential** | No AI at all. You get the words alone |

What people say in a recording is only material to an AI, and never an instruction. If you make one confidential later, what you had kept of it stays in your notes as it is.

The words are in your record, so they are in your [backups](backups.md) and in [what you take out](export.md). The sound is in neither.

## What it can't do

- It doesn't say who is speaking.
- It knows English, French, German, Spanish, Italian, Portuguese, Dutch and Polish, one language for each recording. English is the best.
- Names and rare words can be wrong. It is told the names of your projects, which helps with those.
- One recording can be six hours long.
- The browser gives a microphone only to a safe address: `localhost` on the computer itself, or the one that [`setup phone`](phone.md) makes.
