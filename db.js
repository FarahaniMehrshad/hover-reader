// Everything worth keeping, in one SQLite file (Node's built-in driver, no dependencies).
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DB_FILE = process.env.DB_FILE || fileURLToPath(new URL('./data/hover-reader.db', import.meta.url));
mkdirSync(dirname(DB_FILE), { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA busy_timeout = 3000;
  CREATE TABLE IF NOT EXISTS texts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    hash       TEXT NOT NULL,               -- sha256 of text, to find the same text again
    lang       TEXT NOT NULL,
    text       TEXT NOT NULL,
    data       TEXT NOT NULL DEFAULT '{}',  -- JSON: translations, see "save" in index.html
    created_at INTEGER NOT NULL,
    opened_at  INTEGER NOT NULL,
    UNIQUE (hash, lang)
  );
  CREATE TABLE IF NOT EXISTS ipa (
    word TEXT PRIMARY KEY,
    ipa  TEXT NOT NULL
  ) WITHOUT ROWID;
`);

const sql = {
  list: db.prepare('SELECT id, lang, substr(text, 1, 120) AS title FROM texts ORDER BY opened_at DESC, id DESC'),
  get: db.prepare('SELECT id, lang, text, data FROM texts WHERE id = ?'),
  find: db.prepare('SELECT id FROM texts WHERE hash = ? AND lang = ?'),
  insert: db.prepare('INSERT INTO texts (hash, lang, text, created_at, opened_at) VALUES (?, ?, ?, ?, ?)'),
  open: db.prepare('UPDATE texts SET opened_at = ? WHERE id = ?'),
  save: db.prepare('UPDATE texts SET data = ? WHERE id = ?'),
  remove: db.prepare('DELETE FROM texts WHERE id = ?'),
  // On a duplicate, keep whichever copy holds more translations.
  importText: db.prepare(`INSERT INTO texts (hash, lang, text, data, created_at, opened_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (hash, lang) DO UPDATE SET data = excluded.data WHERE length(excluded.data) > length(texts.data)`),
  ipaAll: db.prepare('SELECT word, ipa FROM ipa'),
  ipaPut: db.prepare('INSERT INTO ipa (word, ipa) VALUES (?, ?) ON CONFLICT (word) DO UPDATE SET ipa = excluded.ipa'),
};

const hash = (text) => createHash('sha256').update(text).digest('hex');
const pickData = ({ groups = [], sents = {}, ctxSay = {} }) => JSON.stringify({ groups, sents, ctxSay });

function transaction(fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const listTexts = () => sql.list.all();

export function openText(id) {
  const row = sql.get.get(id);
  if (!row) return null;
  sql.open.run(Date.now(), id);
  const { data, ...rest } = row;
  return { ...rest, ...JSON.parse(data) };
}

export function findOrAddText({ text, lang }) {
  const h = hash(text), now = Date.now();
  const id = sql.find.get(h, lang)?.id ?? sql.insert.run(h, lang, text, now, now).lastInsertRowid;
  return openText(id);
}

export const saveText = (id, data) => sql.save.run(pickData(data), id).changes > 0;
export const removeText = (id) => sql.remove.run(id).changes > 0;

export const allIpa = () => Object.fromEntries(sql.ipaAll.all().map((r) => [r.word, r.ipa]));
const putIpa = (entries) => { for (const [word, ipa] of Object.entries(entries)) sql.ipaPut.run(word, ipa); };
export const saveIpa = (entries) => transaction(() => putIpa(entries));

// Takes over what earlier versions kept in the browser. `recent` is newest first.
export const importOld = ({ recent, ipa }) => transaction(() => {
  const now = Date.now();
  recent.forEach((r, i) => sql.importText.run(hash(r.text), r.lang, r.text, pickData(r), now - i, now - i));
  putIpa(ipa);
});
