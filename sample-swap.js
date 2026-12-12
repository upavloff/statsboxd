// How the home page's sample changes every 5 seconds: the SAMPLE tag and the Another sample button
// stay still; the kicker word and the title roll up through one window, and the new drawing then
// arrives as the results page does (arrive.js): podium steps rise, figures roll, bars grow.
//   const s = createSampleSwap({ reduced, locale });
//   s.hold(peek, htmls)   the sample keeps the tallest sample's height at its width (again on resize)
//   s.swap(peek, html)    shows the sample `html` (the markup app.js's peek() draws)
// Only transform, opacity and clip-path move, inside a sample that keeps one height, so the page
// never moves. With reduced motion, the new sample shows at once.

// Timings in ms: the old drawing fades out over OUT while the kicker word and title roll over
// TITLE; the new drawing shows from AT over SHOW, its figures roll over COUNT (each digit DIGIT_GAP
// after the one on its left), its bars and steps grow over GROW and its other parts fade in over FADE.
const OUT = 150, TITLE = 450, AT = 150, SHOW = 150, COUNT = 900, GROW = 900, DIGIT_GAP = 50, FADE = 300;
const TOTAL = AT + COUNT + 6 * DIGIT_GAP;

// The design framework's ease-out, with no overshoot.
const EASE = 'cubic-bezier(.32,.72,0,1)';

