// Every day of a year, drawn inside the year card: weeks as columns and weekdays as rows (Monday
// first, as Your day), each day coloured by how many films the diary logs on it. Drawing only, no
// page state: `ctx` gives the day counts, today, the first day the source covers and the words.
//   ctx = { count(date) → films that day, today: 'YYYY-MM-DD', from: first day the source covers
//           or null, T (the page's words), monthShort(m), esc(s) }

const DAY = 86400000;
const isoOf = (t) => new Date(t).toISOString().slice(0, 10);
const wdOf = (t) => (new Date(t).getUTCDay() + 6) % 7; // 0 = Monday

// 0 for none, then 1, 2, 3 and 4 or more films.
export const level = (k) => (k ? Math.min(k, 4) : 0);

// The days of a year as continuous weeks: each day's column and row (0 = Monday), the number of
// week columns, and the column each month's name sits over (the first week holding at least four
// of its days).
export function weeks(year) {
  const start = Date.UTC(year, 0, 1), end = Date.UTC(year, 11, 31), off = wdOf(start);
  const cells = [];
  for (let t = start; t <= end; t += DAY) {
    const i = Math.round((t - start) / DAY) + off;
    cells.push({ date: isoOf(t), col: Math.floor(i / 7), row: i % 7 });
  }
  const cols = Math.floor((Math.round((end - start) / DAY) + off) / 7) + 1;
  const months = [];
  for (let m = 0; m < 12; m++) {
    const i = Math.round((Date.UTC(year, m, 1) - start) / DAY) + off;
    months.push({ m, col: Math.floor(i / 7) + (i % 7 > 3 ? 1 : 0) });
  }
  return { cells, cols, months };
}

export function daysWithFilms(year, ctx) {
  let days = 0;
  for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += DAY) if (ctx.count(isoOf(t))) days++;
  return days;
}

// A day: its level, or hollow when it is still to come or before what the source covers.
function cell(c, ctx) {
  const later = c.date > ctx.today, out = !later && ctx.from && c.date < ctx.from;
  const k = later || out ? 0 : ctx.count(c.date);
  const cls = later ? 'fut' : out ? 'out' : `l${level(k)}`;
  return `<i class="hm-c ${cls}" data-d="${c.date}"${k ? ` data-n="${k}"` : ''} style="grid-area:${c.row + 2}/${c.col + 2}"></i>`;
}

// The grid, its tip and its legend. On a phone (style.css) the row keeps its width and scrolls.
export function heatBody(year, ctx) {
  const { T, esc } = ctx;
  const { cells, cols, months } = weeks(year);
  return `<div class="hm" aria-label="${esc(T.everyDayOf(year))}"><div class="hm-scroll"><div class="hm-g" style="grid-template-columns:auto repeat(${cols},minmax(0,1fr))">
    ${months.map(({ m, col }) => `<span class="hm-mo" style="grid-area:1/${col + 2}/2/span 3">${esc(ctx.monthShort(m))}</span>`).join('')}
    ${T.dayLetters.map((l, r) => `<span class="hm-wd" style="grid-area:${r + 2}/1">${esc(l)}</span>`).join('')}
    ${cells.map((c) => cell(c, ctx)).join('')}</div></div><div class="tip" hidden></div></div>
    <div class="hm-leg">${[T.heatNone, T.films(1), '2', '3', '4+'].map((l, k) => `<i class="hm-c l${k}"></i><span>${esc(l)}</span>`).join('')}</div>`;
}

