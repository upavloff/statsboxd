// How the home page's sample changes every 5 seconds: the SAMPLE tag and the Another sample button
// stay still; the kicker word and the title roll up through one window, and the new drawing then
// arrives as the results page does (arrive.js): podium steps rise, figures roll, bars grow.
//   const s = createSampleSwap({ reduced, locale });
//   s.hold(peek, htmls)   the sample keeps the tallest sample's height at its width (again on resize)
//   s.swap(peek, html)    shows the sample `html` (the markup app.js's peek() draws)
// Only transform, opacity and clip-path move, inside a sample that keeps one height, so the page
// never moves. With reduced motion, the new sample shows at once.

import { EASE, FIGURE_WINDOW, growBar, raiseStep, rollDigits } from './chart-motion.js';

// Home's fade, title and drawing offsets are separate from the chart effects' timing.
const OUT = 150, TITLE = 450, AT = 150, SHOW = 150, FADE = 300;
const TOTAL = AT + FIGURE_WINDOW;

export function createSampleSwap({ reduced = false, locale = 'en-GB' } = {}) {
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

  // The new chart effects start after the old drawing fades. Home cleans them up together.
  function arrive(pb, anims, undo) {
    const motion = {
      anim(el, frames, offset, duration, { fill = 'backwards' } = {}) {
        anims.push(el.animate(frames, { duration, delay: AT + offset, easing: EASE, fill }));
      },
      cleanup(_offset, fn) { undo.push(fn); },
    };
    const moved = new Set();
    pb.querySelectorAll('.pod').forEach((pod) => {
      pod.querySelectorAll('.p').forEach((p) => {
        const ped = p.querySelector('.ped');
        if (!ped) return;
        raiseStep(pod, p, ped.offsetHeight, motion);
        moved.add(pod);
        const vl = p.querySelector('.vl');
        if (vl) rollDigits(vl, locale, motion);
      });
    });
    pb.querySelectorAll('.bars').forEach((chart) => {
      moved.add(chart);
      for (const col of chart.children) {
        const bar = col.querySelector('i');
        if (bar) growBar(bar, col.querySelector('.v'), bar.offsetHeight, locale, motion);
      }
    });
    // Everything else in the drawing (the rows under a podium, the genres, the map) fades in.
    for (const ch of pb.children) if (!moved.has(ch)) motion.anim(ch, [{ opacity: 0 }, { opacity: 1 }], 0, FADE);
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
