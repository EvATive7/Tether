#!/usr/bin/env node
/**
 * Tether brand mark: geometry, SVG export and the App icon PNGs.
 *
 *   node scripts/brand/logo.mjs
 *
 * Writes the vector mark to assets/brand/tether-knot.svg, its in-app geometry to
 * src/shell/mark-geometry.ts, and renders every App icon under
 * assets/images/ with headless Chrome (set CHROME to its path if it is not installed in the
 * default Windows location).
 *
 * The mark is a knot: one tether looping out into five petals around a hub, each petal tucked
 * under the next.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'assets/brand');
const TAU = Math.PI * 2;
const n2 = (v) => Math.round(v * 100) / 100;
const polyline = (pts) => 'M' + pts.map(([x, y]) => `${n2(x)} ${n2(y)}`).join('L');

export const colors = {
  teal: '#2F7A68',
  cream: '#FAF9F6',
  white: '#FFFFFF',
};

// ---------------------------------------------------------------- knot

/** N-fold hypotrochoid z(t) = a·e^{it} + b·e^{-i(N-1)t}, rotated so a petal points up, scaled to radius R. */
export function hypotrochoid(N, a, b, R, samples) {
  const pts = [];
  for (let i = 0; i < samples; i++) {
    const t = (i / samples) * TAU;
    const x = a * Math.cos(t) + b * Math.cos((N - 1) * t);
    const y = a * Math.sin(t) - b * Math.sin((N - 1) * t);
    pts.push([y, -x]);
  }
  const max = Math.max(...pts.map(([x, y]) => Math.hypot(x, y)));
  return pts.map(([x, y]) => [(x * R) / max, (y * R) / max]);
}

function intersect(p, q, r, s) {
  const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]);
  if (Math.abs(d) < 1e-12) return null;
  const u = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d;
  const v = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
  return u >= 0 && u < 1 && v >= 0 && v < 1 ? [u, v] : null;
}

/** Arc-length helpers over a closed polyline. */
export function arc(pts, step = 2) {
  const n = pts.length;
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[n];
  const at = (s) => {
    s = ((s % total) + total) % total;
    let lo = 0;
    let hi = n;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (cum[m] <= s) lo = m;
      else hi = m;
    }
    const a = pts[lo];
    const b = pts[(lo + 1) % n];
    const u = (s - cum[lo]) / (cum[lo + 1] - cum[lo] || 1);
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  };
  const tangent = (s) => {
    const a = at(s - 1);
    const b = at(s + 1);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const piece = (from, to) => {
    const m = Math.max(4, Math.ceil((to - from) / step));
    return polyline(Array.from({ length: m + 1 }, (_, i) => at(from + ((to - from) * i) / m)));
  };
  return { cum, total, at, tangent, piece };
}

/**
 * Self-crossings of a closed polyline, labelled so that walking along the line the crossings
 * alternate over / under (any closed plane curve admits this, which is what makes it look woven).
 */
export function crossings(pts, cum, { flip = false, keep = () => true } = {}) {
  const n = pts.length;
  const events = [];
  let id = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const hit = intersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n]);
      if (!hit) continue;
      const at = pts[i].map((v, k) => v + (pts[(i + 1) % n][k] - v) * hit[0]);
      if (!keep(at)) continue;
      events.push({ id, s: cum[i] + hit[0] * (cum[i + 1] - cum[i]) });
      events.push({ id, s: cum[j] + hit[1] * (cum[j + 1] - cum[j]) });
      id++;
    }
  }
  events.sort((a, b) => a.s - b.s);
  events.forEach((e, k) => (e.over = k % 2 === 0 !== flip));
  const pairs = new Map();
  for (const e of events) pairs.set(e.id, [...(pairs.get(e.id) ?? []), e]);
  return [...pairs.values()]
    .filter((p) => p.length === 2 && p[0].over !== p[1].over)
    .map((p) => ({ over: p.find((e) => e.over).s, under: p.find((e) => !e.over).s }));
}

// b/a ≈ 1.1 keeps the strands that meet under the hub merged only within the halo (r < 108),
// while the woven crossings sit well outside it (r ≈ 189).
export const knotSpec = { N: 5, a: 190, b: 210, R: 340, stroke: 46, gap: 15, hub: 92, halo: 16, flip: false };

/**
 * Knot geometry in a -512..512 box: `petals` (the strands outside the hub), `cut` (where the
 * under-strands are masked away, stroked at `cutWidth`) and `top` (the over-strands redrawn on
 * top), all stroked at `stroke`, plus the hub radius and the halo `edge` that masks the strands.
 */