export function createSampleSwap({ reduced = false, locale = 'en-GB' } = {}) {
  // A number as the page writes it: 1,417 or 3.22 in English, 1 417 or 3,22 in French.
  const NUM = /^fr/.test(locale) ? /(\d{1,3}(?:[   ]\d{3})+|\d+)(?:,(\d+))?/ : /(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/;
  const running = new Map(); // sample → its transition's end

  // The parts of a sample's markup that change: the kicker word, the title and the drawing.
  function parts(html) {
    const d = document.createElement('div');
    d.innerHTML = html;
    const k = d.querySelector('.k'), tag = k && k.querySelector('.tag');
    return {
      kw: k ? k.textContent.slice(tag ? tag.textContent.length : 0).trim() : '',
      pt: (d.querySelector('.pt') || {}).textContent || '',
      pb: (d.querySelector('.pb') || {}).innerHTML || '',
    };
  }
  // The kicker word in its own span, so it can move without the SAMPLE tag.
  function kwOf(peek) {
    let kw = peek.querySelector('.k .kw');
    if (kw) return kw;
    const k = peek.querySelector('.k');
    if (!k) return null;
    kw = document.createElement('span');
    kw.className = 'kw';
    [...k.childNodes].filter((n) => n.nodeType === 3).forEach((n) => { kw.textContent += n.data; n.remove(); });
    kw.textContent = kw.textContent.trim();
    k.append(kw);
    return kw;
  }

  // Where `el` sits in the sample, in the sample's own px, unrounded (offset* round to whole px).
  function box(peek, el) {
    const pr = peek.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { left: r.left - pr.left - peek.clientLeft, top: r.top - pr.top - peek.clientTop, width: r.width, height: r.height };
  }
  // A copy of `el` left where it was, over the sample, while the new content arrives under it.
  function ghost(peek, layer, el) {
    const g = el.cloneNode(true);
    g.removeAttribute('id');
    g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    const cs = getComputedStyle(el), b = box(peek, el);
    g.style.cssText = `position:absolute;margin:0;left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px;min-height:0;font:${cs.font};letter-spacing:${cs.letterSpacing};color:${cs.color};white-space:${cs.whiteSpace}`;
    layer.append(g);
    return g;
  }

  // Each digit sits in a slot as wide as itself, and a strip of digits rolls up into it: the units
  // roll two turns, the tens one, the others straight to their digit. The slot's window is one
  // digit's ink and a little air, so the digits above and below stay out of sight.
  function roll(el, anims) {
    let f = null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t && !f; t = walker.nextNode()) {
      const m = t.data.match(NUM);
      if (m) f = { node: t, pre: t.data.slice(0, m.index), num: m[0], post: t.data.slice(m.index + m[0].length) };
    }
    if (!f || !/[1-9]/.test(f.num)) return () => {};
    const orig = [...el.childNodes].map((n) => n.cloneNode(true));
    const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize);
    const lh = parseFloat(cs.lineHeight) || fs * 1.2;
    const nd = f.num.replace(/\D/g, '').length;
    const frag = document.createDocumentFragment();
    if (f.pre) frag.append(f.pre);
    const strips = [];
    for (const c of f.num) {
      if (!/\d/.test(c)) { frag.append(c); continue; }
      const fromRight = nd - 1 - strips.length, rows = (fromRight === 0 ? 20 : fromRight === 1 ? 10 : 0) + +c;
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
      anims.push(s.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${-rows * lh}px)` }], { duration: COUNT, delay: AT + i * DIGIT_GAP, easing: EASE, fill: 'both' }));
    });
    return () => { if (el.isConnected) el.replaceChildren(...orig); };
  }

  // The new drawing arrives as the results page's cards do.
  function arrive(pb, anims, undo) {
    const moved = new Set();
    // podiums: each step rises from a clipped floor with its person on it, its figure rolling
    pb.querySelectorAll('.pod').forEach((pod) => {
      pod.style.clipPath = 'inset(-400px -400px 0 -400px)';
      undo.push(() => { pod.style.clipPath = ''; });
      pod.querySelectorAll('.p').forEach((p) => {
        const ped = p.querySelector('.ped');
        if (!ped) return;
        anims.push(p.animate([{ transform: `translateY(${ped.offsetHeight}px)` }, { transform: 'translateY(0)' }], { duration: GROW, delay: AT, easing: EASE, fill: 'backwards' }));
        moved.add(pod);
        const vl = p.querySelector('.vl');
        if (vl) undo.push(roll(vl, anims));
      });
    });
    // bars: each grows from the floor, its number riding on its top and rolling
    pb.querySelectorAll('.bars').forEach((chart) => {
      moved.add(chart);
      [...chart.children].forEach((col) => {
        const bar = col.querySelector('i'), num = col.querySelector('.v');
        if (!bar) return;
        const h = bar.offsetHeight;
        anims.push(bar.animate([{ transform: 'scaleY(0)', transformOrigin: 'center bottom' }, { transform: 'scaleY(1)', transformOrigin: 'center bottom' }], { duration: GROW, delay: AT, easing: EASE, fill: 'backwards' }));
        if (num && num.textContent.trim()) {
          anims.push(num.animate([{ transform: `translateY(${h}px)` }, { transform: 'translateY(0)' }], { duration: GROW, delay: AT, easing: EASE, fill: 'backwards' }));
          undo.push(roll(num, anims));
        }
      });
    });
    // everything else in the drawing (the rows under a podium, the genres, the map) fades in
    [...pb.children].forEach((ch) => { if (!moved.has(ch)) anims.push(ch.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, delay: AT, easing: EASE, fill: 'backwards' })); });
  }

  function finish(peek) {
    const end = running.get(peek);
    if (end) end();
  }

  function swap(peek, html) {
    finish(peek);
    const p = parts(html);
    const kw = kwOf(peek), pt = peek.querySelector('.pt'), pb = peek.querySelector('.pb');
    if (!kw || !pt || !pb) { peek.innerHTML = html; return; }
    if (reduced) {
      kw.textContent = p.kw;
      pt.textContent = p.pt;
      pb.innerHTML = p.pb;
      return;
    }
    const layer = document.createElement('div');
    layer.className = 'sw-ghosts';
    layer.setAttribute('aria-hidden', 'true');
    layer.inert = true;
    const olds = [kw, pt, pb].map((el) => ghost(peek, layer, el));
    peek.append(layer);
    kw.textContent = p.kw;
    pt.textContent = p.pt;
    pb.innerHTML = p.pb;
    peek.classList.add('sw-on');
    const news = [kw, pt, pb], anims = [], undo = [];
    // The kicker word and the title roll up through one window as tall as the taller of the old and
    // new lines, as a departures board does, so a two-line title never runs over a one-line one.
    [0, 1].forEach((i) => {
      const oh = parseFloat(olds[i].style.height), nh = box(peek, news[i]).height, H = Math.max(oh, nh);
      anims.push(olds[i].animate([{ transform: 'translateY(0)', clipPath: 'inset(0px 0 0 0)' }, { transform: `translateY(${-H}px)`, clipPath: `inset(${H}px 0 0 0)` }], { duration: TITLE, easing: EASE, fill: 'forwards' }));
      anims.push(news[i].animate([{ transform: `translateY(${H}px)`, clipPath: `inset(0 0 ${nh}px 0)` }, { transform: 'translateY(0)', clipPath: `inset(0 0 ${nh - H}px 0)` }], { duration: TITLE, easing: EASE, fill: 'backwards' }));
    });
    anims.push(olds[2].animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT, easing: EASE, fill: 'forwards' }));
    // the new drawing shows once the old one has gone, then arrives as the results page does
    anims.push(pb.animate([{ opacity: 0 }, { opacity: 1 }], { duration: SHOW, delay: AT, easing: EASE, fill: 'backwards' }));
    arrive(pb, anims, undo);
    let timer = 0;
    const end = () => {
      if (running.get(peek) !== end) return;
      running.delete(peek);
      clearTimeout(timer);
      anims.forEach((a) => a.cancel());
      undo.forEach((f) => f());
      layer.remove();
      peek.classList.remove('sw-on');
    };
    running.set(peek, end);
    timer = setTimeout(end, TOTAL + 20);
  }

  // The sample keeps one height, the tallest sample's at its width, so the page never moves.
  function hold(peek, htmls) {
    kwOf(peek);
    const probe = peek.cloneNode(true);
    probe.removeAttribute('id');
    probe.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    probe.querySelectorAll('.sw-ghosts').forEach((x) => x.remove());
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = `position:absolute;visibility:hidden;left:0;top:0;width:${peek.getBoundingClientRect().width}px;min-height:0`;
    peek.parentNode.append(probe);
    let max = 0;
    for (const h of htmls) {
      const p = parts(h);
      probe.querySelector('.kw').textContent = p.kw;
      probe.querySelector('.pt').textContent = p.pt;
      probe.querySelector('.pb').innerHTML = p.pb;
      max = Math.max(max, probe.getBoundingClientRect().height); // exact: offsetHeight rounds
    }
    probe.remove();
    peek.style.minHeight = `${max}px`;
    return max;
  }

  return { swap, hold, finish };
}
