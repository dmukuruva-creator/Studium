#!/usr/bin/env node
// C15 — both themes are real palettes: every text/background pair meets WCAG AA, and render
// code takes colours from theme tokens instead of hard-coding them.
'use strict';
const { SRC } = require('./_grab');

let pass = 0, fail = 0;
function t(name, cond, detail) { if (cond) pass++; else { fail++; console.log('  FAIL: ' + name + (detail ? ' — ' + detail : '')); } }

function block(selector) {
  const i = SRC.indexOf(selector + '{');
  if (i < 0) throw new Error('missing ' + selector);
  const body = SRC.slice(i + selector.length + 1, SRC.indexOf('\n}', i));
  const out = {};
  for (const m of body.matchAll(/--([\w-]+):([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
// C20-T3: tokens may alias one another (var(--…)), so resolve var() chains
// against the theme being tested before measuring contrast.
function resolve(th) {
  const out = {};
  const get = (k, depth) => {
    const v = th[k];
    if (v === undefined) throw new Error('undefined token --' + k);
    const m = /^var\(--([\w-]+)\)$/.exec(v);
    return m && depth < 8 ? get(m[1], depth + 1) : v;
  };
  for (const k of Object.keys(th)) out[k] = get(k, 0);
  return out;
}
const paperRaw = block(':root');
const nightRaw = Object.assign({}, paperRaw, block(':root[data-theme="slate"]'));
const paper = resolve(paperRaw);
const night = resolve(nightRaw);

function rgba(v) {
  if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v.slice(1).split('').map(c => c + c).join('');
  let m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return [0, 2, 4].map(k => parseInt(m[1].slice(k, k + 2), 16)).concat(1);
  m = /^rgba?\(([^)]+)\)$/.exec(v);
  if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
  throw new Error('unparsed colour ' + v);
}
const over = (fg, bg) => [0, 1, 2].map(k => fg[k] * fg[3] + bg[k] * (1 - fg[3])).concat(1);
function lum(c) { return [0, 1, 2].map(k => { const x = c[k] / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }).reduce((a, x, k) => a + x * [0.2126, 0.7152, 0.0722][k], 0); }
function ratio(fgV, bgV, base) {
  const bg = over(rgba(bgV), rgba(base)), fg = over(rgba(fgV), bg);
  const a = lum(fg), b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const [name, th] of [['paper', paper], ['night', night]]) {
  // C21-T6: the legacy aliases (--tx, --mut, --dim, --surf, --card, --acc, --good, --gold …) are
  // gone; every former pair is now one of the role-token pairs below.
  // C20-T3: the design tokens themselves (DESIGN_SPEC §3.4). Every text colour on both page
  // grounds ≥ 4.5; control borders ≥ 3 (WCAG 1.4.11); button text on both accent fills ≥ 4.5.
  for (const bg of ['bg', 'surface']) {
    for (const fg of ['text', 'text-2', 'text-3', 'accent', 'ok', 'bad', 'warn']) {
      const r = ratio(th[fg], th[bg], th.bg);
      t(`${name}: --${fg} on --${bg} ≥ 4.5`, r >= 4.5, r.toFixed(2));
    }
    const c = ratio(th.control, th[bg], th.bg);
    t(`${name}: --control on --${bg} ≥ 3`, c >= 3, c.toFixed(2));
    const f = ratio(th.accent, th[bg], th.bg);
    t(`${name}: focus ring (--accent) on --${bg} ≥ 3`, f >= 3, f.toFixed(2));
  }
  for (const fill of ['accent', 'accent-h']) {
    const r = ratio(th['on-accent'], th[fill], th.bg);
    t(`${name}: --on-accent on --${fill} ≥ 4.5`, r >= 4.5, r.toFixed(2));
  }
  // C21-T6: the pairs C21 introduced, by surface. Each is a role pair rendered somewhere:
  // locked model cards (no opacity any more), key-hint separators, saved-key box, Quant panels,
  // status words on panels, the selected toggle and scope labels.
  const pairs = [
    ['text-2', 'bg', 'locked model card text (.mc.locked, full opacity)'],
    ['text-3', 'bg', 'key-hint separator (.kh-sep ·)'],
    ['text-3', 'surface', 'separator on a panel'],
    ['text-2', 'surface', 'saved key box (.key-saved), .qz-sub on .qz-panel'],
    ['text', 'surface', '.qz-panel / .qz-hint text'],
    ['accent', 'bg', 'selected routing option, toggle-btn[aria-pressed]'],
    ['ok', 'surface', 'export state / verdict on a panel'],
    ['warn', 'surface', 'pending state / is-warn note on a panel'],
    ['bad', 'surface', 'failed check on a panel'],
  ];
  for (const [fg, bg, where] of pairs) {
    const r = ratio(th[fg], th[bg], th.bg);
    t(`${name}: --${fg} on --${bg} ≥ 4.5 (${where})`, r >= 4.5, r.toFixed(2));
  }
  const brd = ratio(th.control, th.bg, th.bg);
  t(`${name}: control border visible on cards (≥ 3)`, brd >= 3, brd.toFixed(2));
}
// C25-T3 (decisions D-G, D5): three candidate paper ramps, each in light and dark, pass every
// check above; every course identity hue is ≥ 3:1 as a non-text colour (WCAG 1.4.11) against
// both surfaces of every ramp in both themes; PAPER_RAMP names one of them; print flattens all.
// (d6a650e: one grey ramp, no course hues, no PAPER_RAMP.)
function ramps() {
  const out = [['linen (default)', paper, night]];
  for (const m of SRC.matchAll(/:root\[data-ramp="(\w+)"\]\{/g)) {
    const name = m[1];
    if (out.some((r) => r[0] === name)) continue;
    const light = resolve(Object.assign({}, paperRaw, block(':root[data-ramp="' + name + '"]')));
    const dark = resolve(Object.assign({}, nightRaw, block(':root[data-ramp="' + name + '"][data-theme="slate"]')));
    out.push([name, light, dark]);
  }
  return out;
}
const RAMPS = ramps();
t('C25-T3 three candidate paper ramps are defined (D5)', RAMPS.length === 3, RAMPS.map((r) => r[0]).join(', '));
const rampConst = /var PAPER_RAMP = '(\w+)';/.exec(SRC);
t('C25-T3 PAPER_RAMP selects a defined ramp', !!rampConst && (rampConst[1] === 'linen' || RAMPS.some((r) => r[0] === rampConst[1])), rampConst ? rampConst[1] : 'missing');
t('C25-T3 the theme script applies PAPER_RAMP', /setAttribute\('data-ramp', PAPER_RAMP\)/.test(SRC));
for (const [rname, light, dark] of RAMPS) {
  for (const [tname, th] of [['light', light], ['dark', dark]]) {
    const fails = [];
    for (const bg of ['bg', 'surface']) {
      for (const fg of ['text', 'text-2', 'text-3', 'accent', 'ok', 'bad', 'warn']) if (ratio(th[fg], th[bg], th.bg) < 4.5) fails.push(fg + '/' + bg);
      if (ratio(th.control, th[bg], th.bg) < 3) fails.push('control/' + bg);
      for (let i = 1; i <= 8; i++) {
        const v = th['course-' + i];
        if (!v) { fails.push('course-' + i + ' missing'); continue; }
        if (ratio(v, th[bg], th.bg) < 3) fails.push('course-' + i + '/' + bg + ' ' + ratio(v, th[bg], th.bg).toFixed(2));
      }
    }
    for (const fill of ['accent', 'accent-h']) if (ratio(th['on-accent'], th[fill], th.bg) < 4.5) fails.push('on-accent/' + fill);
    t('C25-T3 ' + rname + ' ' + tname + ': text AA, controls and all eight course hues ≥ 3:1 on both surfaces', fails.length === 0, fails.join(', '));
  }
}
// C25 audit D14: :root[data-ramp] too, so a light candidate ramp (0,2,0) does not beat print.
t('C25-T3 print flattens the candidate ramps too, light and dark', /:root,:root\[data-theme="slate"\],:root\[data-ramp\],:root\[data-ramp\]\[data-theme="slate"\]\{--bg:#fff/.test(SRC));
t('C25-T3 the paper is warm, not grey (light bg red exceeds blue by ≥ 6; d6a650e: 2)', RAMPS.every((r) => { const c = rgba(r[1].bg); return c[0] - c[2] >= 6; }));

// C20-T3: the filled button is now the accent itself (one accent), so the old check that the
// night fill differs from the night accent no longer applies; night must still differ from paper.
t('night is its own palette, not the paper values', night.bg !== paper.bg && night.accent !== paper.accent && night.text !== paper.text);

// C20-T3: no shadows and no gradients anywhere (presentation standard; DESIGN_SPEC §3.5).
const shadows = [...SRC.matchAll(/box-shadow\s*:\s*([^;"'}]+)/g)].map(m => m[1].trim()).filter(v => v !== 'none');
t('no box-shadow other than none', shadows.length === 0, shadows.slice(0, 3).join(' | '));
const shadowTokens = [...SRC.matchAll(/--shadow[\w-]*\s*:/g)];
t('no shadow tokens remain', shadowTokens.length === 0, String(shadowTokens.length));
const grads = SRC.match(/(?:linear|radial|conic|repeating-linear|repeating-radial)-gradient\(|createLinearGradient|createRadialGradient/g) || [];
t('no gradients (CSS or canvas)', grads.length === 0, grads.join(', '));
t('--serif and --mono are defined', /--serif:\s*Charter[^;]*"Charis SIL"/.test(SRC) && /--mono:/.test(SRC));

// Render code routes colours through tokens. Allowed raw hex: the model catalogue's provider
// colours, the concept map's canvas palette (canvas cannot read CSS variables), and the
// colour arithmetic in lmTint.
const render = SRC.slice(SRC.indexOf('</style>'));
const stray = render.split('\n').filter(l => /#[0-9a-fA-F]{6}\b/.test(l)
  && !/\{id:'|CAT_COL|_mapPalette|bg0:|pill:|String\(hex|isNaN\(r\)/.test(l));
t('no raw hex colours in render code outside the allowed exceptions', stray.length === 0, stray.slice(0, 3).map(l => l.trim().slice(0, 90)).join(' | '));
t('tints go through _tint, not hex+alpha concatenation', !/\+ ?'[0-9a-fA-F]{2}[;'"]/.test(render.replace(/ctx\.strokeStyle=n\.col\+'[0-9a-f]{2}'/g, '')));

// C21-T6: the AA gaps stay closed. Locked cards are not dimmed by opacity; separators are not
// painted in the control-border grey (3.5:1), which is for borders only.
t('locked model cards carry no opacity', !/\.mc\.locked[^{]*\{[^}]*opacity/.test(SRC));
t('no text set in --control (border colour) or --hairline', !/(?:^|[;{"\s])color:\s*var\(--(?:control|hairline)\)/.test(SRC));

console.log('theme-tokens.test.js: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