export function knotGeometry(spec = knotSpec, { samples = 2400, step = 2 } = {}) {
  const { N, a, b, R, stroke: w, gap, hub, halo, flip } = spec;
  const pts = hypotrochoid(N, a, b, R - w / 2, samples);
  const line = arc(pts, step);
  const edge = hub + halo;

  // Only the petals are drawn: the stretches of line that leave the hub. Each one runs on into the
  // hub until its butt end is fully covered; the loops that never leave the hub are skipped,
  // since their stroke would poke slivers out past the halo.
  const n = pts.length;
  const radius = pts.map((p) => Math.hypot(...p));
  const inside = radius.map((r) => r < edge - w / 2 - 2);
  const start = inside.indexOf(true);
  let runs = [];
  for (let k = 1; k <= n; k++) {
    const i = (start + k) % n;
    const s = line.cum[i] + (i <= start ? line.total : 0); // monotonic across the wrap
    if (!inside[i] && inside[(i - 1 + n) % n]) runs.push({ from: s, to: s, peak: 0 });
    const run = runs[runs.length - 1];
    if (run && !inside[i]) {
      run.to = s;
      run.peak = Math.max(run.peak, radius[i]);
    }
  }
  runs = runs.filter((r) => r.peak > edge + w);
  const inRun = (r, s) => [s, s + line.total].find((x) => x >= r.from && x <= r.to);

  // Crossings under the hub stay unwoven; the visible ones alternate over / under.
  const visible = (p) => Math.hypot(...p) >= edge + w;
  const cut = [];
  const top = [];
  for (const c of crossings(pts, line.cum, { flip, keep: visible })) {
    const t1 = line.tangent(c.over);
    const t2 = line.tangent(c.under);
    const sin = Math.max(0.25, Math.abs(t1[0] * t2[1] - t1[1] * t2[0]));
    const cos = Math.abs(t1[0] * t2[0] + t1[1] * t2[1]);
    // Long enough along the over-strand to clear the whole width of the under-strand.
    const h = (w / 2 + gap) / sin + ((w / 2) * cos) / sin + 2;
    cut.push(line.piece(c.over - h, c.over + h));
    top.push(line.piece(c.over - h - 4, c.over + h + 4));
    // Between this crossing and the hub the under-strand would be a short stub: start the petal
    // at the crossing instead, so each petal tucks under its neighbour.
    for (const r of runs) {
      const su = inRun(r, c.under);
      if (su === undefined) continue;
      if (su - r.from < 4 * w) r.from = su;
      if (r.to - su < 4 * w) r.to = su;
    }
  }

  return {
    petals: runs.map((r) => line.piece(r.from, r.to)).join(''),
    cut: cut.join(''),
    top: top.join(''),
    stroke: w,
    cutWidth: w + 2 * gap,
    hub,
    edge,
  };
}

/** Inner SVG of the knot mark in a -512..512 box, drawn with currentColor. `id` keeps mask ids unique. */
export function knot(id = 'knot', spec = knotSpec) {
  const g = knotGeometry(spec);
  const box = 'x="-512" y="-512" width="1024" height="1024"';
  return [
    '<defs>',
    `<mask id="${id}-weave" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="#fff"/>`,
    `<path d="${g.cut}" fill="none" stroke="#000" stroke-width="${g.cutWidth}"/></mask>`,
    `<mask id="${id}-hub" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="#fff"/><circle r="${g.edge}" fill="#000"/></mask>`,
    '</defs>',
    `<g mask="url(#${id}-hub)" fill="none" stroke="currentColor" stroke-width="${g.stroke}" stroke-linejoin="round">`,
    `<path d="${g.petals}" mask="url(#${id}-weave)"/>`,
    `<path d="${g.top}"/>`,
    '</g>',
    `<circle r="${g.hub}" fill="currentColor"/>`,
  ].join('');
}

/** The in-app mark (src/shell/Mark.tsx) draws this coarser copy of the geometry. */
function writeAppGeometry() {
  const g = knotGeometry(knotSpec, { samples: 900, step: 6 });
  const short = (d) => d.replace(/(\.\d)\d+/g, '$1');
  const body = Object.entries(g)
    .map(([k, v]) => `  ${k}: ${typeof v === 'string' ? `'${short(v)}'` : v},`)
    .join('\n');
  writeFileSync(
    join(ROOT, 'src/shell/mark-geometry.ts'),
    `// Generated by scripts/brand/logo.mjs — do not edit.\nexport const markGeometry = {\n${body}\n} as const;\n`,
  );
}

// ---------------------------------------------------------------- output

const frame = 'x="-512" y="-512" width="1024" height="1024"';

const svgDoc = (inner, color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-512 -512 1024 1024" width="1024" height="1024" color="${color}">` +
  `${inner}</svg>\n`;

/** App icons: output path, edge in px, mark colour (null: no mark), background, mark scale. */
const icons = [
  ['assets/images/icon.png', 1024, colors.teal, colors.cream, 1],
  ['assets/images/android-icon-background.png', 1024, null, colors.cream, 1],
  // The adaptive icon keeps the mark inside 66/108 of the 108dp canvas; the launcher crops the rest.
  ['assets/images/android-icon-foreground.png', 1024, colors.teal, null, 0.62],
  ['assets/images/android-icon-monochrome.png', 1024, colors.white, null, 0.62],
  ['assets/images/splash-icon.png', 512, colors.teal, null, 1],
  ['assets/images/favicon.png', 48, colors.teal, colors.cream, 1],
];

const page = (inner, size, fg, bg, scale) =>
  '<!doctype html><meta charset="utf-8">' +
  '<style>html,body{margin:0;padding:0;overflow:hidden}svg{display:block}</style>' +
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-512 -512 1024 1024" width="${size}" height="${size}" style="color:${fg}">` +
  (bg ? `<rect ${frame} fill="${bg}"/>` : '') +
  `<g transform="scale(${scale})">${inner}</g></svg>`;

/** Screenshot the page at exactly `size` px; the transparent default background keeps the edges clean. */
function render(html, png, size) {
  const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const file = join(tmpdir(), `tether-logo-${process.pid}.html`);
  writeFileSync(file, html);
  execFileSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      '--force-device-scale-factor=1',
      `--window-size=${size},${size}`,
      `--screenshot=${png}`,
      pathToFileURL(file).href,
    ],
    { stdio: 'ignore' },
  );
}

function main() {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'tether-knot.svg'), svgDoc(knot(), colors.teal));
  writeAppGeometry();
  for (const [rel, size, fg, bg, scale] of icons) {
    const png = join(ROOT, rel);
    mkdirSync(dirname(png), { recursive: true });
    // One page per icon, so the mark's mask ids only have to be unique within it.
    const inner = fg ? knot(rel.replace(/\W+/g, '-')) : '';
    render(page(inner, size, fg ?? colors.teal, bg, scale), png, size);
    console.log(`${rel} ${size}x${size}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
