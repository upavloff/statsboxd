// The Cinematic personality card: one radar for a member's page and for a comparison, each member
// a solid outline in their comparison colour (`slot`), or the page's accent on a member's own page
// (`slot` 'me'). Every member's score sits under each measure's name. On a computer, hovering or
// focusing a measure lights it and shows a strip under the radar: the member's own sentence on their
// page, the definition and each member's fact in a comparison, with the 0–100 track. A click, Enter
// or tap on a measure's name, point or spoke opens its detail sheet: the scores, the sentence, the
// track and the spread of films behind it. A comparison rests on each member's total out of 500, in
// their name chip in the card's top right corner (under the title on a phone); hovering, focusing or
// tapping a chip dims the others, and a tap pins it until tapped again, a tap elsewhere or Escape.
// Hovering or tapping a member's outline does the same and brings it to the front: with two members
// anywhere inside it, with more on its edge or where no other outline covers it (pickOutline). Every
// outline keeps a fill, fainter the more members are compared.
import { memberPicture, memberPill } from './compare-view.js';
import { MIN } from './tmdbstats.js';
import { DAYS, ERAS, EXPLORER, FILM_GENRES, MIN_ELIGIBLE, PACE_CAP, SPOKES, VOTE_BINS, total } from './personality.js';

const W = 480, CX = 240, R = 124, LINE = 22;
const RINGS = [25, 50, 75, 100];
const f1 = (x) => Math.round(x * 10) / 10;
const dir = (i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / SPOKES.length; return [Math.cos(a), Math.sin(a)]; };
const radius = (score) => R * score / 100;
const anchor = (x) => (x > 0.3 ? 'start' : x < -0.3 ? 'end' : 'middle');
const ARGS = [[MIN.gapVotes], [EXPLORER.most, EXPLORER.least], [PACE_CAP, DAYS], [FILM_GENRES.length], [ERAS]];
const MAX = 100 * SPOKES.length;
// The outlines' fill: two members share what one outline's fill would be, as before; each member
// more makes every fill fainter, so overlaps stay readable.
const FILL = 0.28;

// A member's fact on a measure, in the words its sentence (`kind` 'sentence') or its few words in a
// comparison ('brief') take: public/i18n.js names the leading genre and era.
function said(T, kind, i, spoke) {
  const f = spoke.fact;
  if (spoke.score == null || !f) return T.persona.noData;
  let words = f;
  if (SPOKES[i] === 'genres') {
    const [genre, share] = f.shares[0];
    words = { present: f.shares.length, of: FILM_GENRES.length, genre: T.genreNames[genre] || String(genre), share };
  } else if (SPOKES[i] === 'eras') {
    const share = Math.max(...f.shares);
    words = { present: f.shares.filter((x) => x > 0).length, of: ERAS, era: f.shares.indexOf(share), share };
  }
  return T.persona[kind][i](words, DAYS);
}

// A measure's 0–100 track: the member's score filled on their page, each member's marker in a
// comparison, and what 0 and 100 mean, each at its own end.
function track(i, members, scores, ends, esc) {
  const solo = members.length === 1;
  const marks = members.map(({ slot }, m) => (scores[m][i] == null ? '' : solo
    ? `<i class="ps-fill cmp-${slot}" style="width:${scores[m][i]}%"></i>`
    : `<i class="ps-mark cmp-${slot}" style="left:${scores[m][i]}%"></i>`)).join('');
  return `<div class="ps-track" aria-hidden="true"><div class="ps-bar">${marks}</div>
    <div class="ps-ends"><span><b>0</b> ${esc(ends[i][0])}</span><span><b>100</b> ${esc(ends[i][1])}</span></div></div>`;
}

