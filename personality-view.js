// The Cinematic personality card: one radar for a member's page and for a comparison, each member
// a solid outline in their comparison colour (`slot`), or the page's accent on a member's own page
// (`slot` 'me'). Hovering, focusing or tapping a measure shows its definition and every member's
// score on it; doing so on a member's name shows their five scores and dims the others. Comparisons
// use a headline instead of a floating definition. Tap again, tap elsewhere or press Escape to unpin.
import { memberName } from './compare-view.js';
import { MIN } from './tmdbstats.js';
import { ERAS, FILM_GENRES, PACE_CAP, SPOKES } from './personality.js';

const W = 480, H = 316, CX = 240, CY = 158, R = 124;
const RINGS = [25, 50, 75, 100];
const f1 = (x) => Math.round(x * 10) / 10;
const dir = (i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / SPOKES.length; return [Math.cos(a), Math.sin(a)]; };
const at = (i, r) => { const [x, y] = dir(i); return [f1(CX + x * r), f1(CY + y * r)]; };
const radius = (score) => R * score / 100;
const anchor = (x) => (x > 0.3 ? 'start' : x < -0.3 ? 'end' : 'middle');
const ARGS = [MIN.gapVotes, MIN.nicheVotes, PACE_CAP, FILM_GENRES.length, ERAS];

// Where each measure's name sits, outside the chart, and the line under (or over) it that says a
// highlighted member has no score there.
function axisLabel(i) {
  const [dx, dy] = dir(i), [x, y] = at(i, R + 14);
  const top = dy < -0.5, bottom = dy > 0.5;
  const base = top ? y - 4 : bottom ? y + 14 : y + 5;
  return { x, y: base, note: top ? base - 18 : base + 16, anchor: anchor(dx) };
}

// A member's score labels: beside each point when the member is highlighted (out along the spoke,
// or in when the point is near the edge), and beside the spoke when the measure is, pushed apart
// along it so equal scores stay readable.
function memberSpot(i, score) {
  const r = Math.max(radius(score), 14);
  const [x, y] = at(i, score > 82 ? r - 21 : r + 15);
  return { x, y, anchor: 'middle' };
}
function spokeSpots(i, scores) {
  const [dx, dy] = dir(i), side = [-dy, dx];
  const order = scores.map((score, m) => ({ m, r: score == null ? null : radius(score) })).filter((p) => p.r != null).sort((a, b) => a.r - b.r);
  for (let k = 1; k < order.length; k++) order[k].r = Math.max(order[k].r, order[k - 1].r + 20);
  const over = order.length ? order.at(-1).r - (R - 4) : 0;
  if (over > 0) for (const p of order) p.r -= over;
  const spots = [];
  for (const { m, r } of order) {
    const [x, y] = at(i, r);
    spots[m] = { x: f1(x + side[0] * 12), y: f1(y + side[1] * 12), anchor: anchor(side[0]) };
  }
  return spots;
}

const ring = (score) => SPOKES.map((_, i) => at(i, radius(score)).join(',')).join(' ');
// The outline joins neighbouring measures that both have a score, and closes only when all do.
function outline(scores) {
  if (scores.every((s) => s != null)) return `<polygon class="ps-line" points="${scores.map((s, i) => at(i, radius(s)).join(',')).join(' ')}"/>`;
  const d = scores.flatMap((s, i) => {
    const next = scores[(i + 1) % scores.length];
    return s != null && next != null ? [`M${at(i, radius(s)).join(',')}L${at((i + 1) % scores.length, radius(next)).join(',')}`] : [];
  }).join('');
  return d ? `<path class="ps-line" d="${d}"/>` : '';
}

// Comparisons start on the measure with the greatest score gap, ignoring missing scores.
function headlineSpoke(scores) {
  const spread = SPOKES.map((_, i) => {
    const present = scores.map((s) => s[i]).filter((s) => s != null);
    return present.length ? Math.max(...present) - Math.min(...present) : -1;
  });
  return spread.reduce((best, gap, i) => gap > spread[best] ? i : best, 0);
}

