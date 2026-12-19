// Draws every profile card as an animated SVG, in light and dark, into profile/cards/, and writes README.md.
// Everything is made of squares, like the contribution graph. GitHub shows these as images, so each card
// animates itself with CSS keyframes: it builds once when the page opens, then stays as it is.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const require = createRequire(import.meta.url);
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));

// ---------------------------------------------------------------- data

const dataFile = join(here, 'data', 'github.json');
const real = existsSync(dataFile);
const gh = real ? JSON.parse(await readFile(dataFile, 'utf8')) : sampleData();

function sampleData() {
  const rand = seeded('sample');
  const days = [];
  const start = new Date(Date.UTC(2025, 11, 21));
  for (let i = 0; i < 364; i++) {
    const d = new Date(start.getTime() + i * 864e5);
    const r = rand();
    days.push({ date: d.toISOString().slice(0, 10), contributionCount: r < 0.45 ? 0 : Math.floor(r * 9) });
  }
  return {
    commits: 640, pullRequests: 24, issues: 9, stars: 12, repos: 10, followers: 4,
    totalContributions: days.reduce((n, d) => n + d.contributionCount, 0),
    days,
    languages: {
      JavaScript: { size: 600, color: '#f1e05a' }, HTML: { size: 180, color: '#e34c26' },
      CSS: { size: 120, color: '#663399' }, Python: { size: 60, color: '#3572A5' }, 'C++': { size: 40, color: '#f34b7d' },
    },
  };
}

// ---------------------------------------------------------------- look

const THEMES = {
  light: {
    bg: '#F5F9FC', border: '#D6E4EF', text: '#0B1B2B', sub: '#5B7084', faint: '#9AB0C3',
    sq: ['#E3EDF5', '#BCE2F7', '#78C6EF', '#2C9DDC', '#0D5E99'],
    accent: '#1A8CD3', glow: '#FFFFFF',
  },
  dark: {
    bg: '#0B121A', border: '#1C2B3A', text: '#E6F0F8', sub: '#8EA4B8', faint: '#4A6176',
    sq: ['#131E29', '#0D3957', '#0F6597', '#22A1E2', '#6AD7FF'],
    accent: '#38B6F4', glow: '#DFF6FF',
  },
};

const FULL = 1280;
const HALF = 630;

const fontDir = dirname(require.resolve('@fontsource/jetbrains-mono/package.json'));
const FONT = {
  400: await readFile(join(fontDir, 'files', 'jetbrains-mono-latin-400-normal.woff2')),
  700: await readFile(join(fontDir, 'files', 'jetbrains-mono-latin-700-normal.woff2')),
};

// ---------------------------------------------------------------- helpers

