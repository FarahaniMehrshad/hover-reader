// Runs on your computer alongside the CLI providers and handles AI jobs for the container.
// The container never sees your CLI credentials. Jobs are limited to the ones in claude.js, so
// nobody can use this to run arbitrary prompts, and callers need the token start.js hands out.
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { jobs, modelOptions } from './claude.js';
import { readJson, MAX_JOB } from './request.js';

const sha = (s) => createHash('sha256').update(s).digest();

// Resolves once listening, rejects if the port cannot be used.
export function startBridge({ host, port, token }) {
  const expected = sha(`Bearer ${token}`);

  const server = http.createServer(async (req, res) => {
    const fail = (status, error) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error }));
    };
    if (req.headers.origin || !timingSafeEqual(sha(req.headers.authorization || ''), expected)) return fail(403, 'Forbidden');
    if (req.method === 'GET' && (req.url === '/models' || req.url === '/models?refresh=1')) {
      try {
        const data = await modelOptions(req.url.endsWith('refresh=1'));
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify(data));
      } catch (e) { fail(500, e.message); }
      return;
    }
    const name = req.method === 'POST' ? req.url.slice(1) : '';
    if (!Object.hasOwn(jobs, name)) return fail(404, 'Not found');

    const input = await readJson(req, MAX_JOB);
    if (!input) return;
    if (input.error) return fail(input.status, input.error);
    if (!jobs[name].valid(input.body)) return fail(400, 'Invalid request');
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8' });
    res.flushHeaders();
    jobs[name].run(input.body, res);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
}