// `members`: [{ user, slot, profile }] with `profile` from personality(); `wait` draws the empty
// chart that holds the card's place while TMDB is asked.
export function personalityCard(members, { T, esc }, { window, wait = false, headline = false } = {}) {
  const t = T.persona;
  const names = t.spokes, defs = t.defs.map((def, i) => def(ARGS[i]));
  const day = (iso) => new Date(`${iso}T12:00:00Z`);
  const range = window ? new Intl.DateTimeFormat(T.locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).formatRange(day(window.from), day(window.to)) : '';
  const scores = members.map(({ profile }) => profile.spokes.map((s) => (s.score == null ? null : Math.round(s.score))));
  const rest = headline ? headlineSpoke(scores) : null;
  const spots = headline ? [] : SPOKES.map((_, i) => spokeSpots(i, scores.map((list) => list[i])));
  const named = (m) => memberName(members[m].user, members[m].slot, esc);
  const drawn = (m) => scores[m].some((s) => s != null);

  const rings = (headline ? RINGS.slice().reverse() : RINGS).map((r, i) =>
    `<polygon class="${headline ? `ps-band${i % 2 ? ' alt' : ''}` : 'ps-grid'}" points="${ring(r)}"/>`).join('');
  const grid = rings + SPOKES.map((_, i) => `<line class="ps-grid ps-spoke" data-s="${i}" x1="${CX}" y1="${CY}" x2="${at(i, R)[0]}" y2="${at(i, R)[1]}"/>`).join('');
  const series = members.map((_, m) => `<g class="ps-series cmp-${members[m].slot}" data-m="${m}">${outline(scores[m])}
    ${scores[m].map((s, i) => (s == null ? '' : `<circle class="ps-point" data-s="${i}" cx="${at(i, radius(s))[0]}" cy="${at(i, radius(s))[1]}" r="4"/>`)).join('')}</g>`).join('');
  const text = (spot, value, slot, scope) => `<text class="ps-value cmp-${slot}" data-scope="${scope}" x="${spot.x}" y="${spot.y}" text-anchor="${spot.anchor}" dominant-baseline="central">${value}</text>`;
  const values = members.flatMap(({ slot }, m) => scores[m].flatMap((s, i) => (s == null ? [] : [
    text(memberSpot(i, s), s, slot, `m${m}`), ...(headline ? [] : [text(spots[i][m], s, slot, `s${i}`)]),
  ]))).join('');
  const axes = SPOKES.map((_, i) => {
    const l = axisLabel(i), w = names[i].length * 9 + 16;
    const hx = l.anchor === 'start' ? l.x - 8 : l.anchor === 'end' ? l.x - w + 8 : l.x - w / 2;
    const said = members.map(({ user }, m) => `${user} ${scores[m][i] ?? t.noData}`).join(', ');
    const missing = members.flatMap(({ slot }, m) => (scores[m][i] == null && drawn(m) ? [`<text class="ps-miss cmp-${slot}" data-scope="m${m}" x="${l.x}" y="${l.note}" text-anchor="${l.anchor}">${esc(t.noData)}</text>`] : [])).join('');
    return `<g class="ps-axis" data-s="${i}"${wait ? '' : ` tabindex="0" role="button" aria-pressed="false" aria-label="${esc(`${names[i]}. ${defs[i]}. ${said}`)}"`}>
      <rect class="ps-hit" x="${f1(hx)}" y="${f1(l.y - 20)}" width="${w}" height="28" rx="8"/>
      <text class="ps-name" x="${l.x}" y="${l.y}" text-anchor="${l.anchor}">${esc(names[i])}</text>${missing}</g>`;
  }).join('');
  const sample = (m, i) => {
    const n = members[m].profile.spokes[i].eligible;
    return esc(scores[m][i] == null ? t.noDataOn(n) : t.on(n));
  };
  const tips = headline ? '' : SPOKES.map((_, i) => `<div class="ps-tip" data-scope="s${i}" data-s="${i}" aria-hidden="true"><b>${esc(names[i])}</b><span>${esc(defs[i])}</span>
    ${members.length ? `<ul>${members.map((_, m) => `<li>${named(m)}<small>${sample(m, i)}</small></li>`).join('')}</ul>` : ''}</div>`).join('');
  const readout = headline ? `<div class="ps-readouts">
    ${names.map((name, i) => `<div class="ps-readout${i === rest ? ' on' : ''}" data-scope="s${i}">
      <div><h3 class="ps-title">${esc(name)}</h3><p class="ps-def">${esc(defs[i])}</p></div>
      <div class="ps-scores">${members.map(({ slot, user }, m) => `<div class="ps-score cmp-${slot}"><span class="sr">${esc(user)}: </span><b class="big num">${scores[m][i] ?? '–'}</b><small>${sample(m, i)}</small></div>`).join('')}</div>
    </div>`).join('')}
    ${members.map(({ slot }, m) => `<div class="ps-readout" data-scope="m${m}"><h3 class="ps-title cmp-${slot}">${named(m)}</h3></div>`).join('')}
  </div>` : '';
  const buttons = members.map(({ user, slot }, m) => `<button type="button" class="ps-member cmp-${slot}" data-m="${m}" aria-pressed="false" aria-label="${esc(`${user}: ${names.map((name, i) => `${name} ${scores[m][i] ?? t.noData}`).join(', ')}`)}">${named(m)}${drawn(m) ? '' : `<small>${esc(t.noData)}</small>`}</button>`).join('');
  const legend = `<div class="ps-members">${buttons}</div>`;
  const date = range ? `<p class="sub">${esc(t.window(range))}</p>` : '';
  const uncovered = members.some(({ profile }) => !profile.covered);
  return `<section class="card s12 persona${headline ? ' ps-headline' : ''}${wait ? ' wait' : ''}"${wait ? ' aria-busy="true"' : ' data-persona'}${headline ? ` data-rest="s${rest}"${members.length >= 3 ? ' data-outlines' : ''}` : ''}>
    <h2 class="k">${esc(t.title)}</h2>${headline ? readout : date + legend}
    <div class="ps-plot"><svg viewBox="0 0 ${W} ${H}" role="figure" aria-label="${esc(t.chart)}">${grid}${series}<g aria-hidden="true">${values}</g>${axes}</svg>${tips}</div>
    ${headline ? legend + date : ''}
    ${uncovered && members.length === 1 ? `<p class="foot">${esc(t.uncovered)}</p>` : ''}
    ${members.length ? `<table class="sr"><caption>${esc(t.chart)}</caption><tr><th scope="col">${esc(t.spoke)}</th>${members.map(({ user }) => `<th scope="col">${esc(user)}</th>`).join('')}</tr>
      ${names.map((name, i) => `<tr><th scope="row">${esc(name)}</th>${members.map((_, m) => `<td>${scores[m][i] ?? esc(t.noData)}</td>`).join('')}</tr>`).join('')}</table>` : ''}
  </section>`;
}

