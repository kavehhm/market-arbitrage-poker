// Range pickers: three parallel prototypes for "describe the hands a player could have".
// Each picker writes range notation into the player's textarea, so the text box and the paintable
// grid stay the single source of truth and every picker's output can still be fine-tuned by hand.
//   ?picker=grid     A. Grid + quick fills: paint the 13x13 grid, start from a "top X%" fill
//   ?picker=profile  B. Player profile: pick what kind of player they are and how they played the hand
//   ?picker=board    C. Board strength: say how often they hold each strength of hand on this board
import { CLASS_LABELS, classCombos, formatRange } from '../engine/range.js';
import { RANKS, parseCards, comboStr } from '../engine/cards.js';
import { evaluate } from '../engine/evaluator.js';

export const PICKERS = {
  grid: 'Grid + quick fills',
  profile: 'Player profile',
};
export const DEFAULT_PICKER = 'grid';

export function pickerFromURL() {
  const q = new URLSearchParams(location.search).get('picker');
  return q && PICKERS[q] ? q : DEFAULT_PICKER;
}

// ---------- preflop ordering (Chen formula) ----------
const chenHigh = (r) => [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 10][r];
function classInfo(i) {
  const l = CLASS_LABELS[i];
  const hi = RANKS.indexOf(l[0]), lo = RANKS.indexOf(l[1]);
  const kind = l.length === 2 ? 'p' : l[2];
  return { hi, lo, kind, combos: kind === 'p' ? 6 : kind === 's' ? 4 : 12 };
}
function chen(i) {
  const { hi, lo, kind } = classInfo(i);
  if (kind === 'p') return Math.max(5, chenHigh(hi) * 2);
  let s = chenHigh(hi);
  if (kind === 's') s += 2;
  const gap = hi - lo - 1;
  s -= [0, 1, 2, 4][gap] ?? 5;
  if (gap <= 1 && hi < RANKS.indexOf('Q')) s += 1;
  return Math.ceil(s);
}
// Classes sorted strongest first; ties broken by high card then pairs/suited first.
export const PREFLOP_ORDER = CLASS_LABELS.map((_, i) => i).sort((a, b) => {
  const d = chen(b) - chen(a);
  if (d) return d;
  const A = classInfo(a), B = classInfo(b);
  return B.hi - A.hi || B.lo - A.lo || 'pso'.indexOf(A.kind) - 'pso'.indexOf(B.kind);
});

/** Weights for the top `frac` (0..1) of all 1326 starting hands; `skip` drops the strongest share first. */
export function topRange(frac, skip = 0) {
  const w = new Float64Array(169);
  const lo = skip * 1326, hi = Math.min(1, frac + skip) * 1326;
  let acc = 0;
  for (const i of PREFLOP_ORDER) {
    const c = classInfo(i).combos;
    const a = Math.max(acc, lo), b = Math.min(acc + c, hi);
    if (b > a) w[i] = Math.round(((b - a) / c) * 4) / 4 || 0.25;
    acc += c;
    if (acc >= hi) break;
  }
  return w;
}

// ---------- board strength ----------
/**
 * Every combo in `base` (169 class weights) that survives the board, with its strength percentile
 * on this board (0 = weakest, 1 = strongest) among those combos.
 */
export function boardStrength(boardText, base) {
  const board = parseCards(boardText);
  if (board.length !== 5) throw new Error('Enter all 5 board cards first');
  const dead = new Set(board);
  const list = [];
  for (let i = 0; i < 169; i++) {
    if (base[i] <= 0) continue;
    for (const [a, b] of classCombos(i)) {
      if (dead.has(a) || dead.has(b)) continue;
      list.push({ cls: i, key: comboStr(a, b), w: base[i], v: evaluate([a, b, ...board]) });
    }
  }
  list.sort((x, y) => x.v - y.v);
  const tot = list.reduce((s, h) => s + h.w, 0);
  let acc = 0;
  for (const h of list) { h.pct = (acc + h.w / 2) / tot; acc += h.w; }
  return list;
}

export const BUCKETS = [
  { id: 'nuts', name: 'Very strong', lo: 0.85, hi: 1.01, eg: 'sets, straights, two pair' },
  { id: 'good', name: 'Good', lo: 0.6, hi: 0.85, eg: 'top pair and better pairs' },
  { id: 'mid', name: 'Medium', lo: 0.3, hi: 0.6, eg: 'second and third pair' },
  { id: 'air', name: 'Weak / missed', lo: -0.01, hi: 0.3, eg: 'missed draws, ace high, nothing' },
];
const bucketOf = (pct) => BUCKETS.findIndex((b) => pct >= b.lo && pct < b.hi);