// The films behind a measure, as each member's share per bar: TMDB votes for Explorer, release eras
// for Era breadth, and the eight genres with the most films across the members for Genre mix.
function spread(i, members, { T, esc }) {
  const t = T.persona, kind = { explorer: 'votes', eras: 'eras', genres: 'genres' }[SPOKES[i]];
  const shown = members.filter(({ profile }) => profile.spokes[i].score != null && profile.spokes[i].fact);
  if (!kind || !shown.length) return '';
  const facts = shown.map(({ profile }) => profile.spokes[i].fact);
  let labels, rows;
  if (kind === 'votes') {
    labels = [null, ...VOTE_BINS].map((from, b) => t.votes(from, VOTE_BINS[b]));
    rows = facts.map(({ bins, of }) => bins.map((n) => n / of));
  } else if (kind === 'eras') {
    labels = t.eras;
    rows = facts.map(({ shares }) => shares);
  } else {
    const sum = new Map();
    for (const { shares } of facts) for (const [g, share] of shares) sum.set(g, (sum.get(g) || 0) + share);
    const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([g]) => g);
    labels = top.map((g) => T.genreNames[g] || String(g));
    rows = facts.map(({ shares }) => top.map((g) => shares.find(([id]) => id === g)?.[1] || 0));
  }
  const most = Math.max(...rows.flat()) || 1;
  return `<figure class="ps-spread"><figcaption>${esc((members.length > 1 ? t.spread : t.mySpread)[kind])}</figcaption>
    ${labels.map((label, b) => `<div class="ps-bin"><span>${esc(label)}</span><span class="ps-bin-bars">${shown.map(({ slot }, m) =>
      `<span class="ps-bin-bar cmp-${slot}"><i style="width:${f1(84 * rows[m][b] / most)}%"></i><em class="num">${esc(t.pct(rows[m][b]))}</em></span>`).join('')}</span></div>`).join('')}</figure>`;
}

