// Hover Reader: a tiny local server that serves the page, keeps your texts, and gets
// translations from a local CLI provider, here or through bridge.js on the host. No dependencies.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as db from './db.js';
import { jobs, str, modelOptions } from './claude.js';
import { readJson, MAX_JOB } from './request.js';

const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || '127.0.0.1'; // the container listens on 0.0.0.0, compose publishes it to this PC only
const BRIDGE = process.env.HOVER_BRIDGE || process.env.CLAUDE_BRIDGE || ''; // e.g. http://host.docker.internal:4322
const bridgeAuth = { authorization: `Bearer ${process.env.BRIDGE_TOKEN}` };
const bridgeUnavailable = 'The AI bridge is not reachable. Start Hover Reader with "npm start" and keep it running.';
const bridgeRestarted = 'The AI bridge was restarted. Stop Hover Reader and run "npm start" again.';
const MAX_DB_BODY = 64 * 1024 * 1024;

const PAGE = new URL('./public/index.html', import.meta.url);
const READER_FONT_ASSET = /^\/(?:literata\.woff2|fonts\/(?:reader-fonts\.css|[a-z0-9-]+\.woff2))$/;
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isLang = (v) => str(v, 40) && v.length > 0;
const isIpa = (v) => isObject(v) && Object.entries(v).every(([k, ipa]) => k.length <= 200 && str(ipa, 200));
const isData = (b) => isObject(b) && (b.groups === undefined || Array.isArray(b.groups))
  && (b.sents === undefined || isObject(b.sents)) && (b.by === undefined || isObject(b.by)) && (b.ctxSay === undefined || isObject(b.ctxSay))
  && (b.page === undefined || (Number.isSafeInteger(b.page) && b.page >= 0))
  && (b.position === undefined || (Number.isSafeInteger(b.position) && b.position >= 0));
const isText = (b) => isObject(b) && isLang(b.lang) && typeof b.text === 'string' && b.text.length > 0;
const isWord = (b) => isObject(b) && isLang(b.lang) && str(b.word, 200) && b.word.trim().length > 0
  && (b.meaning === undefined || str(b.meaning, 500)) && (b.context === undefined || str(b.context, 2000))
  && (b.textId === undefined || b.textId === null || Number.isSafeInteger(b.textId));
const isReview = (b) => isObject(b) && typeof b.meaningOk === 'boolean' && typeof b.sentenceOk === 'boolean';

// Answered with JSON. `run` gets (body, id); null or false means it is not there (`gone` says what).
const dbRoutes = {
  'GET /api/texts': { run: () => db.listTexts() },
  'POST /api/texts': { valid: isText, run: (b) => db.findOrAddText(b) },
  'GET /api/texts/:id': { run: (_, id) => db.openText(id) },
  'PUT /api/texts/:id': { valid: isData, run: (b, id) => db.saveText(id, b) },
  'DELETE /api/texts/:id': { run: (_, id) => db.removeText(id) },
  'GET /api/words': { run: () => db.listWords() },
  'POST /api/words': { valid: isWord, run: (b) => db.addWord(b) },
  'DELETE /api/words/:id': { run: (_, id) => db.removeWord(id), gone: 'This word is no longer saved.' },
  'POST /api/words/:id/review': { valid: isReview, run: (b, id) => db.reviewWord(id, b), gone: 'This word is no longer saved.' },
  'GET /api/ipa': { run: () => db.allIpa() },
  'POST /api/ipa': { valid: isIpa, run: (b) => { db.saveIpa(b); return true; } },
  'POST /api/import': {
    valid: (b) => isObject(b) && isIpa(b.ipa) && Array.isArray(b.recent) && b.recent.every((r) => isText(r) && isData(r)),
    run: (b) => { db.importOld(b); return true; },
  },
};

// Streamed answers from the CLI providers.
const aiRoutes = {
  'POST /api/translate': { valid: jobs.translate.valid, run: (b, res) => runJob('translate', b, res) },
  'POST /api/pronounce': { valid: jobs.pronounce.valid, run: (b, res) => runJob('pronounce', b, res) },
  'POST /api/check': { valid: jobs.check.valid, run: (b, res) => runJob('check', b, res) },
};

const runJob = (name, body, res) => (BRIDGE ? viaBridge(name, body, res) : jobs[name].run(body, res));

