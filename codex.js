import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { findCli } from './cli.js';

const findCodex = () => findCli('codex', process.env.CODEX_BIN);
const notInstalled = 'Codex CLI was not found. Install it or set CODEX_BIN to its executable in .env.';
const signIn = 'Sign in to Codex CLI with `codex login`, then refresh the model list.';
const cacheMs = 60_000;
let cachedCatalog;
let discovery;

export const isCodexModel = (model) => model === undefined || (typeof model === 'string' && /^[a-z\d][a-z\d._:-]{0,127}$/i.test(model));

function spawnCodex(args, timeout, signal, setup, onLine, onClose) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({ error: 'Stopped.' });
    let child;
    try {
      const [cmd, ...first] = findCodex();
      child = spawn(cmd, [...first, ...args], { cwd: tmpdir(), windowsHide: true });
    } catch (e) {
      resolve({ error: e.message });
      return;
    }

    let finished = false, stderr = '';
    const finish = (value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve(value);
    };
    const stop = () => { child.kill(); finish({ error: 'Stopped.' }); };
    const timer = setTimeout(() => {
      child.kill();
      finish({ error: 'Codex CLI timed out. Try again.' });
    }, timeout);
    signal?.addEventListener('abort', stop, { once: true });
    child.stdin.on('error', () => {}); // reported by the child close event
    child.stderr.setEncoding('utf8').on('data', (data) => { stderr = (stderr + data).slice(-2000); });
    child.on('error', (e) => finish({ error: e.code === 'ENOENT' ? notInstalled : e.message }));
    child.on('close', (code) => { if (!finished) finish(onClose(code, stderr)); });
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (finished) return;
      let message;
      try { message = JSON.parse(line); } catch { return; }
      const result = onLine(message, child.stdin);
      if (result) { child.kill(); finish(result); }
    });
    setup(child.stdin);
  });
}

function documentedError(message, fallback) {
  const reason = typeof message === 'string' ? message.trim() : '';
  if (/not logged in|not signed in|authentication required|unauthorized|\b401\b/i.test(reason)) return signIn;
  if (/unexpected argument|unrecognized subcommand/i.test(reason)) {
    return 'Update Codex CLI to a current version and try again.';
  }
  return reason ? reason.slice(-600) : fallback;
}

function discoverCodex() {
  const send = (input, message) => input.write(JSON.stringify(message) + '\n');
  const list = (input, cursor) => send(input, { id: 2, method: 'model/list', params: { limit: 100, includeHidden: false, ...(cursor ? { cursor } : {}) } });
  const models = new Map();
  const cursors = new Set();
  let defaultModel = null;
  return spawnCodex([
    'app-server', '--listen', 'stdio://', '-c', 'model_provider="openai"', '-c', 'mcp_servers={}', '--disable', 'apps', '--disable', 'plugins',
  ], 10_000, undefined, (input) => send(input, {
    id: 0, method: 'initialize', params: { clientInfo: { name: 'hover_reader', title: 'Hover Reader', version: '1.0.0' } },
  }), (message, input) => {
    if (![0, 1, 2].includes(message?.id)) return;
    if (message.error) return { error: documentedError(message.error.message, 'Could not read Codex CLI models.') };
    if (message.id === 0) {
      send(input, { method: 'initialized' });
      send(input, { id: 1, method: 'account/read', params: { refreshToken: false } });
    } else if (message.id === 1) {
      if (message.result?.requiresOpenaiAuth && !message.result.account) return { error: signIn };
      list(input);
    } else {
      if (!Array.isArray(message.result?.data)) return { error: 'Codex CLI returned an invalid model list.' };
      for (const item of message.result.data) {
        const id = item?.model;
        if (!id || !isCodexModel(id) || item.hidden || (item.inputModalities && !item.inputModalities.includes('text'))) continue;
        models.set(id, { id, name: typeof item.displayName === 'string' ? item.displayName : id });
        if (item.isDefault) defaultModel = id;
      }
      const cursor = message.result.nextCursor;
      if (cursor && !cursors.has(cursor)) {
        cursors.add(cursor);
        list(input, cursor);
      } else return { models: [...models.values()], default: defaultModel };
    }
  }, (code, stderr) => ({ error: documentedError(stderr, `Codex CLI model discovery exited with code ${code}.`) }));
}

export function codexCatalog(refresh = false) {
  if (!refresh && cachedCatalog?.until > Date.now()) return Promise.resolve(cachedCatalog.value);
  discovery ??= discoverCodex().then((value) => {
    cachedCatalog = { until: Date.now() + (value.error ? 5_000 : cacheMs), value };
    return value;
  }).finally(() => { discovery = null; });
  return discovery;
}

export async function callCodex(model, instructions, prompt, onLine, signal) {
  let answer = '', failure = '', completed = false;
  const result = await spawnCodex([
    '--ask-for-approval', 'never', 'exec', '--json', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config',
    '-c', 'web_search="disabled"', '-c', 'mcp_servers={}', '-c', 'project_doc_max_bytes=0',
    '--disable', 'shell_tool', '--disable', 'view_image', '--disable', 'apps', '--disable', 'plugins', '--disable', 'multi_agent',
    '-c', `developer_instructions=${JSON.stringify(instructions)}`,
    ...(model ? ['--model', model] : []), '-',
  ], 180_000, signal, (input) => input.end(prompt), (message) => {
    if (message?.type === 'item.completed' && message.item?.type === 'agent_message' && typeof message.item.text === 'string') {
      answer = message.item.text;
    }
    if (message?.type === 'turn.completed') completed = true;
    if (message?.type === 'turn.failed' || message?.type === 'error') failure = message.error?.message || message.message || failure;
  }, (code, stderr) => (code === 0 && completed && answer.trim()
    ? { answer }
    : { error: documentedError(failure || stderr, code === 0 ? 'Codex CLI returned no answer.' : `Codex CLI exited with code ${code}.`) }));
  if (result.error) return result.error;
  for (const line of result.answer.split(/\r?\n/)) if (line.trim()) onLine(line);
  return null;
}