// `members`: [{ user, slot, profile, films }] with `profile` from personality(); `scope.feed` says a
// member's page is scored on its feed's last entries (their count). A comparison says how many films
// each member's scores are worked out from (`films`) when their name is hovered or focused. `wait`
// draws the empty chart that holds the card's place while TMDB is asked.
export function personalityCard(members, { T, esc }, { scope = {}, wait = false, headline = false } = {}) {
  const t = T.persona;
  const names = t.spokes, defs = t.defs.map((def, i) => def(...ARGS[i])), ends = t.scale.map((scale, i) => scale(...ARGS[i]));
  const scores = members.map(({ profile }) => profile.spokes.map((s) => (s.score == null ? null : Math.round(s.score))));
  const totals = members.map(({ profile }) => total(profile));
  const drawn = (m) => scores[m].some((s) => s != null);
  // Only a comparison names its members, so only it shows one member's scores at once.
  const several = members.length > 1;

  // Past three members, the scores under a name take two lines; the chart grows to keep them in.
  const rows = members.length > 3 ? 2 : 1, perRow = Math.ceil(members.length / rows);
  const H = 316 + 2 * rows * LINE, CY = 158 + rows * LINE;
  const at = (i, r) => { const [x, y] = dir(i); return [f1(CX + x * r), f1(CY + y * r)]; };
  const ring = (score) => SPOKES.map((_, i) => at(i, radius(score)).join(',')).join(' ');
  const outline = (list) => {
    if (list.every((s) => s != null)) return `<polygon class="ps-line" points="${list.map((s, i) => at(i, radius(s)).join(',')).join(' ')}"/>`;
    // A missing score breaks the outline: it joins only neighbouring measures that both have one.
    const d = list.flatMap((s, i) => {
      const next = list[(i + 1) % list.length];
      return s != null && next != null ? [`M${at(i, radius(s)).join(',')}L${at((i + 1) % list.length, radius(next)).join(',')}`] : [];
    }).join('');
    return d ? `<path class="ps-line" d="${d}"/>` : '';
  };

  const rings = (headline ? RINGS.slice().reverse() : RINGS).map((r, i) =>
    `<polygon class="${headline ? `ps-band${i % 2 ? ' alt' : ''}` : 'ps-grid'}" points="${ring(r)}"/>`).join('');
  const grid = rings + SPOKES.map((_, i) => {
    const [x, y] = at(i, R), [innerX, innerY] = at(i, 14);
    const end = `x2="${x}" y2="${y}"`;
    // Keep the shared centre clear so a spoke cannot steal the hover from its neighbours.
    return `<line class="ps-grid ps-spoke" data-s="${i}" x1="${CX}" y1="${CY}" ${end}/>${wait ? '' :
      `<line class="ps-spoke-hit" data-s="${i}" x1="${innerX}" y1="${innerY}" ${end} aria-hidden="true"/>`}`;
  }).join('');
  const series = `<g class="ps-outlines">${members.map((_, m) => `<g class="ps-series cmp-${members[m].slot}" data-m="${m}">${outline(scores[m])}
    ${scores[m].map((s, i) => (s == null ? '' : `<circle class="ps-point" data-s="${i}" cx="${at(i, radius(s))[0]}" cy="${at(i, radius(s))[1]}" r="4"/>`)).join('')}</g>`).join('')}</g>`;
  // Each measure's name, outside the chart, with every member's score under it in their colour.
  const axes = SPOKES.map((_, i) => {
    const [dx, dy] = dir(i), [x, y] = at(i, R + 14), a = anchor(dx);
    const base = dy < -0.5 ? y - 4 - rows * LINE : dy > 0.5 ? y + 14 : y + 5 - rows * LINE / 2;
    const w = Math.max(names[i].length * 9, perRow * 34) + 16;
    const hx = a === 'start' ? x - 8 : a === 'end' ? x - w + 8 : x - w / 2;
    const nums = members.length ? Array.from({ length: rows }, (_, r) => `<text class="ps-nums" x="${x}" y="${base + (r + 1) * LINE}" text-anchor="${a}">${members
      .slice(r * perRow, (r + 1) * perRow).map(({ slot }, k) => `<tspan class="cmp-${slot}" data-m="${r * perRow + k}"${k ? ' dx="10"' : ''}>${scores[r * perRow + k][i] ?? '–'}</tspan>`).join('')}</text>`).join('') : '';
    const scored = members.map(({ user }, m) => `${several ? `${user} ` : ''}${scores[m][i] ?? t.noData}`).join(', ');
    return `<g class="ps-axis" data-s="${i}"${wait ? '' : ` tabindex="0" role="button" aria-haspopup="dialog" aria-label="${esc(`${names[i]}. ${scored}. ${defs[i]}`)}"`}>
      <rect class="ps-hit" x="${f1(hx)}" y="${f1(base - 20)}" width="${w}" height="${28 + rows * LINE}" rx="8"/>
      <text class="ps-name" x="${x}" y="${base}" text-anchor="${a}">${esc(names[i])}</text>${nums}</g>`;
  }).join('');

  // On a computer, the strip under the radar for the measure or member hovered or focused.
  const strips = wait || !members.length ? '' : `<div class="ps-strips">${names.map((name, i) => `<div class="ps-strip" data-scope="s${i}">
      <p><b>${esc(name)}</b> ${several ? `${esc(defs[i])}<span class="ps-facts">${members.map(({ profile, slot }) =>
        `<span class="cmp-${slot}"><i class="cmp-dot" aria-hidden="true"></i>${esc(said(T, 'brief', i, profile.spokes[i]))}</span>`).join('')}</span>`
        : esc(said(T, 'sentence', i, members[0].profile.spokes[i]))}</p>${track(i, members, scores, ends, esc)}</div>`).join('')}
    ${several ? members.map(({ user, films }, m) => (films == null ? '' : `<div class="ps-strip" data-scope="m${m}"><p><b>${esc(user)}</b> ${esc(t.scoredOn(films))}</p></div>`)).join('') : ''}</div>`;
  // Each measure's detail sheet, opened by a click on it (wirePersonality).
  const sheets = wait ? '' : names.map((name, i) => `<template data-sheet="${i}" data-kicker="${esc(t.title)}" data-title="${esc(name)}"><div class="ps-sheet">
      <div class="ps-scores">${members.map(({ user, slot, profile }, m) => `<div class="ps-score cmp-${slot}"><b class="big num">${scores[m][i] ?? '–'}</b><small>${several ? `<span class="ps-who">${memberPicture(user, esc, 22)}<span>${esc(user)}</span></span><span>${esc(said(T, 'brief', i, profile.spokes[i]))}</span>` : esc(t.outOf)}</small></div>`).join('')}</div>
      <p class="ps-sentence">${esc(several ? defs[i] : said(T, 'sentence', i, members[0].profile.spokes[i]))}</p>
      ${track(i, members, scores, ends, esc)}${spread(i, members, { T, esc })}</div></template>`).join('');

  const chips = several ? `<div class="ps-members">${members.map(({ user, slot, films }, m) => memberPill(user, slot, esc, {
    className: 'ps-member', button: true,
    detail: drawn(m) ? `<b class="num">${totals[m] ?? '–'}</b>` : `<small>${esc(t.noData)}</small>`,
    attrs: {
      'data-m': m, 'aria-pressed': 'false',
      'aria-label': `${user}: ${t.totalOf(MAX)} ${totals[m] ?? t.noData}. ${names.map((name, i) => `${name} ${scores[m][i] ?? t.noData}`).join(', ')}${films == null ? '' : `. ${t.scoredOn(films)}`}`,
    },
  })).join('')}</div>` : '';
  const soloTotal = !several && totals[0] != null ? `<div class="ps-scores"><div class="ps-score cmp-${members[0].slot}"><b class="big num">${totals[0]}</b><small>${esc(t.totalOf(MAX))}</small></div></div>` : '';
  const title = `<h2 class="k">${esc(t.title)}${several ? `<span class="ps-kick"> · ${esc(t.totalAfter(MAX))}</span>` : ''}</h2>`;
  const smallSample = members.some(({ profile }) => profile.spokes.some(({ score, eligible }, i) =>
    SPOKES[i] !== 'pace' && score != null && eligible < MIN_ELIGIBLE));
  return `<section class="card ${headline ? 's12 persona ps-headline' : 's5 persona ps-solo'}${wait ? ' wait' : ''}"${wait ? ' aria-busy="true"' : ' data-persona'}${several ? ` style="--ps-fill:${Math.round(1000 * FILL / members.length) / 1000}"` : ''}>
    <div class="ps-head">${title}${chips}${soloTotal}</div>${scope.feed ? `<p class="sub">${esc(t.feed(scope.feed))}</p>` : ''}
    <div class="ps-plot"><svg viewBox="0 0 ${W} ${H}" role="figure" aria-label="${esc(t.chart)}"${several && !wait ? ' data-pick' : ''}>${grid}${series}${axes}</svg></div>
    ${strips}${sheets}
    ${smallSample ? `<p class="foot">${esc(t.smallSample(MIN_ELIGIBLE))}</p>` : ''}
    ${members.length ? `<div class="sr"><table><caption>${esc(t.chart)}</caption><tr><th scope="col">${esc(t.spoke)}</th>${members.map(({ user }) => `<th scope="col">${esc(user)}</th>`).join('')}</tr>
      ${names.map((name, i) => `<tr><th scope="row">${esc(name)}</th>${members.map((_, m) => `<td>${scores[m][i] ?? esc(t.noData)}</td>`).join('')}</tr>`).join('')}
      <tr><th scope="row">${esc(t.totalOf(MAX))}</th>${members.map((_, m) => `<td>${totals[m] ?? esc(t.noData)}</td>`).join('')}</tr></table></div>` : ''}
  </section>`;
}

