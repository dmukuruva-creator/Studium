#!/usr/bin/env node
'use strict';

/*
 * C06-T1 / C06-T2 regression suite — F24.
 *
 * F24: "The app David launches from Finder is not the app being fixed." A bundle
 * built 2026-07-25 kept launching happily while five cycles of fixes landed in the
 * source beside it, and nothing at launch time said so.
 *
 * These tests pin the guard in studium_launcher.sh and the build metadata in
 * install_studium.sh. Every case builds a real bundle from an isolated copy of the
 * source, so mutating "the source" here never touches the repository.
 *
 * The two failure directions are tested deliberately, because a guard that fires on
 * a GOOD bundle is worse than the defect it replaces:
 *   - stale bundle MUST refuse                (cases 3-4, 7-9)
 *   - current bundle MUST launch              (cases 2, 5, 12)
 *
 * Needs permission to bind isolated loopback ports. Never touches port 58743, the
 * repo's own Studium.app, or ~/Applications.
 */

const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SOURCES = ['studium.html', 'studium_server.py', 'studium_launcher.sh', 'install_studium.sh'];

let passed = 0;
let failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + String(detail).slice(0, 900) : '')); }
}

function run(command, args, env, cwd) {
  return new Promise(resolve => {
    const child = spawn(command, args, { cwd: cwd || ROOT, env: Object.assign({}, process.env, env) });
    let stdout = '', stderr = '';
    child.stdout.on('data', c => { stdout += c; });
    child.stderr.on('data', c => { stderr += c; });
    child.on('exit', code => resolve({ code, stdout, stderr }));
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

// Never alert, never open a browser, never linger: exit as soon as ready.
const baseEnv = { STUDIUM_NO_ALERT: '1', STUDIUM_EXIT_AFTER_READY: '1', STUDIUM_ALLOW_STALE: '0' };

function infoValue(text, key) {
  const line = text.split('\n').find(l => l.startsWith(key + '='));
  return line ? line.slice(key.length + 1) : '';
}

(async function () {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'studium-c06-'));
  const src = path.join(tempRoot, 'src');
  const installRoot = path.join(tempRoot, 'app');
  fs.mkdirSync(src, { recursive: true });
  fs.mkdirSync(installRoot, { recursive: true });
  for (const f of SOURCES) fs.copyFileSync(path.join(ROOT, f), path.join(src, f));
  // vendor/ is a build input since C06-T3; install_studium.sh refuses without it.
  fs.cpSync(path.join(ROOT, 'vendor'), path.join(src, 'vendor'), { recursive: true });
  fs.chmodSync(path.join(src, 'install_studium.sh'), 0o755);
  fs.chmodSync(path.join(src, 'studium_launcher.sh'), 0o755);

  const INSTALLER = path.join(src, 'install_studium.sh');
  const bundle = path.join(installRoot, 'Studium.app');
  const exe = path.join(bundle, 'Contents', 'MacOS', 'studium');
  const infoPath = path.join(bundle, 'Contents', 'Resources', 'build-info.txt');
  const htmlSrc = path.join(src, 'studium.html');
  const pristineHtml = fs.readFileSync(htmlSrc);

  const built = await run('bash', [INSTALLER, '--target', installRoot, '--no-open'], {}, src);
  ok('a bundle builds from an isolated source copy', built.code === 0, built.stderr);

  // ── 1. Build metadata carries what staleness detection needs ───────────────
  const info = fs.existsSync(infoPath) ? fs.readFileSync(infoPath, 'utf8') : '';
  ok('build-info.txt records metadata schema 2', infoValue(info, 'schema') === '2', info);
  ok('build-info.txt records the source directory it was built from',
    infoValue(info, 'source_dir') === src, info);
  ok('build-info.txt records a build timestamp', /^\d{4}-\d{2}-\d{2}T/.test(infoValue(info, 'built_at')), info);

  // ── 2. A current bundle launches, and says which build it is ──────────────
  let port = await freePort();
  let res = await run('bash', [exe], Object.assign({}, baseEnv, { STUDIUM_PORT: String(port) }));
  ok('a current bundle launches', res.code === 0, res.stderr);
  ok('a current bundle identifies itself as PACKAGED and verified',
    /PACKAGED build .* verified current against/.test(res.stdout), res.stdout + res.stderr);
  const bundleFirstRun = res.stdout;

  // ── 3-4. The same bundle refuses once the source moves on ─────────────────
  fs.appendFileSync(htmlSrc, '\n<!-- c06 staleness probe -->\n');
  port = await freePort();
  const stale = await run('bash', [exe], Object.assign({}, baseEnv, { STUDIUM_PORT: String(port) }));
  ok('a stale bundle refuses to start', stale.code === 1, 'exit=' + stale.code + ' ' + stale.stdout);
  ok('the refusal says STALE rather than failing silently',
    /REFUSED TO START/.test(stale.stderr) && /STALE/.test(stale.stderr), stale.stderr);
  ok('the refusal names the file that changed',
    /Changed since this build:.*studium\.html/.test(stale.stderr), stale.stderr);
  ok('the refusal names the current source directory', stale.stderr.includes(src), stale.stderr);
  ok('the refusal names how to rebuild',
    /install_studium\.sh/.test(stale.stderr), stale.stderr);
  ok('a refused bundle never reached ready state',
    !/Studium ready at/.test(stale.stdout), stale.stdout);

  // ── 5. The refusal is not sticky: restoring the source clears it ──────────
  fs.writeFileSync(htmlSrc, pristineHtml);
  port = await freePort();
  res = await run('bash', [exe], Object.assign({}, baseEnv, { STUDIUM_PORT: String(port) }));
  ok('restoring the source lets the same bundle launch again', res.code === 0, res.stderr);

  // ── 6. An explicit override exists and is loud ────────────────────────────
  fs.appendFileSync(htmlSrc, '\n<!-- c06 staleness probe 2 -->\n');
  port = await freePort();
  const forced = await run('bash', [exe],
    Object.assign({}, baseEnv, { STUDIUM_PORT: String(port), STUDIUM_ALLOW_STALE: '1' }));
  ok('STUDIUM_ALLOW_STALE=1 overrides the refusal', forced.code === 0, forced.stderr);
  ok('the override warns that checks were skipped',
    /WARNING/.test(forced.stderr) && /SKIPPED/.test(forced.stderr), forced.stderr);
  fs.writeFileSync(htmlSrc, pristineHtml);

  // ── 7. Tampering with the bundle's own payload is refused ─────────────────
  const bundledHtml = path.join(bundle, 'Contents', 'Resources', 'index.html');
  const pristineBundled = fs.readFileSync(bundledHtml);
  fs.appendFileSync(bundledHtml, '\n<!-- tampered -->\n');
  port = await freePort();
  const tampered = await run('bash', [exe], Object.assign({}, baseEnv, { STUDIUM_PORT: String(port) }));
  ok('a bundle modified after build refuses to start', tampered.code === 1, tampered.stdout);
  ok('the tamper refusal names the mismatching file',
    /index\.html/.test(tampered.stderr) && /modified since it was built/.test(tampered.stderr), tampered.stderr);
  fs.writeFileSync(bundledHtml, pristineBundled);

  // ── 8. The 2026-07-25 bundle's shape — no build-info at all — is refused ──
  const savedInfo = fs.readFileSync(infoPath);
  fs.rmSync(infoPath);
  port = await freePort();
  const noInfo = await run('bash', [exe], Object.assign({}, baseEnv, { STUDIUM_PORT: String(port) }));
  ok('a bundle with no build fingerprint refuses to start', noInfo.code === 1, noInfo.stdout);
  ok('the unfingerprinted refusal explains it cannot be verified',
    /predates build fingerprinting/.test(noInfo.stderr), noInfo.stderr);

  // ── 9. install_studium.sh --check reports it, and mutates nothing ─────────
  const beforeCheck = fs.statSync(exe).mtimeMs;
  const checkNoInfo = await run('bash', [INSTALLER, '--target', installRoot, '--check'], {}, src);
  ok('--check reports an unfingerprinted bundle as STALE',
    checkNoInfo.code === 1 && /STALE:/.test(checkNoInfo.stderr), checkNoInfo.stderr);
  ok('--check states that it changed nothing',
    /Nothing was changed or removed/.test(checkNoInfo.stderr), checkNoInfo.stderr);
  ok('--check did not mutate the bundle it inspected',
    fs.statSync(exe).mtimeMs === beforeCheck && !fs.existsSync(infoPath));
  fs.writeFileSync(infoPath, savedInfo);

  // ── 10. An older metadata schema is refused ───────────────────────────────
  fs.writeFileSync(infoPath, savedInfo.toString('utf8').replace('schema=2', 'schema=1'));
  port = await freePort();
  const oldSchema = await run('bash', [exe], Object.assign({}, baseEnv, { STUDIUM_PORT: String(port) }));
  ok('a schema-1 bundle refuses to start', oldSchema.code === 1, oldSchema.stdout);
  ok('the schema refusal names the older installer',
    /older installer/.test(oldSchema.stderr), oldSchema.stderr);
  fs.writeFileSync(infoPath, savedInfo);

  // ── 11. C06-T2: the two surfaces are distinguishable at first run ─────────
  port = await freePort();
  const sourceRun = await run('bash', [path.join(ROOT, 'Studium.command')],
    Object.assign({}, baseEnv, { STUDIUM_PORT: String(port) }));
  ok('the source surface launches', sourceRun.code === 0, sourceRun.stderr);
  ok('the source surface identifies itself as SOURCE',
    /SOURCE build .* running studium\.html directly from/.test(sourceRun.stdout), sourceRun.stdout);
  ok('the two surfaces do not print the same first-run identity',
    sourceRun.stdout.split('\n')[0] !== bundleFirstRun.split('\n')[0],
    sourceRun.stdout.split('\n')[0] + ' vs ' + bundleFirstRun.split('\n')[0]);
  ok('the source surface is never subject to the staleness refusal',
    !/REFUSED TO START/.test(sourceRun.stderr), sourceRun.stderr);

  // ── 12. A bundle whose source tree is gone still launches ─────────────────
  // An installed app on a machine without the repo is legitimate; refusing it would
  // be exactly the "a current bundle is blocked" failure C06-T1 forbids.
  const detached = path.join(tempRoot, 'detached');
  fs.mkdirSync(detached, { recursive: true });
  const detachedBuild = await run('bash', [INSTALLER, '--target', detached, '--no-open'], {}, src);
  ok('a second bundle builds for the detached-source case', detachedBuild.code === 0, detachedBuild.stderr);
  const detachedExe = path.join(detached, 'Studium.app', 'Contents', 'MacOS', 'studium');
  const movedSrc = src + '-moved';
  fs.renameSync(src, movedSrc);
  port = await freePort();
  const orphan = await run('bash', [detachedExe], Object.assign({}, baseEnv, { STUDIUM_PORT: String(port) }));
  ok('a bundle whose source tree is unreachable still launches', orphan.code === 0, orphan.stderr);
  ok('it says staleness could not be checked rather than pretending it was',
    /staleness not checked/.test(orphan.stderr), orphan.stderr);
  fs.renameSync(movedSrc, src);

  // ── 13. An empty vendor/ must not build ──────────────────────────────────
  // Two empty trees hash alike, so the tree fingerprint alone would accept a bundle
  // with no offline assets at all. The keystone-asset check is what closes that.
  const hollow = path.join(tempRoot, 'hollow');
  fs.mkdirSync(hollow, { recursive: true });
  for (const f of SOURCES) fs.copyFileSync(path.join(ROOT, f), path.join(hollow, f));
  fs.mkdirSync(path.join(hollow, 'vendor'), { recursive: true });
  fs.chmodSync(path.join(hollow, 'install_studium.sh'), 0o755);
  fs.chmodSync(path.join(hollow, 'studium_launcher.sh'), 0o755);
  const hollowOut = path.join(tempRoot, 'hollow-app');
  fs.mkdirSync(hollowOut, { recursive: true });
  const hollowBuild = await run('bash', [path.join(hollow, 'install_studium.sh'), '--target', hollowOut, '--no-open'], {}, hollow);
  ok('a build with an empty vendor/ is rejected', hollowBuild.code !== 0, 'exit=' + hollowBuild.code);
  ok('the rejection names a missing vendored asset',
    /vendor\/(katex|pdfjs)/.test(hollowBuild.stderr), hollowBuild.stderr);
  ok('no bundle was installed from the rejected build',
    !fs.existsSync(path.join(hollowOut, 'Studium.app')));

  // ── 14. A build with vendor/ entirely absent is rejected earlier still ────
  const noVendor = path.join(tempRoot, 'novendor');
  fs.mkdirSync(noVendor, { recursive: true });
  for (const f of SOURCES) fs.copyFileSync(path.join(ROOT, f), path.join(noVendor, f));
  fs.chmodSync(path.join(noVendor, 'install_studium.sh'), 0o755);
  const noVendorOut = path.join(tempRoot, 'novendor-app');
  fs.mkdirSync(noVendorOut, { recursive: true });
  const noVendorBuild = await run('bash', [path.join(noVendor, 'install_studium.sh'), '--target', noVendorOut, '--no-open'], {}, noVendor);
  ok('a build with no vendor/ at all is rejected', noVendorBuild.code !== 0, 'exit=' + noVendorBuild.code);
  ok('the rejection says which source is missing',
    /required source missing/.test(noVendorBuild.stderr), noVendorBuild.stderr);

  fs.rmSync(tempRoot, { recursive: true, force: true });
  console.log('\nbundle-freshness.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(function (error) {
  console.error(error);
  process.exit(1);
});
