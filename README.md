# Hover Reader

**Read real English without stopping to look words up.** Paste any text and read it in English.
When a word stops you, hover it to see what it means *in that sentence*, how it is pronounced, and hear it.

![Moving the mouse over words shows their meaning and pronunciation; a click shows the whole sentence](docs/images/demo.gif)

The translation stays hidden until you ask for it, so you keep reading English instead of your own language.
The pictures show Persian; you can choose from 18 languages.

## Why it helps

### The right meaning, not a list of them

Your chosen model translates each word with the text around it. The same word gets a different meaning, and a
different pronunciation, depending on the sentence.

| "**wound** a scarf" | "the old **wound**" |
| --- | --- |
| ![wound, /waʊnd/, translated as "wrapped"](docs/images/wound-verb.png) | ![wound, /wund/, translated as "injury"](docs/images/wound-noun.png) |

### Phrasal verbs and idioms as one unit

Hover any part of *put off* or *over the moon* and the whole expression lights up with its real meaning.
The reader follows your system's light or dark setting by default. Choose a color, reading font, font size, or page layout in the reader's view settings.

![Dark mode: hovering "off" highlights "put off" and shows its meaning](docs/images/dark.png)

### Stuck on the whole sentence? Click.

![Clicking "over" shows the meaning of "over the moon" and the translation of the full sentence](docs/images/sentence.png)

### Your texts are kept

Everything you read is saved on your computer with its translations. Rereading reuses those translations.

![The start page: a box to paste a text, a language menu and the list of saved texts](docs/images/start.png)

Open an EPUB or paste text to read on two facing pages on wide screens or one page on a smaller screen.
Turn pages with the arrow keys, the on-screen buttons, or a swipe. Click or tap the page number to open the reader toolbars.
The contents sidebar lets you jump to chapters or search within a text. Hover Reader remembers where you left off.

### Practise the words you save

Click a word and press **☆ Practice this**, or press **S** with the mouse over it. **Practice** asks the words that are due:
you write what each one means and a sentence with it, and your chosen model checks both. When the sentence doesn't work, you get
a good one to write out. Words you get right come back after longer and longer gaps (1, 2, 4, 8, 16 days and more).
A word is **Learned** once you still get it right after 16 days. Words you keep missing are marked **Needs work**.

## Start

```
git clone https://github.com/FarahaniMehrshad/hover-reader.git
cd hover-reader
npm start
```

On Windows you can double-click `start.cmd` instead of `npm start`. The page opens by itself. Ctrl+C stops everything.

## You need

- [Docker](https://docs.docker.com/get-started/get-docker/)
- [Node.js](https://nodejs.org) 20.12 or newer
- A signed-in CLI for new translations and practice checks. Choose [Codex CLI](https://developers.openai.com/codex/cli) (`codex login`) or [Claude Code](https://code.claude.com) (`claude auth login`).

`npm start` checks these and tells you what is missing. There is nothing to `npm install`.

## How it works

The page and your saved texts run in a Docker container. A small bridge runs Codex CLI or Claude Code on your
computer and uses that CLI's existing sign-in. Usage counts toward that account.

Open **AI model** from the library or **AI provider and model** from the reader's view settings. The picker
loads the models available in your signed-in Codex CLI and remembers the provider and each provider's model
in this browser. After signing in or updating a CLI, use **Refresh model list**.

Saved texts are in `data/hover-reader.db`. Click a word to see which model translated its sentence. With
Claude Code's **Auto** setting, Haiku handles most jobs and Sonnet handles the configured languages and any
sentences Haiku leaves incomplete. Use **Translate again** to redo a sentence. To change ports, executable
paths, or the Claude default, copy `.env.example` to `.env`.