// A member's outline as its drawn edges, from its points in measure order: a missing score breaks
// it, and only an unbroken outline has an inside.
function outlineOf(series) {
  const at = [];
  for (const c of series.querySelectorAll('.ps-point')) at[c.dataset.s] = [c.cx.baseVal.value, c.cy.baseVal.value];
  const edges = SPOKES.flatMap((_, i) => {
    const a = at[i], b = at[(i + 1) % SPOKES.length];
    return a && b ? [[a, b]] : [];
  });
  return { m: series.dataset.m, edges, closed: edges.length === SPOKES.length };
}
const inside = ({ edges }, x, y) => edges.reduce((odd, [[x1, y1], [x2, y2]]) =>
  ((y1 > y) !== (y2 > y) && x < x1 + (y - y1) * (x2 - x1) / (y2 - y1) ? !odd : odd), false);
const gap = ({ edges }, x, y) => Math.min(...edges.map(([[x1, y1], [x2, y2]]) => {
  const dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len)) : 0;
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}));

// The member whose outline is at (x, y), in the chart's units, or null. An edge within `reach`
// names its member, the nearest first. Otherwise a point only one outline covers names that member.
// A point inside several stays with the member shown (`shown`), who is in front; with two outlines
// it goes to the nearer edge, and with more it names no one, so it takes an edge or a member's own
// area to pick one of three or more.
export function pickOutline(outlines, x, y, reach, shown = null) {
  const drawn = outlines.filter(({ edges }) => edges.length);
  const near = drawn.map((o) => [o, gap(o, x, y)]).filter(([, d]) => d <= reach).sort((a, b) => a[1] - b[1]);
  if (near.length) return near[0][0].m;
  const over = drawn.filter((o) => o.closed && inside(o, x, y));
  if (over.length === 1) return over[0].m;
  if (over.some(({ m }) => m === shown)) return shown;
  if (drawn.length === 2 && over.length === 2) return over.sort((a, b) => gap(a, x, y) - gap(b, x, y))[0].m;
  return null;
}