// One highlighted scope per card: the measure or member under the pointer, else the one with
// keyboard focus, else the one tapped (pinned), else the comparison's headline measure.
function apply(card) {
  const st = card.psState, scope = st.hover ?? st.focus ?? st.pinned ?? card.dataset.rest;
  for (const el of card.querySelectorAll('[data-scope]')) el.classList.toggle('on', el.dataset.scope === scope);
  const member = scope?.[0] === 'm' ? scope.slice(1) : null, spoke = scope?.[0] === 's' ? scope.slice(1) : null;
  for (const g of card.querySelectorAll('.ps-series')) g.classList.toggle('dim', member != null && g.dataset.m !== member);
  for (const p of card.querySelectorAll('.ps-point, .ps-spoke')) p.classList.toggle('lit', p.dataset.s === spoke);
  for (const a of card.querySelectorAll('.ps-axis')) {
    a.classList.toggle('lit', a.dataset.s === spoke);
    a.setAttribute('aria-pressed', String(st.pinned === `s${a.dataset.s}`));
  }
  for (const b of card.querySelectorAll('.ps-member')) {
    b.classList.toggle('lit', b.dataset.m === member);
    b.setAttribute('aria-pressed', String(st.pinned === `m${b.dataset.m}`));
  }
  if (!card.dataset.rest) placeTip(card, spoke);
}

// The measure's definition beside the chart, level with the measure's name, where the card has room;
// otherwise (a phone) under the chart, so it covers none of the scores.
function placeTip(card, spoke) {
  const tip = spoke != null && card.querySelector(`.ps-tip[data-s="${spoke}"]`);
  if (!tip) return;
  const plot = card.querySelector('.ps-plot').getBoundingClientRect(), room = card.getBoundingClientRect();
  const label = card.querySelector(`.ps-axis[data-s="${spoke}"] .ps-name`).getBoundingClientRect();
  const width = tip.offsetWidth, height = tip.offsetHeight;
  const [dx, dy] = dir(+spoke);
  // Beside the chart, on the measure's side (the top one's right).
  const side = dx > -0.3 ? plot.right + 8 : plot.left - 8 - width;
  let left, top;
  if (side >= room.left + 8 && side + width <= room.right - 8) {
    left = side;
    top = dy > 0.5 ? label.bottom - height + 4 : label.top - 4;
  } else {
    left = Math.max(room.left + 8, Math.min((plot.left + plot.right - width) / 2, room.right - width - 8));
    top = plot.bottom + 4;
  }
  tip.style.left = `${Math.round(left - plot.left)}px`;
  tip.style.top = `${Math.round(top - plot.top)}px`;
}

const scopeOf = (el) => (el.classList.contains('ps-axis') ? `s${el.dataset.s}` : `m${el.dataset.m}`);
const controls = '.ps-axis[role=button], .ps-member';

export function wirePersonality(root) {
  for (const card of root.querySelectorAll('[data-persona]')) {
    card.psState = { hover: null, focus: null, pinned: null };
    const st = card.psState;
    for (const el of card.querySelectorAll(controls)) {
      const scope = scopeOf(el);
      el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') { st.hover = scope; apply(card); } });
      el.addEventListener('pointerleave', () => { if (st.hover === scope) { st.hover = null; apply(card); } });
      el.addEventListener('focus', () => { if (el.matches(':focus-visible')) { st.focus = scope; apply(card); } });
      el.addEventListener('blur', () => { if (st.focus === scope) { st.focus = null; apply(card); } });
      const toggle = () => { st.pinned = st.pinned === scope ? null : scope; st.focus = null; apply(card); };
      el.addEventListener('click', toggle);
      if (el.tagName !== 'BUTTON') el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    }
    if (card.dataset.rest) apply(card);
  }
}

// Tapping anywhere but a card's measures and names, or Escape, clears what was tapped.
const clear = (keep) => {
  for (const card of document.querySelectorAll('[data-persona]')) {
    const st = card.psState;
    if (!st || (keep && card.contains(keep))) continue;
    if (st.pinned || st.focus) { st.pinned = null; st.focus = null; apply(card); }
  }
};
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => clear(e.target.closest?.(controls)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') clear(null); });
}
