// Year posters and calendar share the click's document-timeline timestamp.
import { shutterWeeks } from './heat.js';

const YEAR_MS = 700, POSTER_MS = 420, FILM_MS = 400, DAY_MS = 380;
const ease = 'cubic-bezier(.32,.72,0,1)';
const preference = matchMedia('(prefers-reduced-motion: reduce)');
export const reduceMotion = () => preference.matches;
const clock = () => performance.now();
const running = new Set();
preference.addEventListener('change', () => { if (reduceMotion()) for (const stop of running) stop(); });

function untilStopped(cleanup) {
  const stop = () => {
    if (!running.delete(stop)) return;
    const finish = cleanup;
    cleanup = null;
    finish();
  };
  running.add(stop);
  return stop;
}

// Clear the outgoing art across a fixed frame. It has no accessible name or hit target.
function wipe(frame, old, direction, duration, start, delay = 0, easing = ease) {
  const ghost = old.cloneNode(true);
  ghost.classList.remove('fade');
  ghost.classList.add('wipe-out');
  ghost.setAttribute('aria-hidden', 'true');
  if (ghost.tagName === 'IMG') { ghost.alt = ''; ghost.loading = 'eager'; }
  frame.append(ghost);
  const gone = direction > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)';
  const animation = ghost.animate([{ clipPath: 'inset(0)' }, { clipPath: gone }], { duration, delay, easing, fill: 'both' });
  animation.startTime = start;
  const stop = untilStopped(() => { animation.cancel(); ghost.remove(); });
  animation.onfinish = stop;
  return stop;
}

export function moveYear(before, after, direction, start, ready) {
  if (reduceMotion()) return () => {};
  const hm = after.querySelector('.hm');
  hm.setAttribute('aria-busy', 'true');
  const weeks = shutterWeeks(before, hm, direction, YEAR_MS);
  const posters = after.querySelector('.posters.p8');
  const old = before.querySelector('.posters.p8');
  const wipes = [];
  if (posters) {
    const slots = [...posters.children];
    const columns = Math.min(slots.length, getComputedStyle(posters).gridTemplateColumns.split(' ').length);
    posters.setAttribute('aria-busy', 'true');
    for (const [i, slot] of slots.entries()) {
      const col = i % columns, order = direction > 0 ? col : columns - 1 - col;
      const delay = columns > 1 ? (YEAR_MS - POSTER_MS) * order / (columns - 1) : 0;
      const outgoing = old?.children[i]?.firstElementChild || Object.assign(document.createElement('span'), { className: 'po' });
      // Linear, so each wipe moves from its first frame to its last, as the calendar columns do:
      // the shared ease-out looked done ~150 ms before the calendar, though both ended at 700 ms.
      wipes.push(wipe(slot, outgoing, direction, POSTER_MS, start, delay, 'linear'));
    }
  }
  let frame;
  const stop = untilStopped(() => {
    cancelAnimationFrame(frame);
    weeks.settle();
    for (const end of wipes) end();
    posters?.removeAttribute('aria-busy');
    hm.removeAttribute('aria-busy');
    ready();
  });
  function tick() {
    // Read the same timeline as the wipes, rather than a potentially different rAF timestamp.
    const elapsed = (document.timeline.currentTime ?? clock()) - start;
    if (!after.isConnected || elapsed >= YEAR_MS) stop();
    else { weeks.draw(elapsed); frame = requestAnimationFrame(tick); }
  }
  frame = requestAnimationFrame(tick);
  return stop;
}

export function moveFilm(frame, old, direction) {
  return reduceMotion() ? () => {} : wipe(frame, old, direction, FILM_MS, clock());
}

export function openFromDay(dialog, cell) {
  if (reduceMotion()) return () => {};
  const r = dialog.getBoundingClientRect();
  const percentage = (p) => Math.max(0, Math.min(100, p * 100));
  const origin = `${percentage((cell.left + cell.width / 2 - r.left) / r.width)}% ${percentage((cell.top + cell.height / 2 - r.top) / r.height)}%`;
  const animation = dialog.animate([
    { transformOrigin: origin, transform: 'scale(.86)', opacity: 0 },
    { transformOrigin: origin, transform: 'scale(1)', opacity: 1 },
  ], { duration: DAY_MS, easing: ease });
  const stop = untilStopped(() => animation.cancel());
  animation.onfinish = stop;
  return stop;
}