function seeded(seed) {
  let h = createHash('sha256').update(String(seed)).digest().readUInt32LE(0) || 1;
  return () => {
    h ^= h << 13; h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5; h >>>= 0;
    return h / 2 ** 32;
  };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => Math.round(n * 100) / 100;
const d = (s) => `animation-delay:${r2(s)}s`;

function text(x, y, str, { size = 20, weight = 400, fill, anchor = 'start', cls = '', delay, extra = '' } = {}) {
  const style = delay != null ? ` style="${d(delay)}"` : '';
  return `<text x="${r2(x)}" y="${r2(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${cls ? ` class="${cls}"` : ''}${style}${extra}>${esc(str)}</text>`;
}

function sq(x, y, size, fill, { cls = 'p', delay, rx, extra = '' } = {}) {
  const style = delay != null ? ` style="${d(delay)}"` : '';
  return `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(size)}" height="${r2(size)}" rx="${r2(rx ?? size * 0.22)}" fill="${fill}"${cls ? ` class="${cls}"` : ''}${style}${extra}/>`;
}

function wrap(str, max) {
  const lines = [];
  let line = '';
  for (const word of str.split(' ')) {
    if ((line + ' ' + word).trim().length > max) { lines.push(line); line = word; } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines;
}

function mix(a, b, t) {
  const pa = a.match(/\w\w/g).map((h) => parseInt(h, 16));
  const pb = b.match(/\w\w/g).map((h) => parseInt(h, 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function iconPath(name) {
  const icon = icons[name];
  return icon ? icon.path : null;
}

// A small line icon for logos simple-icons doesn't carry (LinkedIn).
const LINE_ICONS = {
  linkedin: 'M4 9h3.5v11H4zM5.75 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM10 9h3.3v1.6c.5-.9 1.7-1.9 3.6-1.9 3.6 0 4.1 2.3 4.1 5.3V20h-3.5v-5.3c0-1.3 0-2.9-1.8-2.9s-2.2 1.4-2.2 2.8V20H10z',
};

function logo(name, x, y, size, fill) {
  const path = iconPath(name) || LINE_ICONS[name];
  if (!path) return sq(x, y, size, fill, { cls: '' });
  return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(size / 24)})"><path d="${path}" fill="${fill}"/></g>`;
}

async function svg({ w, h, theme, title, body, sample = false }) {
  const t = THEMES[theme];
  const sampleTag = sample
    ? text(w - 24, h - 18, 'Sample data', { size: 13, fill: t.faint, anchor: 'end' })
    : '';
  const inner = body + sampleTag;
  // Only the letters this card uses go into its font.
  const chars = new Set(
    [...inner.matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
      .map((m) => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'))
      .join('') + ' ',
  );
  const glyphs = [...chars].join('');
  const fonts = await Promise.all(
    [400, 700].map(async (wgt) => {
      const sub = await subsetFont(FONT[wgt], glyphs, { targetFormat: 'woff2' });
      return `@font-face{font-family:JBM;font-weight:${wgt};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`;
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>
${fonts.join('\n')}
text{font-family:JBM,ui-monospace,Menlo,Consolas,monospace;white-space:pre}
.p,.f,.fl,.dr,.ty,.sw,.lt{transform-box:fill-box}
.p{transform-origin:center;animation:pop .5s cubic-bezier(.2,.9,.3,1.25) both}
.f{animation:fade .5s ease-out both}
.fl{transform-origin:center;animation:flip .5s ease-out both}
.dr{animation:drop .45s cubic-bezier(.2,.9,.3,1.2) both}
.lt{animation:light .35s ease-out both}
.ty{transform-origin:right center;animation:type .6s steps(14,end) both}
.sw{animation:sweep 1.4s ease-in-out both}
@keyframes pop{0%{opacity:0;transform:scale(.2)}100%{opacity:1;transform:scale(1)}}
@keyframes fade{0%{opacity:0}100%{opacity:1}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}100%{opacity:1;transform:scaleX(1)}}
@keyframes drop{0%{opacity:0;transform:translateY(-36px)}100%{opacity:1;transform:translateY(0)}}
@keyframes light{0%{opacity:0}100%{opacity:1}}
@keyframes type{0%{transform:scaleX(1)}100%{transform:scaleX(0)}}
@keyframes sweep{0%{opacity:0;transform:translateX(0)}25%{opacity:.55}100%{opacity:0;transform:translateX(900px)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.ty,.sw{display:none}}
</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
${inner}
</svg>`;
}

// ---------------------------------------------------------------- 1. header

const GLYPHS = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
};

// The photo becomes a 40x40 grid of squares. Its yellow outline separates the person from the busy
// background, so a flood fill from the top edge through everything that isn't yellow finds the background.
async function faceGrid() {
  const N = 40;
  const { data, info } = await sharp(join(here, config.avatar)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const px = (x, y) => (y * W + x) * 3;
  const yellow = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = px(x, y);
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (r > 150 && g > 120 && b < 110 && r - b > 90) yellow[y * W + x] = 1;
  }
  // Thicken the outline so the fill can't slip through an anti-aliased gap.
  const wall = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!yellow[y * W + x]) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H) wall[yy * W + xx] = 1;
    }
  }
  const bgMask = new Uint8Array(W * H);
  const stack = [];
  for (let x = 0; x < W; x++) if (!wall[x]) { bgMask[x] = 1; stack.push(x); }
  while (stack.length) {
    const k = stack.pop();
    const x = k % W, y = (k - x) / W;
    for (const [xx, yy] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const kk = yy * W + xx;
      if (bgMask[kk] || wall[kk]) continue;
      bgMask[kk] = 1;
      stack.push(kk);
    }
  }
  // Square crop around the head, with a little room for the shoulders.
  const crop = { x: 0.05 * W, y: 0.02 * H, s: 0.84 * W };
  const cell = crop.s / N;
  const cells = [];
  for (let gy = 0; gy < N; gy++) for (let gx = 0; gx < N; gx++) {
    let lum = 0, person = 0, total = 0;
    for (let y = Math.floor(crop.y + gy * cell); y < crop.y + (gy + 1) * cell; y++) {
      for (let x = Math.floor(crop.x + gx * cell); x < crop.x + (gx + 1) * cell; x++) {
        if (x >= W || y >= H) continue;
        total++;
        const k = y * W + x;
        if (bgMask[k] || wall[k]) continue;
        const i = px(x, y);
        lum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        person++;
      }
    }
    cells.push(person / total > 0.5 ? lum / person : null);
  }
  // Spread the shades evenly: rank every face square by brightness and cut the ranks into 6 bands.
  const lit = cells.map((v, i) => [v, i]).filter(([v]) => v != null).sort((a, b) => a[0] - b[0]);
  const band = new Array(cells.length).fill(-1);
  lit.forEach(([, i], rank) => { band[i] = Math.min(5, Math.floor((rank / lit.length) * 6)); });
  return { N, band };
}

async function header(theme, face) {
  const t = THEMES[theme];
  const shades = [0, 1, 2, 3, 4, 5].map((i) => mix(t.sq[1], t.sq[4], i / 5));
  const parts = [];
  const rand = seeded(config.username + theme);

  // Face, left. Light mode: dark hair is the deepest blue. Dark mode flips it, so bright skin is brightest.
  const fx = 40, fy = 24, fc = 9.3, fs = 7.6;
  for (let gy = 0; gy < face.N; gy++) for (let gx = 0; gx < face.N; gx++) {
    const b = face.band[gy * face.N + gx];
    const fill = b < 0 ? t.sq[0] : shades[theme === 'light' ? 5 - b : b];
    const delay = (gx + gy) * 0.028 + rand() * 0.12;
    parts.push(sq(fx + gx * fc, fy + gy * fc, fs, fill, { delay, rx: 1.6 }));
  }

  // Name, right: a contribution graph whose squares light up into letters.
  const name = config.headerName.toUpperCase();
  const cols = 38, rows = 9, cell = 19.5, size = 16;
  const gx0 = 492, gy0 = 46;
  const letterCols = name.length * 6 - 1;
  const ox = Math.floor((cols - letterCols) / 2), oy = 1;
  const on = new Set();
  [...name].forEach((ch, li) => {
    const g = GLYPHS[ch];
    if (!g) throw new Error(`No pixel glyph for "${ch}": add it to GLYPHS or shorten headerName.`);
    g.forEach((row, ry) => [...row].forEach((c, rx) => { if (c === '#') on.add(`${ox + li * 6 + rx},${oy + ry}`); }));
  });
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const r = rand();
    const lvl = r < 0.55 ? 0 : r < 0.82 ? 1 : 2;
    const X = gx0 + x * cell, Y = gy0 + y * cell;
    parts.push(sq(X, Y, size, lvl ? mix(t.sq[0], t.sq[lvl], 0.4) : t.sq[0], { delay: x * 0.02 + rand() * 0.25, rx: 3 }));
    if (on.has(`${x},${y}`)) parts.push(sq(X, Y, size, t.sq[4], { cls: 'lt', delay: 1.1 + (x - ox) * 0.045, rx: 3 }));
  }
  // A soft light passes over the name once it's lit.
  parts.push(`<defs><linearGradient id="sweep" x1="0" x2="1"><stop offset="0" stop-color="${t.glow}" stop-opacity="0"/><stop offset=".5" stop-color="${t.glow}" stop-opacity=".9"/><stop offset="1" stop-color="${t.glow}" stop-opacity="0"/></linearGradient></defs>`);
  parts.push(`<rect class="sw" x="${gx0 - 140}" y="${gy0}" width="110" height="${rows * cell}" fill="url(#sweep)" style="${d(1.1 + letterCols * 0.045)}"/>`);

  const ty = gy0 + rows * cell + 52;
  parts.push(text(gx0, ty, config.role, { size: 27, weight: 700, fill: t.text, cls: 'f', delay: 1.6 }));
  parts.push(text(gx0, ty + 38, config.tagline, { size: 20, fill: t.sub, cls: 'f', delay: 1.8 }));
  parts.push(sq(gx0, ty + 62, 12, t.accent, { cls: 'p', delay: 2, rx: 3 }));
  parts.push(text(gx0 + 22, ty + 73, `${config.location}  ·  @${config.username}`, { size: 18, fill: t.sub, cls: 'f', delay: 2 }));
  return svg({ w: FULL, h: 420, theme, title: `${config.fullName}: ${config.role}, ${config.location}`, body: parts.join('\n') });
}

// ---------------------------------------------------------------- 2. about: a terminal session

function about(theme) {
  const t = THEMES[theme];
  const a = config.about;
  const parts = [];
  // Window bar: three squares instead of three dots.
  [t.sq[2], t.sq[3], t.sq[4]].forEach((c, i) => parts.push(sq(28 + i * 22, 24, 13, c, { delay: i * 0.08, rx: 3 })));
  parts.push(text(FULL / 2, 36, `~/${config.username} — zsh`, { size: 15, fill: t.faint, anchor: 'middle', cls: 'f' }));
  parts.push(`<rect x="2" y="56" width="${FULL - 4}" height="1.5" fill="${t.border}"/>`);

  const lines = [];
  lines.push({ prompt: true, str: 'whoami' });
  lines.push({ str: a.whoami, color: t.text, weight: 700 });
  lines.push({ prompt: true, str: 'cat about.txt' });
  a.lines.forEach((l) => lines.push({ str: l, color: t.sub }));
  lines.push({ prompt: true, str: 'git log --oneline' });
  a.log.forEach((c, i) => lines.push({ commit: c, head: i === 0 }));
  lines.push({ prompt: true, str: 'echo $COFFEE' });
  lines.push({ str: `(empty) — ${a.funFact}`, color: t.sub });

  const x0 = 36, lh = 31;
  let y = 94, delay = 0.3;
  for (const line of lines) {
    const step = line.prompt ? 0.42 : 0.26;
    if (line.prompt) {
      parts.push(text(x0, y, '❯', { size: 19, weight: 700, fill: t.accent, cls: 'f', delay }));
      parts.push(text(x0 + 26, y, line.str, { size: 19, weight: 700, fill: t.text }));
      // A cover the colour of the card slides off the command, so it looks typed.
      parts.push(`<rect class="ty" x="${x0 + 24}" y="${y - 21}" width="${line.str.length * 11.6 + 8}" height="28" fill="${t.bg}" style="${d(delay)}"/>`);
    } else if (line.commit) {
      const hash = createHash('sha1').update(line.commit.message).digest('hex').slice(0, 7);
      parts.push(sq(x0 + 2, y - 15, 15, line.head ? t.sq[4] : t.sq[2], { delay, rx: 3 }));
      parts.push(text(x0 + 30, y, hash, { size: 18, fill: t.accent, cls: 'f', delay }));
      let x = x0 + 30 + 8 * 11;
      if (line.head) {
        parts.push(text(x, y, '(HEAD -> main)', { size: 18, weight: 700, fill: t.sq[3], cls: 'f', delay }));
        x += 15 * 11;
      }
      parts.push(text(x, y, line.commit.message, { size: 18, fill: t.text, cls: 'f', delay }));
      parts.push(text(FULL - 36, y, line.commit.date, { size: 16, fill: t.faint, anchor: 'end', cls: 'f', delay }));
    } else {
      parts.push(text(x0 + 26, y, line.str, { size: 18, weight: line.weight || 400, fill: line.color, cls: 'f', delay }));
    }
    y += line.prompt ? lh + 2 : lh;
    delay += step;
  }
  // The cursor blinks at the end.
  parts.push(text(x0, y + 4, '❯', { size: 19, weight: 700, fill: t.accent, cls: 'f', delay }));
  parts.push(sq(x0 + 26, y - 14, 18, t.accent, { cls: 'f', delay, rx: 2 }));
  return svg({ w: FULL, h: y + 34, theme, title: `About ${config.fullName}`, body: parts.join('\n') });
}

// ---------------------------------------------------------------- 3. stack

function stack(theme) {
  const t = THEMES[theme];
  const parts = [text(36, 52, 'stack', { size: 22, weight: 700, fill: t.text, cls: 'f' })];
  parts.push(text(130, 52, `${config.stack.length} tools I reach for`, { size: 17, fill: t.sub, cls: 'f', delay: 0.1 }));
  const per = Math.ceil(config.stack.length / 2), gap = 14, w = (FULL - 72 - gap * (per - 1)) / per, h = 128;
  config.stack.forEach((s, i) => {
    const x = 36 + (i % per) * (w + gap), y = 80 + Math.floor(i / per) * (h + gap);
    const delay = 0.2 + i * 0.09;
    const icon = icons[s.icon];
    const tint = icon ? `#${icon.hex}` : t.accent;
    // Logo colours that vanish on the card (black on dark, white on light) fall back to the text colour.
    const lum = parseInt(tint.slice(1, 3), 16) * 0.299 + parseInt(tint.slice(3, 5), 16) * 0.587 + parseInt(tint.slice(5, 7), 16) * 0.114;
    const fill = (theme === 'dark' && lum < 60) || (theme === 'light' && lum > 225) ? t.text : tint;
    parts.push(`<g class="fl" style="${d(delay)}">`);
    parts.push(`<rect x="${r2(x)}" y="${y}" width="${r2(w)}" height="${h}" rx="12" fill="${t.sq[0]}" stroke="${t.border}" stroke-width="1.5"/>`);
    parts.push(logo(s.icon, x + w / 2 - 20, y + 24, 40, fill));
    parts.push(text(x + w / 2, y + 104, s.name, { size: 16, fill: t.text, anchor: 'middle' }));
    parts.push('</g>');
  });
  const rows = Math.ceil(config.stack.length / per);
  return svg({ w: FULL, h: 80 + rows * (h + gap) + 22, theme, title: `Stack: ${config.stack.map((s) => s.name).join(', ')}`, body: parts.join('\n') });
}

// ---------------------------------------------------------------- 4. stats: towers of blocks

function stats(theme) {
  const t = THEMES[theme];
  const items = [
    ['commits', gh.commits], ['PRs', gh.pullRequests], ['issues', gh.issues], ['stars', gh.stars], ['repos', gh.repos],
  ];
  const max = Math.max(...items.map(([, v]) => v), 1);
  const parts = [text(32, 50, 'last 12 months', { size: 21, weight: 700, fill: t.text, cls: 'f' })];
  const base = 326, bs = 20, gapY = 4, colW = (HALF - 64) / items.length;
  items.forEach(([label, v], i) => {
    // Log scale, so 9 issues still shows next to 600 commits.
    const n = v === 0 ? 0 : Math.max(1, Math.round((Math.log10(1 + v) / Math.log10(1 + max)) * 8));
    const cx = 32 + i * colW + colW / 2;
    for (let k = 0; k < n; k++) {
      const fill = t.sq[Math.min(4, 1 + Math.floor((k / 8) * 4))];
      parts.push(`<rect class="dr" x="${r2(cx - bs)}" y="${base - (k + 1) * (bs + gapY)}" width="${bs * 2}" height="${bs}" rx="4" fill="${fill}" style="${d(0.25 + i * 0.12 + k * 0.07)}"/>`);
    }
    const top = base - n * (bs + gapY) - 14;
    parts.push(text(cx, top, v.toLocaleString('en-US'), { size: 21, weight: 700, fill: t.text, anchor: 'middle', cls: 'f', delay: 0.4 + i * 0.12 + n * 0.07 }));
    parts.push(text(cx, base + 30, label, { size: 16, fill: t.sub, anchor: 'middle', cls: 'f', delay: 0.2 }));
  });
  return svg({ w: HALF, h: 380, theme, sample: !real, title: `Last 12 months: ${items.map(([l, v]) => `${v} ${l}`).join(', ')}`, body: parts.join('\n') });
}

// ---------------------------------------------------------------- 5. languages: 100 squares, 1% each

function languages(theme) {
  const t = THEMES[theme];
  const entries = Object.entries(gh.languages).sort((a, b) => b[1].size - a[1].size);
  const total = entries.reduce((n, [, l]) => n + l.size, 0) || 1;
  const top = entries.slice(0, 5).map(([name, l]) => ({ name, color: l.color, pct: (l.size / total) * 100 }));
  const rest = 100 - top.reduce((n, l) => n + l.pct, 0);
  if (rest > 0.5) top.push({ name: 'Other', color: t.faint, pct: rest });
  // Largest remainder, so the squares add up to exactly 100.
  const floors = top.map((l) => Math.floor(l.pct));
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  top.map((l, i) => [l.pct - floors[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left-- > 0) floors[i]++; });
  const cells = top.flatMap((l, i) => Array(floors[i]).fill(l.color));

  const parts = [text(32, 50, 'languages', { size: 21, weight: 700, fill: t.text, cls: 'f' })];
  const c = 25, s = 21, x0 = 32, y0 = 78;
  cells.forEach((fill, i) => parts.push(sq(x0 + (i % 10) * c, y0 + Math.floor(i / 10) * c, s, fill, { delay: 0.2 + i * 0.022, rx: 4 })));
  top.forEach((l, i) => {
    const y = y0 + 22 + i * 40;
    parts.push(sq(316, y - 15, 17, l.color, { delay: 0.4 + i * 0.12, rx: 4 }));
    parts.push(text(344, y, l.name, { size: 18, fill: t.text, cls: 'f', delay: 0.4 + i * 0.12 }));
    parts.push(text(HALF - 32, y, `${floors[i]}%`, { size: 18, weight: 700, fill: t.sub, anchor: 'end', cls: 'f', delay: 0.4 + i * 0.12 }));
  });
  return svg({ w: HALF, h: 380, theme, sample: !real, title: `Languages: ${top.map((l, i) => `${l.name} ${floors[i]}%`).join(', ')}`, body: parts.join('\n') });
}

// ---------------------------------------------------------------- 6. streak

function streaks(days) {
  let longest = { len: 0, start: null, end: null }, run = { len: 0, start: null };
  days.forEach((day) => {
    if (day.contributionCount > 0) {
      run = run.len ? { len: run.len + 1, start: run.start } : { len: 1, start: day.date };
      if (run.len > longest.len) longest = { len: run.len, start: run.start, end: day.date };
    } else run = { len: 0, start: null };
  });
  // Today may not have a contribution yet; the streak still counts until today ends.
  let i = days.length - 1;
  if (i >= 0 && days[i].contributionCount === 0) i--;
  let cur = 0;
  while (i >= 0 && days[i].contributionCount > 0) { cur++; i--; }
  const current = { len: cur, start: cur ? days[i + 1].date : null, end: cur ? days[i + cur].date : null };
  return { longest, current };
}

const fmt = (iso) => (iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');

function streak(theme) {
  const t = THEMES[theme];
  const days = gh.days;
  const { longest, current } = streaks(days);
  const counts = days.map((x) => x.contributionCount).filter((n) => n > 0).sort((a, b) => a - b);
  const q = (p) => counts[Math.floor(p * (counts.length - 1))] || 1;
  const level = (n) => (n === 0 ? 0 : n <= q(0.25) ? 1 : n <= q(0.5) ? 2 : n <= q(0.75) ? 3 : 4);

  const parts = [text(36, 52, 'contributions', { size: 22, weight: 700, fill: t.text, cls: 'f' })];
  // Less → more legend, top right.
  const lx = FULL - 36 - 5 * 20 - 44;
  parts.push(text(lx - 10, 51, 'less', { size: 14, fill: t.sub, anchor: 'end', cls: 'f' }));
  t.sq.forEach((c, i) => parts.push(sq(lx + i * 20, 38, 15, c, { delay: 0.1 + i * 0.05, rx: 3 })));
  parts.push(text(lx + 5 * 20 + 6, 51, 'more', { size: 14, fill: t.sub, cls: 'f' }));

  // The year graph fills the card's width.
  const startDow = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const weeks = Math.ceil((days.length + startDow) / 7);
  const c = (FULL - 72) / weeks, s = c * 0.78, x0 = 36, y0 = 104;
  const inLongest = (date) => longest.len && date >= longest.start && date <= longest.end;
  const step = Math.min(0.09, 2 / Math.max(1, longest.len));
  let lit = 0, lastMonth = -1, lastLabelCol = -9;
  days.forEach((day, i) => {
    const k = i + startDow, col = Math.floor(k / 7), row = k % 7;
    const x = x0 + col * c, y = y0 + row * c;
    const date = new Date(day.date + 'T00:00:00Z');
    if (row === 0 && date.getUTCMonth() !== lastMonth) {
      lastMonth = date.getUTCMonth();
      if (col - lastLabelCol >= 3 && col < weeks - 2) {
        parts.push(text(x, y0 - 14, date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), { size: 13, fill: t.sub, cls: 'f' }));
        lastLabelCol = col;
      }
    }
    parts.push(sq(x, y, s, t.sq[level(day.contributionCount)], { delay: col * 0.014 + row * 0.008, rx: s * 0.2 }));
    if (inLongest(day.date)) {
      parts.push(`<rect class="lt" x="${r2(x - 1.5)}" y="${r2(y - 1.5)}" width="${r2(s + 3)}" height="${r2(s + 3)}" rx="${r2(s * 0.25)}" fill="none" stroke="${t.accent}" stroke-width="2" style="${d(1.2 + lit * step)}"/>`);
      lit++;
    }
  });

  // Three stats in a row under the graph.
  const sy = y0 + 7 * c + 44;
  const colW = (FULL - 72) / 3;
  const range = (a, b) => `${fmt(a)} – ${fmt(b)}`;
  const daysLabel = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
  [
    [gh.totalContributions.toLocaleString('en-US'), 'contributions in the last year', range(days[0].date, days.at(-1).date)],
    [daysLabel(current.len), 'current streak', current.len ? range(current.start, current.end) : 'starts with the next commit'],
    [daysLabel(longest.len), 'longest streak', longest.len ? range(longest.start, longest.end) : '—'],
  ].forEach(([big, label, sub], i) => {
    const x = 36 + i * colW, delay = 0.8 + i * 0.15;
    if (i) parts.push(`<rect class="f" x="${r2(x - 18)}" y="${sy - 30}" width="1.5" height="92" fill="${t.border}" style="${d(delay)}"/>`);
    parts.push(text(x, sy + 4, big, { size: 34, weight: 700, fill: t.text, cls: 'f', delay }));
    parts.push(text(x, sy + 34, label, { size: 16, fill: t.accent, cls: 'f', delay }));
    parts.push(text(x, sy + 58, sub, { size: 14, fill: t.sub, cls: 'f', delay }));
  });
  return svg({
    w: FULL, h: sy + 90, theme, sample: !real,
    title: `${gh.totalContributions} contributions in the last year; current streak ${current.len} days; longest streak ${longest.len} days`,
    body: parts.join('\n'),
  });
}

// ---------------------------------------------------------------- 7. projects

function heading(theme, cmd, note, title) {
  const t = THEMES[theme];
  const parts = [
    text(36, 66, '❯', { size: 24, weight: 700, fill: t.accent, cls: 'f' }),
    text(66, 66, cmd, { size: 24, weight: 700, fill: t.text }),
    `<rect class="ty" x="64" y="38" width="${cmd.length * 14.5 + 10}" height="36" fill="${t.bg}" style="${d(0.2)}"/>`,
    text(FULL - 36, 66, note, { size: 17, fill: t.sub, anchor: 'end', cls: 'f', delay: 0.9 }),
  ];
  for (let i = 0; i < 12; i++) parts.push(sq(36 + i * 16, 86, 11, t.sq[1 + (i % 4)], { delay: 0.5 + i * 0.05, rx: 2 }));
  return svg({ w: FULL, h: 120, theme, title, body: parts.join('\n') });
}

const LANG_COLORS = { JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', HTML: '#e34c26', 'C++': '#f34b7d' };

function project(theme, p, idx) {
  const t = THEMES[theme];
  const rand = seeded(p.name + theme);
  const parts = [];
  // A little block of contribution squares in the corner, unique per project.
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) {
    const r = rand();
    parts.push(sq(HALF - 36 - 6 * 15 + x * 15, 28 + y * 15, 11, t.sq[r < 0.35 ? 0 : 1 + Math.floor(r * 3.99)], { delay: 0.1 + (x + y) * 0.05, rx: 2 }));
  }
  parts.push(text(32, 62, p.name, { size: 30, weight: 700, fill: t.text, cls: 'f', delay: 0.15 }));
  const host = p.url.replace(/^https?:\/\//, '');
  parts.push(`<g class="f" style="${d(0.35)}"><rect x="32" y="80" width="${host.length * 9.6 + 64}" height="28" rx="7" fill="${t.sq[0]}" stroke="${t.border}"/></g>`);
  parts.push(sq(43, 89, 10, '#2BD576', { cls: 'p', delay: 0.4, rx: 5 }));
  parts.push(text(61, 99, `live · ${host}`, { size: 15, fill: t.sub, cls: 'f', delay: 0.4 }));
  wrap(p.description, 52).slice(0, 3).forEach((line, i) => parts.push(text(32, 145 + i * 25, line, { size: 17, fill: t.text, cls: 'f', delay: 0.5 + i * 0.08 })));
  const ly = 228;
  parts.push(sq(32, ly - 12, 13, LANG_COLORS[p.language] || t.accent, { delay: 0.7, rx: 6.5 }));
  parts.push(text(52, ly, p.language, { size: 15, fill: t.sub, cls: 'f', delay: 0.7 }));
  let tx = 52 + p.language.length * 9.3 + 22;
  p.tags.forEach((tag, i) => {
    const w = tag.length * 9.1 + 20;
    parts.push(`<g class="f" style="${d(0.8 + i * 0.08)}"><rect x="${r2(tx)}" y="${ly - 19}" width="${r2(w)}" height="26" rx="6" fill="none" stroke="${t.sq[2]}"/>${text(tx + w / 2, ly - 1, tag, { size: 14, fill: t.accent, anchor: 'middle' })}</g>`);
    tx += w + 8;
  });
  return svg({ w: HALF, h: 256, theme, title: `${p.name}: ${p.description} Live at ${host}.`, body: parts.join('\n') });
}

function windowsShelf(theme) {
  const t = THEMES[theme];
  const parts = [
    text(36, 58, '❯', { size: 22, weight: 700, fill: t.accent, cls: 'f' }),
    text(64, 58, 'ls ~/windows-tools', { size: 22, weight: 700, fill: t.text }),
    `<rect class="ty" x="62" y="34" width="${18 * 13.4 + 10}" height="32" fill="${t.bg}" style="${d(0.2)}"/>`,
    text(FULL - 36, 58, 'small desktop apps that do one thing well', { size: 16, fill: t.sub, anchor: 'end', cls: 'f', delay: 0.8 }),
  ];
  const per = 3, gap = 16, w = (FULL - 72 - gap * (per - 1)) / per, h = 104;
  config.windowsTools.forEach((tool, i) => {
    const x = 36 + (i % per) * (w + gap), y = 86 + Math.floor(i / per) * (h + gap);
    const delay = 0.5 + i * 0.12;
    parts.push(`<g class="fl" style="${d(delay)}">`);
    parts.push(`<rect x="${r2(x)}" y="${y}" width="${r2(w)}" height="${h}" rx="12" fill="${t.sq[0]}" stroke="${t.border}" stroke-width="1.5"/>`);
    // A 2x2 window logo made of squares.
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([a, b], k) => parts.push(`<rect x="${r2(x + 22 + a * 15)}" y="${y + 36 + b * 15}" width="12" height="12" rx="2" fill="${t.sq[1 + k]}"/>`));
    parts.push(text(x + 70, y + 38, tool.name, { size: 19, weight: 700, fill: t.text }));
    wrap(tool.description, Math.floor((w - 90) / 8.8)).slice(0, 2).forEach((line, k) => parts.push(text(x + 70, y + 64 + k * 21, line, { size: 14.5, fill: t.sub })));
    parts.push('</g>');
  });
  const rows = Math.ceil(config.windowsTools.length / per);
  return svg({ w: FULL, h: 86 + rows * (h + gap) + 20, theme, title: `Windows tools: ${config.windowsTools.map((x) => x.name).join(', ')}`, body: parts.join('\n') });
}

// ---------------------------------------------------------------- 8. buttons (open source, links)

function button(theme, { name, sub, icon }, idx) {
  const t = THEMES[theme];
  const parts = [];
  const delay = 0.15 + idx * 0.12;
  parts.push(`<g class="fl" style="${d(delay)}">`);
  parts.push(`<rect x="12" y="12" width="276" height="96" rx="14" fill="${t.sq[0]}" stroke="${t.sq[2]}" stroke-width="1.5"/>`);
  if (icon) {
    const tint = icons[icon] ? `#${icons[icon].hex}` : t.accent;
    parts.push(logo(icon, 32, 42, 36, icon === 'siGithub' ? t.text : tint));
  } else {
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([a, b], k) => parts.push(`<rect x="${32 + a * 18}" y="${42 + b * 18}" width="15" height="15" rx="3" fill="${t.sq[1 + k]}"/>`));
  }
  parts.push(text(86, sub ? 56 : 67, name, { size: 20, weight: 700, fill: t.text }));
  if (sub) parts.push(text(86, 82, sub, { size: Math.min(14, r2(188 / (sub.length * 0.6))), fill: t.sub }));
  parts.push('</g>');
  return svg({ w: 300, h: 120, theme, title: sub ? `${name}: ${sub}` : name, body: parts.join('\n') });
}

// ---------------------------------------------------------------- 9. footer

function footer(theme) {
  const t = THEMES[theme];
  const parts = [
    text(36, 58, '❯', { size: 22, weight: 700, fill: t.accent, cls: 'f' }),
    text(64, 58, 'vercel --prod', { size: 22, weight: 700, fill: t.text }),
    `<rect class="ty" x="62" y="34" width="${13 * 13.4 + 10}" height="32" fill="${t.bg}" style="${d(0.2)}"/>`,
  ];
  const n = 48, c = 24.5;
  for (let i = 0; i < n; i++) parts.push(sq(36 + i * c, 86, 19, t.sq[1 + Math.floor((i / n) * 4)], { delay: 0.9 + i * 0.045, rx: 4 }));
  const done = 0.9 + n * 0.045 + 0.2;
  parts.push(sq(36, 142, 16, '#2BD576', { delay: done, rx: 8 }));
  parts.push(text(62, 156, 'Ready', { size: 20, weight: 700, fill: t.text, cls: 'f', delay: done }));
  parts.push(text(140, 156, '— thanks for stopping by.', { size: 20, fill: t.sub, cls: 'f', delay: done + 0.15 }));
  return svg({ w: FULL, h: 196, theme, title: 'Ready: thanks for stopping by.', body: parts.join('\n') });
}

// ---------------------------------------------------------------- write

const out = join(here, 'cards');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const face = await faceGrid();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const cards = [];
async function card(name, make, alt) {
  for (const theme of ['light', 'dark']) await writeFile(join(out, `${name}-${theme}.svg`), await make(theme));
  cards.push(name);
  return { name, alt };
}

const pic = ({ name, alt }, width, href) => {
  const img = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
  return href ? `<a href="${esc(href)}">${img}</a>` : img;
};

const H = await card('header', (th) => header(th, face), `${config.fullName}: ${config.role}, ${config.location}`);
const A = await card('about', about, `About ${config.fullName}: ${config.about.lines.join(' ')}`);
const S = await card('stack', stack, `Stack: ${config.stack.map((s) => s.name).join(', ')}`);
const ST = await card('stats', stats, 'GitHub activity in the last 12 months');
const L = await card('languages', languages, 'Languages across public repos');
const K = await card('streak', streak, 'Contribution graph and streaks');
const PH = await card('projects', (th) => heading(th, 'ls ~/projects', 'live on the web: click a card', 'Projects'), 'Projects');
const P = [];
for (const [i, p] of config.projects.entries()) P.push(await card(`project-${slug(p.name)}`, (th) => project(th, p, i), `${p.name}: ${p.description}`));
const W = await card('windows-tools', windowsShelf, `Windows tools: ${config.windowsTools.map((x) => `${x.name} (${x.description})`).join(', ')}`);
const OH = await card('open-source', (th) => heading(th, 'ls ~/open-source', 'public repos', 'Open source'), 'Open source');
const O = [];
for (const [i, r] of config.openSource.entries()) O.push([await card(`repo-${slug(r.name)}`, (th) => button(th, { name: r.name, sub: r.description }, i), `${r.name}: ${r.description}`), r.url]);
const LK = [];
for (const [i, l] of config.links.entries()) LK.push([await card(`link-${slug(l.name)}`, (th) => button(th, { name: l.name, icon: l.icon }, i), l.name), l.url]);
const F = await card('footer', footer, 'Ready: thanks for stopping by.');

const pairs = (list) => list.reduce((rows, x, i) => (i % 2 ? rows[rows.length - 1].push(x) : rows.push([x]), rows), []);
const readme = `<!-- Generated by profile/render.mjs from profile/config.json. Edit those, not this file. -->
<div align="center">

${pic(H, '100%')}

${pic(A, '100%')}

${pic(S, '100%')}

${pic(ST, '49%')} ${pic(L, '49%')}

${pic(K, '100%')}

${pic(PH, '100%')}

${pairs(P.map((p, i) => pic(p, '49%', config.projects[i].url))).map((row) => row.join(' ')).join('\n\n')}

${pic(W, '100%')}

${pic(OH, '100%')}

${O.map(([c, url]) => pic(c, '23%', url)).join(' ')}

${LK.map(([c, url]) => pic(c, '23%', url)).join(' ')}

${pic(F, '100%')}

<img src="https://komarev.com/ghpvc/?username=${config.username}&label=Profile%20views&color=1a8cd3&style=flat-square" alt="Profile views">

</div>
`;
await writeFile(join(root, 'README.md'), readme);
console.log(`Rendered ${cards.length} cards x 2 themes${real ? '' : ' (sample data)'}.`);