// One highlighted scope per card: the measure or member under the pointer, else the one with
// keyboard focus, else the member tapped (pinned); with none, the card rests on the totals.
const shownScope = (st) => st.hover ?? st.focus ?? st.pinned;
const memberOf = (scope) => (scope?.[0] === 'm' ? scope.slice(1) : null);
function apply(card) {
  const st = card.psState, scope = shownScope(st);
  for (const el of card.querySelectorAll('[data-scope]')) el.classList.toggle('on', el.dataset.scope === scope);
  const member = memberOf(scope), spoke = scope?.[0] === 's' ? scope.slice(1) : null;
  for (const el of card.querySelectorAll('.ps-series, .ps-nums tspan')) el.classList.toggle('dim', member != null && el.dataset.m !== member);
  // The member shown is drawn last, in front of the others; with none, the outlines keep their order.
  const outlines = card.querySelector('.ps-outlines');
  const order = [...outlines.children].sort((a, b) => (a.dataset.m === member) - (b.dataset.m === member) || a.dataset.m - b.dataset.m);
  for (const el of order) el.classList.toggle('front', el.dataset.m === member);
  if (order.some((el, i) => el !== outlines.children[i])) outlines.append(...order);
  for (const el of card.querySelectorAll('.ps-point, .ps-spoke, .ps-axis')) el.classList.toggle('lit', el.dataset.s === spoke);
  for (const b of card.querySelectorAll('.ps-member')) {
    b.classList.toggle('lit', b.dataset.m === member);
    b.setAttribute('aria-pressed', String(st.pinned === `m${b.dataset.m}`));
  }
}

const scopeOf = (el) => (el.dataset.s == null ? `m${el.dataset.m}` : `s${el.dataset.s}`);
const measures = '.ps-axis[role=button], .ps-point, .ps-spoke-hit';
const controls = '.ps-axis[role=button], .ps-member, svg[data-pick]';
// How far from an outline's edge, in screen pixels, a pointer or a finger still picks it.
const REACH = { mouse: 6, touch: 14 };

