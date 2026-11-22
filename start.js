// `npm start`: runs everything. The bridge to Claude Code lives in this process, the rest in Docker.
// Ctrl+C stops both.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
if (existsSync('.env')) process.loadEnvFile('.env');

// Read after .env, which can set the model.
const { findClaude, MODEL } = await import('./claude.js');
const { startBridge } = await import('./bridge.js');

const PORT = Number(process.env.HOVER_PORT) || 4321;
const BRIDGE_PORT = Number(process.env.HOVER_BRIDGE_PORT) || 4322;
const URL_ = `http://localhost:${PORT}`;
const { platform } = process;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...opts });
const dockerReady = () => run('docker', ['info', '--format', '{{.OperatingSystem}}']);

function stopWith(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function checkClaude() {
  const [cmd, ...args] = findClaude();
  const res = run(cmd, [...args, 'auth', 'status']);
  if (res.error) stopWith('Claude Code is not installed. Get it from https://code.claude.com, then run this again.');
  let status = null;
  try { status = JSON.parse(res.stdout); } catch { /* an older version: the first translation will tell */ }
  if (status && !status.loggedIn) stopWith('Claude Code is not signed in. Run "claude auth login", then run this again.');
}

// Returns the name Docker gives its host system, e.g. "Docker Desktop".
async function ensureDocker() {
  let info = dockerReady();
  if (info.error) stopWith('Docker is not installed. Get it from https://docs.docker.com/get-started/get-docker/, then run this again.');
  if (info.status === 0) return info.stdout.trim();

  const desktop = `${process.env.ProgramFiles}\\Docker\\Docker\\Docker Desktop.exe`;
  if (platform === 'win32' && existsSync(desktop)) spawn(desktop, { detached: true, stdio: 'ignore' }).unref();
  else if (platform === 'darwin') run('open', ['-a', 'Docker']);
  else stopWith(`Docker is not usable: ${info.stderr.trim()}`);

  console.log('Starting Docker, this can take a minute...');
  for (let i = 0; i < 90; i++) {
    await sleep(2000);
    info = dockerReady();
    if (info.status === 0) return info.stdout.trim();
  }
  return stopWith('Docker did not start. Open Docker Desktop, then run this again.');
}

// Where the container's host.docker.internal leads: this PC's own loopback with Docker Desktop,
// the bridge network's gateway with Docker Engine on Linux.
function bridgeHost(system) {
  if (platform !== 'linux' || /desktop/i.test(system)) return '127.0.0.1';
  const res = run('docker', ['network', 'inspect', 'bridge', '--format', '{{(index .IPAM.Config 0).Gateway}}']);
  return res.stdout.trim() || '172.17.0.1';
}

function openPage() {
  const [cmd, args] = platform === 'win32' ? ['cmd', ['/c', 'start', '', URL_]]
    : platform === 'darwin' ? ['open', [URL_]] : ['xdg-open', [URL_]];
  spawn(cmd, args, { stdio: 'ignore', windowsHide: true }).on('error', () => {});
}

async function pageAnswers() {
  try { return (await fetch(`${URL_}/api/ipa`, { signal: AbortSignal.timeout(2000) })).ok; } catch { return false; }
}

checkClaude();
const system = await ensureDocker();

const token = randomBytes(32).toString('hex'); // new every time, never written to disk
try {
  await startBridge({ host: bridgeHost(system), port: BRIDGE_PORT, token });
} catch (e) {
  if (e.code === 'EADDRINUSE' && await pageAnswers()) {
    console.log(`Hover Reader is already running: ${URL_}`);
    openPage();
    process.exit(0);
  }
  stopWith(e.code === 'EADDRINUSE'
    ? `Port ${BRIDGE_PORT} is in use. Set HOVER_BRIDGE_PORT in .env to another one.` : e.message);
}

mkdirSync('data', { recursive: true }); // or Docker would create it, owned by root
const env = { ...process.env, HOVER_TOKEN: token };
if (platform === 'linux') env.HOVER_USER = `${process.getuid()}:${process.getgid()}`; // so the container can write to data
const compose = (args, opts) => spawnSync('docker', ['compose', ...args], { stdio: 'inherit', env, ...opts });

let stopping = false;
function shutDown(code = 0) {
  if (stopping) return;
  stopping = true;
  console.log('\nStopping Hover Reader...');
  compose(['stop', '-t', '2'], { stdio: 'ignore' });
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => shutDown());

console.log('Starting the container (the first time takes a few minutes)...');
const up = compose(['up', '-d', '--build', '--quiet-pull']);
if (up.status !== 0) stopWith('The container could not be started, see above.');

for (let i = 0; !(await pageAnswers()); i++) {
  if (i === 60) {
    compose(['logs', '--tail', '20']);
    console.error(`\nThe page did not come up at ${URL_}.`);
    shutDown(1);
  }
  await sleep(500);
}
console.log(`\nHover Reader is running: ${URL_}  (model: ${MODEL})\nPress Ctrl+C to stop.`);
openPage();
