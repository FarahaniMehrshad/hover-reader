# Hover Reader

Read English texts and hover a word to see what it means in that sentence, see its
pronunciation and hear it. Click a word to see the whole sentence translated.

## Start

```
npm start
```

On Windows you can double-click `start.cmd` instead. The page opens by itself. Ctrl+C stops everything.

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
