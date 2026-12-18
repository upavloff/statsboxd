// How the results arrive: each card's figures roll their digits into place, like a counter, and its
// bars and podium steps grow from the floor. app.js calls drawn() after every draw of the results,
// so the page's later draws (first pictures, TMDB) carry an arrival on instead of restarting it.
//   const a = createArrival({ reduced, locale });
//   a.drawn(root)   after every draw; a.stop() when the page leaves the results
// A card plays once: at once when it is in view, otherwise when 40% (or 120px) of it scrolls into
// view. Only transform, opacity and clip-path change, inside boxes as large as the final figures,
// so no card moves; at the end every figure is put back exactly as drawn.
// With reduced motion, the first screen only fades in over 0.2s.

import { EASE, FIGURE_WINDOW, GROW, growBar, raiseStep, rollDigits } from './chart-motion.js';

const FADE = 200;

// The figures that roll: the big and middle figures, the key figures under them and the podiums'
// values (the bars' numbers roll with their bars). A ranking card's lead figure (a year, a
// country) stays as drawn.
const FIG = '.big.num, .mid.num, .kv b.num, .pod .vl';

export function createArrival({ reduced = false, locale = 'en-GB', now = () => performance.now() } = {}) {
  const starts = new Map(); // card key → when it started
  const items = new Map(); // item key → when it started
  const timers = new Set();
  let first = true, io = null, fadeT0 = 0;
  const fadeKeys = new Set();

  const cardKey = (card) => {
    const k = card.querySelector('.k');
    return k ? k.textContent.trim() : '?';
  };
  const inView = (el) => {
    const r = el.getBoundingClientRect();
    const seen = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return seen > Math.min(120, r.height * 0.4);
  };

  // One item's moving parts, all placed from its start t0, which can move (a card waiting below
  // the screen gets its start when it comes into view).
  function track(t0) {
    const parts = [];
    const tr = {
      t0,
      anim(el, kf, offset, dur, { fill = 'backwards' } = {}) {
        const a = el.animate(kf, { duration: dur, easing: EASE, fill });
        parts.push((t) => { a.currentTime = now() - (t + offset); });
        a.currentTime = now() - (tr.t0 + offset);
      },
      cleanup(offset, fn) {
        let id = 0;
        const set = (t) => {
          clearTimeout(id);
          timers.delete(id);
          id = setTimeout(() => { timers.delete(id); fn(); }, Math.max(0, t + offset - now()));
          timers.add(id);
        };
        parts.push(set);
        set(tr.t0);
      },
      retime(t) { tr.t0 = t; parts.forEach((set) => set(t)); },
    };
    return tr;
  }

  // What moves in one card. Each item's key holds what it shows, so a redraw that changes it
  // (TMDB's figures arriving) plays it anew, and an unchanged one carries on.
  function plan(card, key) {
    const out = [];
    const add = (k, total, run) => out.push({ key: key + '|' + k, total, run });
    card.querySelectorAll(FIG).forEach((el, i) => {
      if (el.closest('.lead') || !el.textContent.trim()) return;
      add('fig' + i + ':' + el.textContent.trim(), FIGURE_WINDOW, (tr) => rollDigits(el, locale, tr));
    });
    // bars grow from the floor, each with its number riding on its top
    card.querySelectorAll('.bars').forEach((chart, c) => {
      [...chart.children].forEach((col, i) => {
        const bar = col.querySelector('i'), num = col.querySelector('.v');
        if (!bar) return;
        const h = bar.offsetHeight;
        add(`bar${c}.${i}:${h.toFixed(0)}:${num ? num.textContent : ''}`, Math.max(GROW, FIGURE_WINDOW), (tr) => growBar(bar, num, h, locale, tr));
      });
    });
    // podium steps rise from a clipped floor with their person on them
    card.querySelectorAll('.pod').forEach((pod, c) => {
      pod.querySelectorAll('.p').forEach((p, i) => {
        const ped = p.querySelector('.ped');
        if (!ped) return;
        const h = ped.offsetHeight;
        add(`pod${c}.${i}:${h.toFixed(0)}`, GROW, (tr) => raiseStep(pod, p, h, tr));
      });
    });
    return out;
  }

  // Plays a card's items from its start; an item new to a card that started earlier starts now.
  // Items already over are left as drawn.
  function play(card, key, start, fresh) {
    const tracks = [];
    for (const it of plan(card, key)) {
      let t0 = items.get(it.key);
      if (t0 == null) { t0 = fresh ? start : now(); items.set(it.key, t0); }
      if (now() - t0 >= it.total) continue;
      const tr = track(t0);
      tr.key = it.key;
      it.run(tr);
      tracks.push(tr);
    }
    return tracks;
  }

  function drawn(root) {
    if (io) io.disconnect();
    const cards = [...root.querySelectorAll('.grid > .card')];
    if (reduced) {
      // only the first screen fades in, once; a redraw during the fade carries it on
      if (first) { fadeT0 = now(); cards.filter(inView).forEach((c) => fadeKeys.add(cardKey(c))); }
      first = false;
      if (now() - fadeT0 >= FADE) return;
      for (const c of cards) {
        if (!fadeKeys.has(cardKey(c))) continue;
        for (const ch of c.children) {
          const a = ch.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, easing: 'ease-out', fill: 'backwards' });
          a.currentTime = now() - fadeT0;
        }
      }
      return;
    }
    first = false;
    const t = now(), later = [];
    for (const card of cards) {
      if (card.classList.contains('wait')) continue; // a blank card held for TMDB
      const key = cardKey(card);
      if (starts.has(key)) play(card, key, starts.get(key), false);
      else if (inView(card)) { starts.set(key, t); play(card, key, t, true); }
      else later.push([card, key]);
    }
    if (!later.length) return;
    // the others wait at their first frame, and start when they come into view
    const held = new Map();
    for (const [card, key] of later) {
      const tracks = play(card, key, t + 1e9, true);
      for (const k of items.keys()) if (k.startsWith(key + '|')) items.delete(k);
      held.set(card, { key, tracks });
    }
    io = new IntersectionObserver((entries) => {
      const t1 = now();
      for (const e of entries) {
        if (!e.isIntersecting || (e.intersectionRatio < 0.4 && e.intersectionRect.height < 120)) continue;
        io.unobserve(e.target);
        const h = held.get(e.target);
        if (!h || starts.has(h.key)) continue;
        starts.set(h.key, t1);
        h.tracks.forEach((tr) => { items.set(tr.key, t1); tr.retime(t1); });
      }
    }, { threshold: [0, 0.4] });
    held.forEach((_, card) => io.observe(card));
  }

  function stop() {
    if (io) io.disconnect();
    io = null;
    timers.forEach(clearTimeout);
    timers.clear();
  }

  return { drawn, stop };
}
