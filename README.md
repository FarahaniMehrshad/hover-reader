# Hover Reader

**Read real English without stopping to look words up.** Paste any text and read it in English.
When a word stops you, hover it to see what it means *in that sentence*, how it is pronounced, and hear it.

![Moving the mouse over words shows their meaning and pronunciation; a click shows the whole sentence](docs/images/demo.gif)

The translation stays hidden until you ask for it, so you keep reading English instead of your own language.
The pictures show Persian; you can choose from 18 languages.

## Why it helps

### The right meaning, not a list of them

Claude translates each word with the text around it. The same word gets a different meaning, and a
different pronunciation, depending on the sentence.

| "**wound** a scarf" | "the old **wound**" |
| --- | --- |
| ![wound, /waʊnd/, translated as "wrapped"](docs/images/wound-verb.png) | ![wound, /wund/, translated as "injury"](docs/images/wound-noun.png) |

### Phrasal verbs and idioms as one unit

Hover any part of *put off* or *over the moon* and the whole expression lights up with its real meaning.
Dark mode follows your system.

![Dark mode: hovering "off" highlights "put off" and shows its meaning](docs/images/dark.png)

### Stuck on the whole sentence? Click.

![Clicking "over" shows the meaning of "over the moon" and the translation of the full sentence](docs/images/sentence.png)

### Your texts are kept

Everything you read is saved on your computer with its translations. Rereading doesn't use Claude again.

![The start page: a box to paste a text, a language menu and the list of saved texts](docs/images/start.png)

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
- [Claude Code](https://code.claude.com), signed in with your own account (`claude auth login`)

`npm start` checks these and tells you what is missing. There is nothing to `npm install`.

## How it works

The page and your saved texts run in a Docker container. Translations come from Claude Code on your
computer, through a small bridge that `npm start` runs next to the container. Your Claude login stays
on your computer, and translating counts toward your own Claude usage.

Saved texts are in `data/hover-reader.db`. To change the ports or the model, copy `.env.example` to `.env`.
