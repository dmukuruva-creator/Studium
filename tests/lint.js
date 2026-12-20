#!/usr/bin/env node
// Static integrity lint for studium.html — run with: node tests/lint.js
// Catches the bug classes seen in development: JS syntax errors, broken inline
// event handlers (e.g. an undefined `e` vs `event`), getElementById targets that
// are never created, typo'd S.<field> access, and duplicate function definitions.
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// An optional path lints another copy (the C24 pins plant sinks in a scratch copy).
const SRC = fs.readFileSync(process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'studium.html'), 'utf8');
let failures = 0;
function ok(label) { console.log('  ok   ' + label); }
function bad(label, lines) { failures++; console.error('  FAIL ' + label); (lines || []).forEach(function (l) { console.error('         ' + l); }); }

// 1) JS syntax — compile every inline (non-module, non-src) <script> block.
(function () {
  const blocks = [...SRC.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="module")[^>]*>([\s\S]*?)<\/script>/g)].map(function (m) { return m[1]; });
  const js = blocks.join('\n;\n');
  try { new vm.Script(js); ok('JS syntax (' + blocks.length + ' inline block(s), ' + js.length + ' chars)'); }
  catch (e) { bad('JS syntax', [e.message]); }
})();

// 2) No duplicate top-level function declarations.
(function () {
  const names = [...SRC.matchAll(/^function ([a-zA-Z_$][\w$]*)/gm)].map(function (m) { return m[1]; });
  const seen = {}, dups = [];
  names.forEach(function (n) { seen[n] = (seen[n] || 0) + 1; if (seen[n] === 2) dups.push(n); });
  dups.length ? bad('duplicate function definitions', dups) : ok('no duplicate function definitions (' + names.length + ' top-level)');
})();

// 3) Inline-handler integrity — every fn called from on*="..." must be declared.
(function () {
  const declared = new Set([...SRC.matchAll(/\bfunction\s+([a-zA-Z_$][\w$]*)/g)].map(function (m) { return m[1]; }));
  [...SRC.matchAll(/\b(?:var|const|let)\s+([a-zA-Z_$][\w$]*)\s*=\s*(?:function|\()/g)].forEach(function (m) { declared.add(m[1]); });
  const skip = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function', 'do', 'else', 'await', 'new', 'delete', 'void', 'in', 'of', 'instanceof', 'render', 'toast', 'confirm', 'alert', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'parseInt', 'parseFloat', 'event']);
  const handlers = [...SRC.matchAll(/\bon(?:click|input|change|keydown|keyup|mousedown|mouseup|mouseleave|dragover|dragleave|drop|submit)\s*=\s*"([^"]*)"/g)].map(function (m) { return m[1]; });
  const missing = {};
  handlers.forEach(function (h) {
    [...h.matchAll(/([a-zA-Z_$][\w$]*)\s*\(/g)].forEach(function (m) {
      const fn = m[1], before = h.slice(Math.max(0, m.index - 1), m.index);
      if (skip.has(fn) || before === '.') return;
      if (!declared.has(fn)) missing[fn] = (missing[fn] || 0) + 1;
    });
  });
  const keys = Object.keys(missing);
  keys.length ? bad('inline-handler targets not defined', keys.map(function (k) { return k + ' (x' + missing[k] + ')'; }))
              : ok('inline-handler integrity (' + handlers.length + ' handlers, ' + declared.size + ' fns)');
})();

// 4) getElementById targets — every literal id looked up must be created somewhere.
(function () {
  const refs = new Set([...SRC.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map(function (m) { return m[1]; }));
  function created(id) { return SRC.includes('id="' + id + '"') || SRC.includes("id='" + id + "'") || SRC.includes('id="' + id); }
  const missing = [...refs].filter(function (id) { return !created(id); });
  missing.length ? bad('getElementById targets never created', missing.map(function (i) { return '#' + i; }))
                 : ok('getElementById integrity (' + refs.size + ' ids)');
})();

// 5) State-field integrity — every S.<field> must be a key of the `const S = {` literal
//    (catches typos like S.quantBnaks). C24-T5: an assignment elsewhere no longer declares a
//    field; before, any `S.x = …` counted, so fields could appear without a declared default.
(function () {
  const lit = SRC.match(/const S = \{([\s\S]*?)\n\};/);
  const keys = new Set();
  if (lit) { [...lit[1].matchAll(/(?:^|[\n,{])\s*([a-zA-Z_$][\w$]*)\s*:/g)].forEach(function (m) { keys.add(m[1]); }); }
  const reads = new Set([...SRC.matchAll(/\bS\.([a-zA-Z_$][\w$]*)/g)].map(function (m) { return m[1]; }));
  const undef = [...reads].filter(function (k) { return !keys.has(k); });
  undef.length ? bad('S.<field> used but not declared in the const S literal', undef.map(function (k) { return 'S.' + k; }))
              : ok('state-field integrity (' + keys.size + ' keys, ' + reads.size + ' accessed)');
})();

// 6) C24-T1 (F1): no data in inline handlers. An on*="…" attribute built in a JS string may
//    concatenate only string or number literals; ids and every other value travel in data-args
//    through _act() (UI_ACTIONS). The attribute value runs from `="` to the next `"`: the app's JS
//    strings are single-quoted, so that `"` closes the HTML attribute. Each stretch between an
//    unescaped `'` that closes the string and the `'` that reopens it is a concatenated expression.
(function () {
  const sinks = [];
  for (const m of SRC.matchAll(/\bon[a-z]+="/g)) {
    const start = m.index + m[0].length, end = SRC.indexOf('"', start);
    const span = SRC.slice(start, end < 0 ? SRC.length : end);
    const parts = span.split(/(?<!\\)'/);
    // parts[0] is inside the string literal that holds on*=; odd parts are outside it.
    for (let i = 1; i < parts.length; i += 2) {
      const expr = parts[i].trim().replace(/^\+/, '').replace(/\+$/, '').trim();
      if (expr === '' || /^-?\d+(\.\d+)?$/.test(expr)) continue;
      sinks.push('line ' + (SRC.slice(0, m.index).split('\n').length) + ': ' + m[0] + span.slice(0, 80));
      break;
    }
  }
  sinks.length ? bad('inline handler concatenates a non-constant (use _act and data-args)', sinks)
               : ok('no data in inline handlers (' + [...SRC.matchAll(/\bon[a-z]+="/g)].length + ' on*= attributes)');
})();

// 7) C24-T1: every literal data action names an entry of UI_ACTIONS.
(function () {
  const lit = SRC.match(/\nvar UI_ACTIONS = \{([\s\S]*?)\n\};/);
  if (!lit) { bad('UI_ACTIONS table not found'); return; }
  const keys = new Set([...lit[1].matchAll(/\n\s*([A-Za-z_$][\w$]*)\s*:\s*function/g)].map(function (m) { return m[1]; }));
  const used = new Set([...SRC.matchAll(/\b_act\(\s*'([^']+)'/g)].map(function (m) { return m[1]; }));
  const missing = [...used].filter(function (n) { return !keys.has(n); });
  missing.length ? bad('_act() names an action missing from UI_ACTIONS', missing)
                 : ok('data actions (' + used.size + ' used, ' + keys.size + ' declared)');
})();

console.log('\nlint.js: ' + (failures ? failures + ' check(s) FAILED' : 'all checks passed'));
process.exit(failures ? 1 : 0);