// A comparison's chart answers the pointer itself: a measure's name keeps its own listeners, the
// point under the pointer names its measure, then a member's outline comes before the measure's
// spoke under it. Hover shows that member; a click or tap pins them, or lets them go when pinned
// already or when it picks no one. The points and spokes listen to nothing themselves, so a phone
// does not move a tap near a corner onto its point: the tap goes to the outline.
function wireOutlines(card, svg, sheet) {
  const st = card.psState, outlines = [...card.querySelectorAll('.ps-series')].map(outlineOf);
  let type = 'mouse';
  // undefined: a measure's name, left to its own listeners.
  const scopeAt = (e, kind) => {
    if (e.target.closest('.ps-axis')) return undefined;
    if (e.target.matches('.ps-point')) return `s${e.target.dataset.s}`;
    const ctm = svg.getScreenCTM(), { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const m = pickOutline(outlines, x, y, (REACH[kind] ?? REACH.mouse) / ctm.a, memberOf(shownScope(st)));
    if (m != null) return `m${m}`;
    return e.target.matches('.ps-spoke-hit') ? `s${e.target.dataset.s}` : null;
  };
  svg.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const scope = scopeAt(e, e.pointerType);
    if (scope === undefined) return;
    svg.style.cursor = scope ? 'pointer' : '';
    if (scope !== st.hover) { st.hover = scope; apply(card); }
  });
  svg.addEventListener('pointerleave', () => { if (st.hover) { st.hover = null; apply(card); } });
  svg.addEventListener('pointerdown', (e) => { type = e.pointerType; });
  svg.addEventListener('click', (e) => {
    const scope = scopeAt(e, type);
    if (scope === undefined) return;
    if (scope?.[0] === 's') { sheet(scope.slice(1)); return; }
    st.pinned = scope && st.pinned !== scope ? scope : null;
    st.focus = null;
    apply(card);
  });
}

// `open` shows a measure's detail sheet ({ kicker, title, html }) in the page's own sheet.
export function wirePersonality(root, open) {
  for (const card of root.querySelectorAll('[data-persona]')) {
    card.psState = { hover: null, focus: null, pinned: null };
    const st = card.psState;
    const sheet = (i) => {
      const tpl = card.querySelector(`template[data-sheet="${i}"]`);
      st.hover = null;
      st.focus = null;
      apply(card);
      open({ kicker: tpl.dataset.kicker, title: tpl.dataset.title, html: tpl.innerHTML });
    };
    const picks = card.querySelector('svg[data-pick]');
    if (picks) wireOutlines(card, picks, sheet);
    for (const el of card.querySelectorAll(`${measures}, .ps-member`)) {
      // In a comparison the chart itself answers for the points and spokes (wireOutlines).
      if (picks && el.matches('.ps-point, .ps-spoke-hit')) continue;
      const scope = scopeOf(el);
      el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') { st.hover = scope; apply(card); } });
      el.addEventListener('pointerleave', () => { if (st.hover === scope) { st.hover = null; apply(card); } });
      if (el.matches(controls)) {
        el.addEventListener('focus', () => { if (el.matches(':focus-visible')) { st.focus = scope; apply(card); } });
        el.addEventListener('blur', () => { if (st.focus === scope) { st.focus = null; apply(card); } });
      }
      if (el.matches('.ps-member')) {
        el.addEventListener('click', () => { st.pinned = st.pinned === scope ? null : scope; st.focus = null; apply(card); });
        continue;
      }
      el.addEventListener('click', () => sheet(el.dataset.s));
      if (el.matches('.ps-axis')) el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sheet(el.dataset.s); } });
    }
  }
}

// Tapping anywhere but a card's member names or its chart, or Escape, clears the member tapped.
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