// Match by weekday and week column, not by day of year. Leap years and partial edge weeks can
// add or remove a slot. The same cell owns the date, film count, coverage colour and scale.
export function shutterWeeks(before, hm, direction, duration) {
  const grid = hm.querySelector('.hm-g');
  const slots = (root) => new Map([...root.querySelectorAll('.hm-g .hm-c')].map((c) => [c.style.gridArea, c]));
  const old = slots(before), next = slots(hm);
  const groups = [];
  const state = (c) => c ? [c.className, c.dataset.d, c.dataset.n] : ['hm-c blank'];
  const set = (c, [cls, date, count]) => {
    c.className = cls;
    if (date) c.dataset.d = date; else delete c.dataset.d;
    if (count) c.dataset.n = count; else delete c.dataset.n;
  };
  for (const area of new Set([...old.keys(), ...next.keys()])) {
    const incoming = next.get(area);
    const cell = incoming || grid.appendChild(document.createElement('i'));
    if (!incoming) cell.style.gridArea = area;
    const col = Number(cell.style.gridColumnStart) - 2;
    const group = groups[col] ||= { cells: [], turned: false, done: false };
    group.cells.push({ cell, incoming, target: state(incoming) });
    const source = state(old.get(area));
    source[0] = source[0].replace(/\bon\b/g, '').trim();
    set(cell, source);
  }
  if (direction < 0) groups.reverse();
  const travel = 160, turn = .46, minimum = .36;
  const change = ({ cells }) => { for (const { cell, target } of cells) set(cell, target); };
  const finish = (group) => {
    if (!group.turned) change(group);
    for (const { cell, incoming } of group.cells) {
      if (!incoming) cell.remove();
      else cell.style.removeProperty('transform');
    }
    group.done = true;
  };
  const columns = grid.style.gridTemplateColumns;
  const widest = `auto repeat(${groups.length},minmax(0,1fr))`;
  grid.style.gridTemplateColumns = widest;
  return {
    draw(elapsed) {
      for (const [i, group] of groups.entries()) {
        if (group.done) continue;
        const p = (elapsed - (duration - travel) * i / (groups.length - 1)) / travel;
        if (p < 0) break;
        if (p >= 1) { finish(group); continue; }
        let size;
        if (p < turn) size = 1 - (1 - minimum) * (p / turn) ** 1.5;
        else if (!group.turned) { change(group); group.turned = true; size = minimum; }
        else size = 1 - (1 - minimum) * ((1 - p) / (1 - turn)) ** 2;
        for (const { cell } of group.cells) cell.style.transform = `scale(${size})`;
      }
    },
    settle() {
      for (const group of groups) if (!group.done) finish(group);
      grid.style.gridTemplateColumns = columns;
    },
  };
}

// Hover or focus names a day in the card's tip; a click, or Enter on the focused day, opens a day
// with films. The grid is one Tab stop; the arrow keys move a day (up, down) or a week (left, right).
//   on = { tip(date, n, state) → html, open(date, cell) }
export function wireHeat(hm, on) {
  const tip = hm.querySelector('.tip'), sc = hm.querySelector('.hm-scroll');
  // keyed: the named day came from focus or the keyboard, which the pointer leaving keeps.
  let cur = null, keyed = false;
  const light = (c) => {
    if (cur) cur.classList.remove('on');
    cur = c;
    if (!c) { tip.hidden = true; return; }
    c.classList.add('on');
    const state = c.classList.contains('fut') ? 'fut' : c.classList.contains('out') ? 'out' : '';
    if (state === 'fut') { tip.hidden = true; return; }
    tip.innerHTML = on.tip(c.dataset.d, +(c.dataset.n || 0), state);
    tip.hidden = false;
    const box = hm.getBoundingClientRect(), r = c.getBoundingClientRect(), w = tip.offsetWidth;
    const x = r.left + r.width / 2 - box.left;
    tip.style.left = `${Math.max(w / 2, Math.min(hm.offsetWidth - w / 2, x))}px`;
    tip.style.top = `${r.top - box.top - 6}px`;
  };
  const busy = () => hm.hasAttribute('aria-busy');
  hm.addEventListener('pointerover', (e) => {
    if (busy() || e.pointerType === 'touch') return;
    const c = e.target.closest('.hm-c');
    if (c && hm.contains(c)) { keyed = false; light(c); }
  });
  hm.addEventListener('pointerleave', () => { if (!keyed) light(null); });
  hm.addEventListener('click', (e) => {
    const c = e.target.closest('.hm-c[data-n]');
    if (c && !busy()) on.open(c.dataset.d, c);
  });
  hm.tabIndex = 0;
  hm.setAttribute('role', 'application');
  const focusDay = () => {
    if (cur || busy()) return;
    keyed = true;
    const all = [...hm.querySelectorAll('.hm-c[data-n]')];
    light(all[all.length - 1] || hm.querySelector('.hm-c:not(.fut)') || hm.querySelector('.hm-c'));
  };
  hm.addEventListener('focus', focusDay);
  hm.addEventListener('blur', () => light(null));
  hm.addEventListener('keydown', (e) => {
    if (busy()) return;
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (step) focusDay(); // the mouse leaving may have cleared the day
    if (step && cur) {
      e.preventDefault();
      const next = hm.querySelector(`.hm-c[data-d="${isoOf(Date.parse(cur.dataset.d + 'T00:00:00Z') + step * DAY)}"]`);
      if (next) { next.scrollIntoView({ block: 'nearest', inline: 'nearest' }); keyed = true; light(next); }
    } else if ((e.key === 'Enter' || e.key === ' ') && cur && cur.dataset.n) { e.preventDefault(); on.open(cur.dataset.d, cur); }
  });
  // On a phone the row scrolls; it opens at the latest weeks that have come.
  const last = [...hm.querySelectorAll('.hm-c:not(.fut)')].pop();
  if (last && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = Math.max(0, last.offsetLeft - sc.offsetLeft + last.offsetWidth + 24 - sc.clientWidth);
  return () => { if (document.activeElement === hm) focusDay(); };
}
