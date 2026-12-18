// Game night party's motion (public/party-view.js draws the screens): the logo's points while the
// questions are prepared, the points counting into the totals, the standings' rows sliding to their
// new places and the winner's confetti. Each move runs once, eases out with no overshoot, and is
// left out when the reader asked for reduced motion.
import { EASE, digitSlots } from './chart-motion.js';
import { MARK, markLines } from './logo.js';
import { reduceMotion } from './year-motion.js';

// One trip of the logo's points: out to their heights and back to the logo, then a rest on the logo.
const TRIP = 1150, REST = 250;
// The heights a point may move to keep its ring inside the logo's 30-unit box, and the least it moves.
const TOP = MARK.r + 1.5, BOTTOM = 30 - MARK.r - 1.5, LEAST = 5;
const smooth = (t) => t * t * (3 - 2 * t);

function place(svg, ys) {
  svg.querySelectorAll('circle').forEach((ring, i) => ring.setAttribute('cy', ys[i].toFixed(2)));
  const lines = markLines(ys);
  svg.querySelectorAll('line').forEach((line, i) => {
    const [x1, y1, x2, y2] = lines[i];
    line.setAttribute('x1', x1); line.setAttribute('y1', y1); line.setAttribute('x2', x2); line.setAttribute('y2', y2);
  });
}

// A height for a point now at `y`, anywhere in the box but at least LEAST away, chosen apart from
// the other points' heights.
function away(y) {
  const below = Math.max(0, y - LEAST - TOP), above = Math.max(0, BOTTOM - y - LEAST);
  const r = Math.random() * (below + above);
  return r < below ? TOP + r : y + LEAST + (r - below);
}

// The preparation loader: while `wanted()` holds, the logo that `find()` answers moves each point
// along its own vertical axis to a random height and back to the logo, again and again; the lines
// follow the rings. `find` is asked every frame, so a logo drawn anew carries on where the last one
// was. Answers a function that starts the loop when it is not running.
export function markLoop(find, wanted) {
  let frame = 0, start = 0, targets = null;
  const step = (now) => {
    const svg = find();
    if (!svg || !wanted() || reduceMotion()) {
      if (svg) place(svg, MARK.ys);
      frame = 0;
      targets = null;
      return;
    }
    if (!targets || now - start >= TRIP + REST) {
      start = now;
      targets = MARK.ys.map(away);
    }
    const u = Math.min((now - start) / TRIP, 1), p = smooth(u < 0.5 ? u * 2 : (1 - u) * 2);
    place(svg, MARK.ys.map((y, i) => y + (targets[i] - y) * p));
    frame = requestAnimationFrame(step);
  };
  return () => { if (!frame) frame = requestAnimationFrame(step); };
}

// Rolls `el`'s number, already written as `to`, up from `from` over `ms` in the charts' digit slots:
// each digit passes through every value between, so a gain of 14 rolls the units 14 steps and the
// tens one, and a digit that does not change stays still.
// Every digit follows one running total, as an odometer's do: a digit turns only while the units turn
// from 9 into its next value, so the figure shown never passes the total being counted (rolled on
// their own, 0 to 10 would show 18 and 19 on the way). The keyframe offsets are fractions of that total;
// the effect's easing eases the total, which every strip shares.
export function countUp(el, from, to, ms, locale) {
  if (reduceMotion() || !(to > from)) return;
  const slots = digitSlots(el, locale, (fromRight, digit) => {
    const was = Math.floor(from / 10 ** fromRight);
    return [was % 10, was % 10 + Math.floor(to / 10 ** fromRight) - was];
  });
  if (!slots) return;
  const { strips, lh, restore } = slots;
  const at = (row) => ({ transform: `translateY(${-row * lh}px)` });
  const moves = strips.map(([s, rows], i) => {
    if (!rows) return null;
    const unit = 10 ** (strips.length - 1 - i), frames = [{ offset: 0, ...at(0) }];
    for (let k = 1; k <= rows; k++) {
      const turned = (Math.floor(from / unit) + k) * unit - from;
      frames.push({ offset: (turned - 1) / (to - from), ...at(k - 1) }, { offset: turned / (to - from), ...at(k) });
    }
    return s.animate([...frames, { offset: 1, ...at(rows) }], { duration: ms, easing: EASE, fill: 'both' }).finished;
  }).filter(Boolean);
  Promise.all(moves).then(restore, restore);
}

// Puts `list`'s rows in `order` (row elements), each sliding from where it stood over `ms`.
export function slideRows(list, order, ms) {
  const before = new Map(order.map((row) => [row, row.getBoundingClientRect().top]));
  list.append(...order);
  if (reduceMotion()) return;
  for (const row of order) {
    const dy = before.get(row) - row.getBoundingClientRect().top;
    if (dy) row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: ms, easing: EASE });
  }
}

export function fadeIn(el, ms = 220) {
  if (el && !reduceMotion()) el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: ms, easing: EASE });
}

// One burst of confetti from the middle of `host`, in Letterboxd's three colours; the pieces fall
// away and are removed. Nothing repeats.
export function confetti(host, pieces = 36) {
  if (reduceMotion()) return;
  const layer = document.createElement('div');
  layer.className = 'pt-confetti';
  layer.setAttribute('aria-hidden', 'true');
  host.append(layer);
  const ends = [];
  for (let i = 0; i < pieces; i++) {
    const bit = document.createElement('i');
    bit.style.background = MARK.colors[i % 3];
    if (i % 4 === 0) bit.style.borderRadius = '50%';
    layer.append(bit);
    const angle = (i / pieces) * 2 * Math.PI + Math.random() * 0.4, reach = 70 + Math.random() * 90;
    const x = Math.cos(angle) * reach * 1.4, y = Math.sin(angle) * reach * 0.8 + 40;
    const turn = (Math.random() - 0.5) * 720, ms = 1000 + Math.random() * 500;
    ends.push(bit.animate([
      { transform: 'translate(-50%,-50%) scale(.4)', opacity: 1 },
      { transform: `translate(calc(-50% + ${x.toFixed(0)}px), calc(-50% + ${y.toFixed(0)}px)) rotate(${turn.toFixed(0)}deg)`, opacity: 0 },
    ], { duration: ms, easing: EASE, fill: 'forwards' }).finished);
  }
  Promise.all(ends).catch(() => {}).finally(() => layer.remove());
}
