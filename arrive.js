// How the results arrive: each card's figures roll their digits into place, like a counter, and its
// bars and podium steps grow from the floor. app.js calls drawn() after every draw of the results,
// so the page's later draws (first pictures, TMDB) carry an arrival on instead of restarting it.
//   const a = createArrival({ reduced, locale });
//   a.drawn(root)   after every draw; a.stop() when the page leaves the results
// A card plays once: at once when it is in view, otherwise when 40% (or 120px) of it scrolls into
// view. Only transform, opacity and clip-path change, inside boxes as large as the final figures,
// so no card moves; at the end every figure is put back exactly as drawn.
// With reduced motion, the first screen only fades in over 0.2s.

// Timings in ms: a figure's digits roll over COUNT, each digit DIGIT_GAP after the one on its left;
// bars and podium steps grow over GROW.
const COUNT = 900, DIGIT_GAP = 50, GROW = 900, FADE = 200;

// The design framework's ease-out, with no overshoot.
const EASE = 'cubic-bezier(.32,.72,0,1)';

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
  // A number as the page writes it: 1,417 or 3.22 in English, 1 417 or 3,22 in French.
  const NUM = /^fr/.test(locale) ? /(\d{1,3}(?:[   ]\d{3})+|\d+)(?:,(\d+))?/ : /(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/;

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
      anim(el, kf, offset, dur, { origin, fill = 'backwards' } = {}) {
        if (origin) kf = kf.map((k) => ({ ...k, transformOrigin: origin }));
        const a = el.animate(kf, { duration: dur, easing: EASE, fill });
        parts.push((t) => { a.currentTime = now() - (t + offset); });
        a.currentTime = now() - (tr.t0 + offset);
      },
      at(offset, fn) {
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

  // The first number in an element's text, with the text around it.
  function split(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const m = t.data.match(NUM);
      if (m) return { node: t, pre: t.data.slice(0, m.index), num: m[0], post: t.data.slice(m.index + m[0].length) };
    }
    return null;
  }

  // Each digit sits in a slot as wide as itself, and a strip of digits rolls up into it: the units
  // roll two turns, the tens one, the others straight to their digit. The slot's window is one
  // digit's ink and a little air, so the digits above and below stay out of sight.
  function roll(el, tr) {
    const f = split(el);
    if (!f || !/[1-9]/.test(f.num)) return;
    const orig = [...el.childNodes].map((x) => x.cloneNode(true));
    const restore = () => { if (el.isConnected) el.replaceChildren(...orig); };
    const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize);
    const lh = parseFloat(cs.lineHeight) || fs * 1.2;
    const nd = f.num.replace(/\D/g, '').length;
    const frag = document.createDocumentFragment();
    if (f.pre) frag.append(f.pre);
    const strips = [];
    for (const c of f.num) {
      if (!/\d/.test(c)) { frag.append(c); continue; }
      const fromRight = nd - 1 - strips.length;
      const rows = (fromRight === 0 ? 20 : fromRight === 1 ? 10 : 0) + +c;
      const slot = document.createElement('span');
      slot.style.cssText = 'display:inline-block;position:relative;overflow:clip';
      slot.innerHTML = `<span style="opacity:0">${c}</span><span aria-hidden="true" style="position:absolute;left:0;top:0;width:100%;text-align:center"></span>`;
      slot.lastChild.innerHTML = Array.from({ length: rows + 1 }, (_, k) => `<span style="display:block;height:${lh}px;line-height:${lh}px">${k % 10}</span>`).join('');
      frag.append(slot);
      strips.push([slot.lastChild, rows]);
    }
    if (f.post) frag.append(f.post);
    f.node.replaceWith(frag);
    const slot0 = strips[0][0].parentNode, mark = document.createElement('span');
    mark.style.cssText = 'display:inline-block;width:0;height:0';
    slot0.firstChild.append(mark);
    const slotH = slot0.offsetHeight, base = mark.offsetTop;
    mark.remove();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${cs.fontWeight} ${fs}px ${cs.fontFamily}`;
    const m = ctx.measureText('0123456789'), pad = fs * 0.06;
    const top = Math.max(0, base - m.actualBoundingBoxAscent - pad), bottom = Math.max(0, slotH - base - m.actualBoundingBoxDescent - pad);
    strips.forEach(([s, rows], i) => {
      s.parentNode.style.clipPath = `inset(${top.toFixed(1)}px 0 ${bottom.toFixed(1)}px 0)`;
      tr.anim(s, [{ transform: 'translateY(0)' }, { transform: `translateY(${-rows * lh}px)` }], i * DIGIT_GAP, COUNT, { fill: 'both' });
    });
    tr.at((nd - 1) * DIGIT_GAP + COUNT, restore);
  }

  // What moves in one card. Each item's key holds what it shows, so a redraw that changes it
  // (TMDB's figures arriving) plays it anew, and an unchanged one carries on.
  function plan(card, key) {
    const out = [];
    const add = (k, total, run) => out.push({ key: key + '|' + k, total, run });
    const figTotal = COUNT + 6 * DIGIT_GAP;
    card.querySelectorAll(FIG).forEach((el, i) => {
      if (el.closest('.lead') || !el.textContent.trim()) return;
      add('fig' + i + ':' + el.textContent.trim(), figTotal, (tr) => roll(el, tr));
    });
    // bars grow from the floor, each with its number riding on its top
    card.querySelectorAll('.bars').forEach((chart, c) => {
      [...chart.children].forEach((col, i) => {
        const bar = col.querySelector('i'), num = col.querySelector('.v');
        if (!bar) return;
        const h = bar.offsetHeight;
        add(`bar${c}.${i}:${h.toFixed(0)}:${num ? num.textContent : ''}`, Math.max(GROW, figTotal), (tr) => {
          tr.anim(bar, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], 0, GROW, { origin: 'center bottom' });
          if (num && num.textContent.trim()) {
            tr.anim(num, [{ transform: `translateY(${h}px)` }, { transform: 'translateY(0)' }], 0, GROW);
            roll(num, tr);
          }
        });
      });
    });
    // podium steps rise from a clipped floor with their person on them
    card.querySelectorAll('.pod').forEach((pod, c) => {
      pod.querySelectorAll('.p').forEach((p, i) => {
        const ped = p.querySelector('.ped');
        if (!ped) return;
        const h = ped.offsetHeight;
        add(`pod${c}.${i}:${h.toFixed(0)}`, GROW, (tr) => {
          pod.style.clipPath = 'inset(-400px -400px 0 -400px)';
          tr.anim(p, [{ transform: `translateY(${h}px)` }, { transform: 'translateY(0)' }], 0, GROW);
          tr.at(GROW, () => { pod.style.clipPath = ''; if (!pod.getAttribute('style')) pod.removeAttribute('style'); });
        });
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
