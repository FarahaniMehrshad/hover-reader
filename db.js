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
  find: db.prepare('SELECT id, text FROM texts WHERE hash = ? AND lang = ?'),
  setText: db.prepare('UPDATE texts SET text = ? WHERE id = ?'),
  paged: db.prepare('SELECT id, lang, text, length(data) AS size FROM texts WHERE instr(text, char(12)) > 0'),
  rehash: db.prepare('UPDATE texts SET hash = ? WHERE id = ?'),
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

// Page breaks (form feeds between a book's chapters, see index.html) don't change a text's words or
// their ids, so they are left out of the hash: a book loaded again with them keeps its translations.
const hash = (text) => createHash('sha256').update(text.replace(/\n\f\n/g, '\n\n')).digest('hex');
const pickData = ({ groups = [], sents = {}, ctxSay = {}, page = 0 }) => JSON.stringify({ groups, sents, ctxSay, page });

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
  const h = hash(text), now = Date.now(), found = sql.find.get(h, lang);
  if (found && text.includes('\f') && found.text !== text) sql.setText.run(text, found.id); // now with pages
  return openText(found ? found.id : sql.insert.run(h, lang, text, now, now).lastInsertRowid);
}

// Texts saved with page breaks before they were left out of the hash: rehash them, and fold each into an
// earlier copy without breaks, keeping whichever has more translations and the text with the breaks.
transaction(() => {
  for (const row of sql.paged.all()) {
    const h = hash(row.text), other = db.prepare('SELECT id, length(data) AS size FROM texts WHERE hash = ? AND lang = ? AND id != ?')
      .get(h, row.lang, row.id);
    if (!other) { sql.rehash.run(h, row.id); continue; }
    const [keep, drop] = other.size >= row.size ? [other.id, row.id] : [row.id, other.id];
    sql.remove.run(drop);
    sql.rehash.run(h, keep);
    sql.setText.run(row.text, keep);
  }
});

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