/** Range notation from per-combo weights: whole classes where all combos agree, single combos otherwise. */
export function combosToText(list) {
  const byClass = new Map();
  for (const h of list) {
    if (!byClass.has(h.cls)) byClass.set(h.cls, []);
    byClass.get(h.cls).push(h);
  }
  const classes = new Float64Array(169);
  const singles = [];
  for (const [cls, hs] of byClass) {
    const ws = hs.map((h) => Math.round(h.out * 100) / 100);
    if (ws.every((w) => w === ws[0])) { classes[cls] = ws[0]; continue; }
    hs.forEach((h, k) => { if (ws[k] > 0) singles.push(ws[k] >= 0.995 ? h.key : `${h.key}:${ws[k]}`); });
  }
  return [formatRange(classes), ...singles].filter(Boolean).join(', ');
}

/** Scale each board-strength bucket of `base` to the given keep fractions (0..1). */
export function shapeByBuckets(boardText, base, keep) {
  const list = boardStrength(boardText, base);
  for (const h of list) h.out = h.w * keep[bucketOf(h.pct)];
  return combosToText(list);
}

/** Share of the base range's weight in each bucket, before shaping. */
export function bucketShares(boardText, base) {
  const list = boardStrength(boardText, base);
  const s = BUCKETS.map(() => 0);
  let tot = 0;
  for (const h of list) { s[bucketOf(h.pct)] += h.w; tot += h.w; }
  return s.map((x) => x / tot);
}

// ---------- picker A: grid + quick fills ----------
const QUICK = [
  { label: 'Tight', frac: 0.12 },
  { label: 'Standard', frac: 0.25 },
  { label: 'Loose', frac: 0.4 },
  { label: 'Very loose', frac: 0.6 },
];

function gridPicker(el, { setText }) {
  el.innerHTML = `
    <div class="pick-row">Start from:
      ${QUICK.map((q) => `<button type="button" data-f="${q.frac}">${q.label} <span>${Math.round(q.frac * 100)}%</span></button>`).join('')}
    </div>
    <label class="pick-slider"><span>Top <output>25</output>% of starting hands</span>
      <input type="range" min="2" max="100" step="1" value="25"></label>
    <p class="pick-note">Then paint the grid below to add or remove hands.</p>`;
  const out = el.querySelector('output'), slider = el.querySelector('input');
  const apply = (f) => { out.textContent = Math.round(f * 100); slider.value = Math.round(f * 100); setText(formatRange(topRange(f))); };
  el.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => apply(Number(b.dataset.f))));
  slider.addEventListener('input', () => apply(slider.value / 100));
}

// ---------- picker B: player profile ----------
const TYPES = [
  { id: 'rock', name: 'Rock', desc: 'Only plays premium hands', frac: 0.1 },
  { id: 'reg', name: 'Solid regular', desc: 'Tight, plays good hands well', frac: 0.2 },
  { id: 'loose', name: 'Loose aggressive', desc: 'Plays lots of hands, bets a lot', frac: 0.35 },
  { id: 'station', name: 'Calling station', desc: 'Calls with almost anything', frac: 0.55 },
];
const LINES = [
  { id: 'aggr', name: 'Bet or raised every street', keep: [1, 0.9, 0.25, 0.5] },
  { id: 'mixed', name: 'Bet some, checked some', keep: [0.8, 1, 0.7, 0.35] },
  { id: 'called', name: 'Mostly called', keep: [0.35, 1, 1, 0.3] },
  { id: 'passive', name: 'Checked almost everything', keep: [0.15, 0.6, 1, 1] },
];

function profilePicker(el, { setText, getBoard }) {
  const st = { type: 'reg', line: 'mixed' };
  el.innerHTML = `
    <div class="pick-q">What kind of player?</div>
    <div class="pick-cards" data-k="type">${TYPES.map((t) => `<button type="button" data-v="${t.id}"><b>${t.name}</b><span>${t.desc}</span></button>`).join('')}</div>
    <div class="pick-q">How did they play this hand before the river?</div>
    <div class="pick-cards two" data-k="line">${LINES.map((l) => `<button type="button" data-v="${l.id}"><b>${l.name}</b></button>`).join('')}</div>
    <p class="pick-note" data-note></p>`;
  const note = el.querySelector('[data-note]');
  const apply = () => {
    el.querySelectorAll('.pick-cards').forEach((g) => g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === st[g.dataset.k])));
    const t = TYPES.find((x) => x.id === st.type), l = LINES.find((x) => x.id === st.line);
    const base = topRange(t.frac);
    try {
      setText(shapeByBuckets(getBoard(), base, l.keep));
      note.textContent = `${t.name}, ${l.name.toLowerCase()}. Shaped by how strong each hand is on this board; fine-tune below if you know more.`;
    } catch (e) {
      setText(formatRange(base));
      note.textContent = `${e.message}; for now this is just the ${t.name.toLowerCase()} starting range.`;
    }
  };
  el.querySelectorAll('.pick-cards').forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    st[g.dataset.k] = b.dataset.v;
    apply();
  }));
  return { refresh: apply, init: () => el.querySelectorAll('.pick-cards').forEach((g) => g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === st[g.dataset.k]))) };
}

/** Mount picker `kind` into `el`. Returns { refresh } when the picker depends on the board. */
export function mountPicker(kind, el, ctx) {
  if (kind === 'profile') return profilePicker(el, ctx);
  gridPicker(el, ctx);
  return {};
}
