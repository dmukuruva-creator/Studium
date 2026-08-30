#!/usr/bin/env node
'use strict';

const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const LAUNCHER = path.join(ROOT, 'studium_launcher.sh');
const INSTALLER = path.join(ROOT, 'install_studium.sh');
let passed = 0;
let failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}

function listen(server, port = 0) {
  return new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', () => resolve(server.address().port)));
}
function close(server) { return new Promise(resolve => server.close(resolve)); }
function run(command, args, env) {
  return new Promise(resolve => {
    const child = spawn(command, args, { cwd: ROOT, env: Object.assign({}, process.env, env) });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('exit', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}
function waitForPort(port, timeoutMs = 4000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    function attempt() {
      const socket = net.connect(port, '127.0.0.1');
      socket.once('connect', () => { socket.destroy(); resolve(); });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error('port ' + port + ' did not open'));
        else setTimeout(attempt, 40);
      });
    }
    attempt();
  });
}
function request(port, host, origin) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (origin) headers.Origin = origin;
    const req = http.request({ hostname: '127.0.0.1', port, path: '/health', method: 'POST', headers }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}
function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return false; }
}
function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
async function freePort() {
  const server = net.createServer();
  const port = await listen(server);
  await close(server);
  return port;
}

(async function () {
  fs.chmodSync(LAUNCHER, 0o755);
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'studium-launch-test-')) + path.sep;
  const baseEnv = { TMPDIR: tempRoot, STUDIUM_NO_OPEN: '1', STUDIUM_NO_ALERT: '1' };

  console.log('\nCanonical Host/Origin health POST');
  const identityPort = await freePort();
  const identity = spawn('python3', ['studium_server.py'], { cwd: ROOT, env: Object.assign({}, process.env, { STUDIUM_PORT: String(identityPort) }) });
  await waitForPort(identityPort);
  ok('canonical mutation succeeds', await request(identityPort, '127.0.0.1:' + identityPort, 'http://127.0.0.1:' + identityPort) === 200);
  ok('localhost Host alias is rejected', await request(identityPort, 'localhost:' + identityPort, 'http://127.0.0.1:' + identityPort) === 403);
  ok('foreign Origin is rejected', await request(identityPort, '127.0.0.1:' + identityPort, 'https://evil.example') === 403);
  identity.kill('SIGTERM');
  await new Promise(resolve => identity.once('exit', resolve));

  console.log('\nUnknown port owner');
  const fake = net.createServer();
  const occupiedPort = await listen(fake);
  const refused = await run('bash', [LAUNCHER, 'studium.html'], Object.assign({}, baseEnv, { STUDIUM_PORT: String(occupiedPort), STUDIUM_EXIT_AFTER_READY: '1' }));
  ok('launcher refuses an occupied port', refused.code !== 0 && /already owned/.test(refused.stderr), refused.stderr);
  ok('unknown listener remains alive and untouched', fake.listening);
  await close(fake);

  console.log('\nOwned stale helper and normal cleanup');
  const ownedPort = await freePort();
  const old = spawn('python3', ['studium_server.py'], { cwd: ROOT, env: Object.assign({}, process.env, { STUDIUM_PORT: String(ownedPort) }) });
  await waitForPort(ownedPort);
  fs.writeFileSync(path.join(tempRoot, 'studium-' + ownedPort + '.pid'), String(old.pid) + '\n');
  const restarted = await run('bash', [LAUNCHER, 'studium.html'], Object.assign({}, baseEnv, { STUDIUM_PORT: String(ownedPort), STUDIUM_EXIT_AFTER_READY: '1' }));
  const oldWasReplaced = restarted.code === 0 && !isAlive(old.pid);
  ok('verified stale Studium helper is replaced gracefully', oldWasReplaced, restarted.stderr);
  ok('launcher announces the canonical URL', restarted.stdout.includes('http://127.0.0.1:' + ownedPort + '/studium.html'), restarted.stdout);
  await new Promise(resolve => setTimeout(resolve, 100));
  const probe = net.connect(ownedPort, '127.0.0.1');
  const closedAfterExit = await new Promise(resolve => {
    probe.once('connect', () => { probe.destroy(); resolve(false); });
    probe.once('error', () => resolve(true));
  });
  ok('normal launcher exit leaves no helper listening', closedAfterExit);
  ok('owned PID file is removed on exit', !fs.existsSync(path.join(tempRoot, 'studium-' + ownedPort + '.pid')));
  if (isAlive(old.pid)) old.kill('SIGTERM');

  console.log('\nAtomic, fingerprinted bundle');
  const installRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'studium-bundle-test-'));
  const built = await run('bash', [INSTALLER, '--target', installRoot, '--no-open'], { STUDIUM_NO_ALERT: '1' });
  const bundle = path.join(installRoot, 'Studium.app');
  const resources = path.join(bundle, 'Contents', 'Resources');
  ok('installer creates a validated temp-target bundle', built.code === 0 && fs.existsSync(path.join(resources, 'build-info.txt')), built.stderr);
  const info = fs.readFileSync(path.join(resources, 'build-info.txt'), 'utf8');
  ok('build metadata exposes source hash and timestamp', /built_at=\d{4}-\d{2}-\d{2}T/.test(info) && info.includes('html_sha256=' + sha256(path.join(ROOT, 'studium.html'))));
  const healthyCheck = await run('bash', [INSTALLER, '--target', installRoot, '--check', '--no-open'], {});
  ok('non-mutating --check accepts a matching bundle', healthyCheck.code === 0, healthyCheck.stderr);

  const bundlePort = await freePort();
  const bundleServer = spawn('python3', [path.join(resources, 'studium_server.py')], { cwd: resources, env: Object.assign({}, process.env, { STUDIUM_PORT: String(bundlePort) }) });
  await waitForPort(bundlePort);
  ok('temp bundle completes canonical health mutation', await request(bundlePort, '127.0.0.1:' + bundlePort, 'http://127.0.0.1:' + bundlePort) === 200);
  bundleServer.kill('SIGTERM');
  await new Promise(resolve => bundleServer.once('exit', resolve));

  fs.appendFileSync(path.join(resources, 'index.html'), '\n<!-- injected drift -->\n');
  const driftedHash = sha256(path.join(resources, 'index.html'));
  const driftCheck = await run('bash', [INSTALLER, '--target', installRoot, '--check', '--no-open'], {});
  ok('--check rejects a stale or modified bundle', driftCheck.code !== 0 && /DRIFT/.test(driftCheck.stderr), driftCheck.stderr);

  const brokenSource = fs.mkdtempSync(path.join(os.tmpdir(), 'studium-broken-installer-'));
  fs.copyFileSync(INSTALLER, path.join(brokenSource, 'install_studium.sh'));
  const failedBuild = await run('bash', [path.join(brokenSource, 'install_studium.sh'), '--target', installRoot, '--no-open'], {});
  ok('pre-validation build failure preserves the prior bundle', failedBuild.code !== 0 && sha256(path.join(resources, 'index.html')) === driftedHash, failedBuild.stderr);

  const shimRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'studium-mv-shim-'));
  const mvCount = path.join(shimRoot, 'count');
  const mvShim = path.join(shimRoot, 'mv');
  fs.writeFileSync(mvShim, [
    '#!/bin/sh',
    'count=0',
    '[ ! -f "$STUDIUM_MV_COUNT_FILE" ] || count="$(sed -n "1p" "$STUDIUM_MV_COUNT_FILE")"',
    'count=$((count + 1))',
    'printf "%s\\n" "$count" > "$STUDIUM_MV_COUNT_FILE"',
    '[ "$count" -ne 2 ] || exit 73',
    'exec /bin/mv "$@"',
    '',
  ].join('\n'), { mode: 0o755 });
  const swapFailed = await run('bash', [INSTALLER, '--target', installRoot, '--no-open'], {
    PATH: shimRoot + path.delimiter + process.env.PATH,
    STUDIUM_MV_COUNT_FILE: mvCount,
  });
  ok('post-rename swap failure restores the prior bundle', swapFailed.code !== 0 && sha256(path.join(resources, 'index.html')) === driftedHash, swapFailed.stderr);
  fs.rmSync(shimRoot, { recursive: true, force: true });

  const rebuilt = await run('bash', [INSTALLER, '--target', installRoot, '--no-open'], {});
  ok('a validated rebuild replaces drift and passes --check', rebuilt.code === 0 && (await run('bash', [INSTALLER, '--target', installRoot, '--check'], {})).code === 0);
  const bundledLaunchPort = await freePort();
  const bundledLaunch = await run('bash', [path.join(bundle, 'Contents', 'MacOS', 'studium')], Object.assign({}, baseEnv, { STUDIUM_PORT: String(bundledLaunchPort), STUDIUM_EXIT_AFTER_READY: '1' }));
  ok('the built launcher reaches ready state and cleans up', bundledLaunch.code === 0 && bundledLaunch.stdout.includes('http://127.0.0.1:' + bundledLaunchPort + '/index.html'), bundledLaunch.stderr);

  fs.rmSync(brokenSource, { recursive: true, force: true });
  fs.rmSync(installRoot, { recursive: true, force: true });

  fs.rmSync(tempRoot, { recursive: true, force: true });
  console.log('\nlaunch.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(function (error) {
  console.error(error);
  process.exit(1);
});
