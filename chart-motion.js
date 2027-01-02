// Shared chart effects. The caller places animations on its own timeline and schedules cleanup.
export const COUNT = 900, DIGIT_GAP = 50, GROW = 900;
export const FIGURE_WINDOW = COUNT + 6 * DIGIT_GAP;
export const EASE = 'cubic-bezier(.32,.72,0,1)';

// The first number in an element's text, with the text around it.
function split(el, locale) {
  // Match the number as written, including its separators; do not reformat the label.
  const number = /^fr/i.test(locale)
    ? /\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?|\d+(?:,\d+)?/
    : /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const m = t.data.match(number);
    if (m) return { node: t, pre: t.data.slice(0, m.index), num: m[0], post: t.data.slice(m.index + m[0].length) };
  }
  return null;
}

// Each digit of `el`'s first number sits in a slot as wide as itself, over a strip of digits that
// can roll up into it. `span(fromRight, digit)` answers the strip's first and last rows, row k
// showing k % 10; the strip shows its first row until it is moved up by (last - first) rows of
// `lh`. The slot's window is one digit's ink and a little air, so the digits above and below stay
// out of sight. `restore` puts the number back as it was written.
export function digitSlots(el, locale, span) {
  const f = split(el, locale);
  if (!f) return null;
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
    const [first, last] = span(nd - 1 - strips.length, +c);
    const slot = document.createElement('span');
    slot.style.cssText = 'display:inline-block;position:relative;overflow:clip';
    slot.innerHTML = `<span style="opacity:0">${c}</span><span aria-hidden="true" style="position:absolute;left:0;top:0;width:100%;text-align:center"></span>`;
    slot.lastChild.innerHTML = Array.from({ length: last - first + 1 }, (_, k) => `<span style="display:block;height:${lh}px;line-height:${lh}px">${(first + k) % 10}</span>`).join('');
    frag.append(slot);
    strips.push([slot.lastChild, last - first]);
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
  for (const [s] of strips) s.parentNode.style.clipPath = `inset(${top.toFixed(1)}px 0 ${bottom.toFixed(1)}px 0)`;
  return { strips, lh, restore };
}

// A figure rolls up from zero: the units roll two turns, the tens one, the others straight to their digit.
export function rollDigits(el, locale, { anim, cleanup }) {
  if (!/[1-9]/.test(split(el, locale)?.num ?? '')) return;
  const { strips, lh, restore } = digitSlots(el, locale, (fromRight, digit) => [0, (fromRight === 0 ? 20 : fromRight === 1 ? 10 : 0) + digit]);
  strips.forEach(([s, rows], i) => {
    anim(s, [{ transform: 'translateY(0)' }, { transform: `translateY(${-rows * lh}px)` }], i * DIGIT_GAP, COUNT, { fill: 'both' });
  });
  cleanup((strips.length - 1) * DIGIT_GAP + COUNT, restore);
}

function rise(el, height, anim) {
  anim(el, [{ transform: `translateY(${height}px)` }, { transform: 'translateY(0)' }], 0, GROW);
}

// The bar grows from the floor, carrying its rolling label with it.
export function growBar(bar, label, height, locale, motion) {
  motion.anim(bar, ['scaleY(0)', 'scaleY(1)'].map((transform) => ({ transform, transformOrigin: 'center bottom' })), 0, GROW);
  if (label?.textContent.trim()) {
    rise(label, height, motion.anim);
    rollDigits(label, locale, motion);
  }
}

// Moving podium steps share the same floor, even when they finish at different times.
const floors = new WeakMap();
export function raiseStep(podium, step, height, { anim, cleanup }) {
  let floor = floors.get(podium);
  if (!floor) {
    floor = { clip: podium.style.clipPath, steps: 0 };
    floors.set(podium, floor);
    podium.style.clipPath = 'inset(-400px -400px 0 -400px)';
  }
  floor.steps++;
  rise(step, height, anim);
  cleanup(GROW, () => {
    if (--floor.steps) return;
    floors.delete(podium);
    podium.style.clipPath = floor.clip;
    if (!podium.getAttribute('style')) podium.removeAttribute('style');
  });
}