async function availableModels(refresh) {
  if (!BRIDGE) return modelOptions(refresh);
  let upstream;
  try {
    upstream = await fetch(`${BRIDGE}/models${refresh ? '?refresh=1' : ''}`, {
      headers: bridgeAuth, signal: AbortSignal.timeout(12_000),
    });
  } catch { throw new Error(bridgeUnavailable); }
  if (upstream.status === 403) throw new Error(bridgeRestarted);
  const data = await upstream.json().catch(() => null);
  if (!upstream.ok || !data) throw new Error(data?.error || 'Could not load AI providers from the bridge.');
  return data;
}

// Hands the job to bridge.js on the host and passes its stream on.
async function viaBridge(name, body, res) {
  const stop = new AbortController();
  res.on('close', () => stop.abort()); // leaving the page also stops the job on the host
  const fail = (error) => { if (!res.destroyed && !res.writableEnded) res.end(JSON.stringify({ error }) + '\n'); };
  let up;
  try {
    up = await fetch(`${BRIDGE}/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...bridgeAuth },
      body: JSON.stringify(body),
      signal: stop.signal,
    });
  } catch {
    return fail(bridgeUnavailable);
  }
  if (!up.ok) {
    return fail(up.status === 403 ? bridgeRestarted
      : (await up.json().catch(() => ({}))).error || `Bridge error ${up.status}`);
  }
  try { await pipeline(Readable.fromWeb(up.body), res); } catch { /* either side went away; the page reports it */ }
}

const hosts = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

const server = http.createServer(async (req, res) => {
  const fail = (status, error) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error }));
  };
  // Only this page may spend your AI usage: reject other sites and rebound hostnames.
  const origin = req.headers.origin;
  if (!hosts.has(req.headers.host) || (origin && !hosts.has(origin.replace(/^http:\/\//, '')))) {
    return fail(403, 'Forbidden');
  }

  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(await readFile(PAGE));
  }
  if (req.method === 'GET' && READER_FONT_ASSET.test(req.url)) {
    const asset = await readFile(new URL(`./public${req.url}`, import.meta.url)).catch(() => null);
    if (!asset) return fail(404, 'Font asset not found');
    const stylesheet = req.url.endsWith('.css');
    res.writeHead(200, {
      'content-type': stylesheet ? 'text/css; charset=utf-8' : 'font/woff2',
      'cache-control': stylesheet ? 'no-cache' : 'public, max-age=86400',
    });
    return res.end(asset);
  }
  if (req.method === 'GET' && (req.url === '/api/models' || req.url === '/api/models?refresh=1')) {
    try {
      const data = await availableModels(req.url.endsWith('refresh=1'));
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    } catch (e) { fail(502, e.message); }
    return;
  }

  const idMatch = /^(\/api\/(?:texts|words))\/(\d{1,15})(\/review)?$/.exec(req.url);
  const name = `${req.method} ${idMatch ? `${idMatch[1]}/:id${idMatch[3] || ''}` : req.url}`;
  const dbRoute = Object.hasOwn(dbRoutes, name) ? dbRoutes[name] : null;
  const aiRoute = Object.hasOwn(aiRoutes, name) ? aiRoutes[name] : null;
  const route = dbRoute || aiRoute;
  if (!route) return fail(404, 'Not found');

  let body;
  if (route.valid) {
    const input = await readJson(req, dbRoute ? MAX_DB_BODY : MAX_JOB);
    if (!input) return;
    if (input.error) return fail(input.status, input.error);
    body = input.body;
    if (!route.valid(body)) return fail(400, 'Invalid request');
  }

  if (aiRoute) {
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
    return aiRoute.run(body, res);
  }
  let result;
  try { result = dbRoute.run(body, idMatch && Number(idMatch[2])); } catch (e) {
    console.error(e);
    return fail(500, `The database could not be used: ${e.message}`);
  }
  if (result === null || result === false) return fail(404, dbRoute.gone || 'This text is no longer saved.');
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(result));
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE'
    ? `Port ${PORT} is already in use. Hover Reader may already be running at http://localhost:${PORT}`
    : e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log(`Hover Reader: http://localhost:${PORT}  (AI: ${BRIDGE ? `bridge at ${BRIDGE}` : 'local CLI'})\nSaved texts:  ${db.DB_FILE}`));
