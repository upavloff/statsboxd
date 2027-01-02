import { directorPlot } from './compare.js';
import { attributes, placeTip, segmented } from './markup.js';
import { RELAY } from './config.js';

// `slot` is the member's place in the comparison link: their colour stays the same when members
// without a .zip are left out of the results (`side.slot`).
// A member's Letterboxd picture (.pt-avatar), through the relay, which keeps it with their data; the
// page puts their initial in its place when there is none (app.js).
export const memberPicture = (user, esc, size = 28) => `<span class="pt-avatar" aria-hidden="true"><img src="${esc(`${RELAY}api/avatar/${encodeURIComponent(user)}`)}" alt="" width="${size}" height="${size}" data-member-initial="${esc(user[0].toUpperCase())}"></span>`;
// The radar and Compare roster share the same coloured pill. The view supplies its score, count
// or status, and chooses whether the pill is a control.
export function memberPill(user, slot, esc, { className, detail, button = false, end = '', attrs = {} }) {
  const tag = button ? 'button' : 'span';
  return `<${tag}${button ? ' type="button"' : ''} class="member-pill cmp-${slot} ${className}"${attributes(attrs)}>${memberPicture(user, esc)}<span class="member-pill-label"><span class="member-pill-name">${esc(user)}</span> ${detail}</span>${end}</${tag}>`;
}

export const memberName = (user, slot, esc) => `<span class="cmp-name"><i class="cmp-dot cmp-${slot}" aria-hidden="true"></i><span>${esc(user)}</span></span>`;
export const slotOf = (sides, i) => sides[i].slot ?? i;
const card = (title, width, body) => `<section class="card ${width}"><h2 class="k">${title}</h2>${body}</section>`;

export const posterShelf = (films, classes, draw) => `<div class="${classes}">${films.map(draw).join('')}</div>`;
const compareShelf = (poster) => (films, labels, accessible, reel, size) => posterShelf(films, `cmp-posters ${size}`,
  (f, i) => poster(f, reel, i, { label: `${f.name} · ${accessible[i]}`, caption: labels[i] }));
// A comparison's film row: the shared film row with the members' ratings under the title.
const compareRow = ({ filmRow, filmArt, film }) => ({ r, i, f, ratings, more = '' }) => filmRow({
  r, i, cls: 'cmp-row cmp-film', art: filmArt(f), title: film(f),
  line: `<small class="cmp-rating-line">${ratings}</small>${more}`,
});

function ratingBar(ratings, sides, { T, esc, half }) {
  const pos = (rating) => (rating - 0.5) / 4.5 * 100;
  const dots = ratings.map((rating, i) => {
    // Equal ratings share a position on the scale; separate their dots vertically.
    const offset = (ratings.slice(0, i).filter((value) => value === rating).length
      - (ratings.filter((value) => value === rating).length - 1) / 2) * 7;
    return `<button type="button" class="cmp-dot cmp-${slotOf(sides, i)}" style="--x:${pos(rating)}%;--dy:${offset}px" aria-label="${esc(`${sides[i].user}: ${half(rating)}${T.star}`)}"></button>`;
  }).join('');
  return `<span class="cmp-gap${ratings.length > 2 ? ' cmp-gap-stacked' : ''}"><span class="cmp-gap-track"><i aria-hidden="true" style="--lo:${pos(Math.min(...ratings))}%;--hi:${pos(Math.max(...ratings))}%"></i>${dots}</span></span>`;
}

// The film button and rating dots are siblings: asking about a rating does not open the film.
const gapRow = (film, ratings, sides, ctx) => `<div class="cmp-film-gap">${film}${ratingBar(ratings, sides, ctx)}</div>`;
const gapCard = (title, body) => card(title, 's12 cmp-gap-card', `${body}<div class="tip cmp-gap-tip" aria-hidden="true" hidden></div>`);

const LEFT_SHOWN = 4;

// Watch together (public/compare.js's watchTogether), on the two-member and group pages alike:
// eight posters labelled with whose watchlists hold them, every film behind Show all, and up to
// four films left out because one of you saw it. Without `watch`, the watchlists are still being
// looked up on TMDB.
export function watchCard(watch, sides, ctx) {
  const { T, esc, poster, reel, half, showAll, filmGroup } = ctx;
  const row = compareRow(ctx);
  const t = T.compare;
  if (!watch) return `<section class="card s12 cmp-watch"><h2 class="k">${esc(t.watch)}</h2><p class="sub" role="status">${esc(t.metadata)}</p></section>`;
  const name = (i) => memberName(sides[i].user, slotOf(sides, i), esc);
  const list = new Intl.ListFormat(T.locale, { type: 'conjunction' });
  const on = (members, draw = name) => t.watchOn(list.format(members.map(draw)), members.length > 1);
  const saw = (seenBy) => seenBy.map(({ member, rating }) => t.watchSaw(name(member), rating ? esc(half(rating) + T.star) : '')).join(' · ');
  const known = watch.counts.flatMap((count, i) => count == null ? [] : [{ count, i }]);
  const parts = [];
  if (known.length) {
    const films = watch.films.map((e) => e.film);
    parts.push(`<div class="mid num">${esc(t.watchNone(films.length))}</div>
      <p class="sub">${t.watchFrom(list.format(known.map(({ count, i }) => `${name(i)} ${esc(T.watchlist(count))}`)))}${watch.shared ? ` ${esc(t.watchShared(watch.shared))}` : ''}</p>`);
    if (films.length) {
      const r = reel(t.watch, films, watch.films.map((e) => on(e.on)));
      const labels = watch.films.map((e) => `<span class="cmp-wl">${e.on.map(name).join('')}</span>`);
      const accessible = watch.films.map((e) => on(e.on, (i) => sides[i].user));
      parts.push(`${compareShelf(poster)(films.slice(0, 8), labels, accessible, r, 'cmp-eight')}
        ${films.length > 8 ? showAll(films.length, { kicker: t.watch, title: t.watchNone(films.length), filmGroups: [filmGroup(films, r, { notes: labels.map((line) => ({ line })) })] }) : ''}`);
    } else if (watch.left.length) parts.push(`<p class="sub">${esc(t.watchAllSeen)}</p>`);
    if (watch.left.length) {
      const shown = watch.left.slice(0, LEFT_SHOWN);
      const lines = shown.map((e) => `${on(e.on)} · ${saw(e.seenBy)}`);
      const r = reel(t.watch, shown.map((e) => e.film), lines);
      parts.push(`<h3 class="k cmp-watch-left">${esc(t.watchLeft(watch.left.length))}</h3>
        <div class="cmp-left-rows">${shown.map((e, i) => row({ r, i, f: e.film, ratings: lines[i] })).join('')}</div>
        ${watch.left.length > LEFT_SHOWN ? `<p class="foot">${esc(t.watchMore(watch.left.length - LEFT_SHOWN))}</p>` : ''}`);
    }
    parts.push(`<p class="foot">${esc(t.watchFoot)}</p>`);
  }
  if (watch.missing.length) parts.push(`<p class="sub cmp-watch-missing">${t.watchMissing(list.format(watch.missing.map(name)), watch.missing.length)}</p>`);
  return `<section class="card s12 cmp-watch"><h2 class="k">${esc(t.watch)}</h2>${parts.join('')}</section>`;
}

export function compareView(model, sides, best, ctx) {
  const { T, esc, poster, photo, group, reel, half, r2, n } = ctx;
  const t = T.compare;
  const [a, b] = sides;
  const name = (i) => memberName(sides[i].user, slotOf(sides, i), esc);
  const pct = new Intl.NumberFormat(T.locale, { style: 'percent', maximumFractionDigits: 0 });
  const percent = (x) => x == null ? '–' : pct.format(x);
  const rating = (x) => esc(half(x) + T.star);
  const pairRatings = (values) => values.map((value, i) => `${name(i)} ${rating(value)}`).join(' · ');
  const slots = sides.map((_, i) => slotOf(sides, i));
  const pair = (values) => `<span class="cmp-values num">${values.map((value, i) => `<b class="cmp-${slots[i]}"><span class="sr">${esc(sides[i].user)}: </span>${value}</b>`).join('<span aria-hidden="true">·</span>')}</span>`;
  const empty = (text = t.empty) => `<p class="sub">${esc(text)}</p>`;
  const open = (g, key, title, kicker, person) => esc(group(`${key}:${g.person.id}`, {
    title, kicker, person, compared: sides.map((s, i) => ({ user: s.user, slot: slots[i], films: g.films[i] })),
  }));
  const art = ([a, b]) => a.tmdb ? a : b;
  const together = (pairs, title) => reel(title, pairs.map(({ films }) => art(films)), pairs.map(({ films }) => pairRatings(films.map((f) => f.rating))));
  const shelf = compareShelf(poster), row = compareRow(ctx);
  const togetherPosters = () => {
    const title = t.loved, items = model.loved;
    if (!items.length) return empty(t.noLoved);
    const r = together(items, title);
    const ratings = items.map(({ films }) => films.map((f) => f.rating));
    return shelf(items.map(({ films }) => art(films)), ratings.map((rs) => pair(rs.map(rating))), ratings.map((rs) => rs.map((v, i) => `${sides[i].user}: ${half(v)}${T.star}`).join(' · ')), r, 'cmp-ten');
  };
  const disagreements = () => {
    if (!model.disagreements.length) return empty(t.noGaps);
    const r = together(model.disagreements, t.gaps);
    return model.disagreements.map(({ films }, i) => {
      const ratings = films.map((f) => f.rating);
      return gapRow(row({ r, i, f: art(films), ratings: pairRatings(ratings) }), ratings, sides, ctx);
    }).join('');
  };
  // A person's row: photo, name and, for a director, both members' films seen and averages. The
  // director map's tip shows a director the same way.
  const person = (g, directors) => `${photo(g.person)}<span class="cmp-who">${esc(g.person.name)}${directors ? `<small>${pair(g.counts.map(n))} ${esc(t.filmsSeen)}</small>` : ''}</span>${pair(directors ? g.averages.map((x) => esc(r2(x) + T.star)) : g.counts.map(n))}`;
  const personRows = (rows, key, kicker, directors) => `<div class="cmp-rows">${rows.map((g) => `<button type="button" class="cmp-row cmp-person" data-g="${open(g, key, g.person.name, kicker, g.person)}" aria-haspopup="dialog">${person(g, directors)}</button>`).join('')}</div>`;
  const averages = [a.stats.avgRating, b.stats.avgRating];
  const plot = ({ x, y, corner, ticks, points }) => {
    // Each point names its director (data-d, its place in model.directors) for the tip.
    const dots = (lit) => points.flatMap(({ x, y, selected }, d) => selected === lit ? [`<circle cx="${x}" cy="${y}" r="${lit ? 0.015 : 0.011}" data-d="${d}"${lit ? ' class="cmp-map-lit" stroke-width="0.004"' : ''}/>`] : []).join('');
    const corners = [t.mapLoves(b.user), t.mapBothLove, t.mapBothDislike, t.mapLoves(a.user)];
    return `<div class="cmp-map-frame" role="img" aria-label="${esc(t.mapAxes(a.user, b.user))}">
      <span class="cmp-map-y-name">↑ ${esc(t.mapAverage(b.user))}</span>
      <div class="cmp-map-y-ticks">${ticks.map(({ value, y }) => `<span style="top:${y * 100}%">${rating(value)}</span>`).join('')}</div>
      <div class="cmp-map-plot">
        <svg viewBox="0 0 1 1" aria-hidden="true">
          <rect x="${corner.x}" y="${corner.y}" width="${corner.width}" height="${corner.height}"/>
          <path d="M ${x} 0 V 1 M 0 ${y} H 1" vector-effect="non-scaling-stroke"/>
          ${dots(false)}${dots(true)}
        </svg>
        <div class="cmp-map-corners">${corners.map((label) => `<span>${esc(label)}</span>`).join('')}</div>
        <div class="tip cmp-person cmp-map-tip" hidden></div>
      </div>
      <div class="cmp-map-x-ticks">${ticks.map(({ value, x }) => `<span style="left:${x * 100}%">${rating(value)}</span>`).join('')}</div>
      <span class="cmp-map-x-name">${esc(t.mapAverage(a.user))} →</span>
    </div>`;
  };
  const directorResult = () => {
    const { rows, map } = directorPlot(model.directors, averages, best);
    const label = best[0] === best[1] ? esc(best[0] ? t.bothLove : t.bothDislike) : t.split(name(best[0] ? 0 : 1), name(best[0] ? 1 : 0));
    return {
      plot: map ? plot(map) : '',
      rows: `<h3 class="cmp-director-title">${label}</h3>${rows.length ? personRows(rows, 'director', T.directors, true) : empty(t.noDirectors)}`,
    };
  };
  const directors = () => {
    const result = directorResult();
    return `<div class="cmp-map-layout"><div class="cmp-map-drawing" ${result.plot ? '' : 'hidden'}>${result.plot}</div>
      <div>${sides.map((s, i) => `<div class="cmp-toggle">${name(i)}${segmented([true, false].map((value) => ({ label: value ? T.bestRatedP : T.lowRatedP, pressed: value === best[i], attrs: { 'data-cmp-side': i, 'data-cmp-best': value } })), { role: 'group', 'aria-label': s.user })}</div>`).join('')}
      <div class="cmp-directors" aria-live="polite">${result.rows}</div>
      ${result.plot ? `<p class="cmp-map-note">${esc(t.mapNote(model.directors.length, ...averages.map((avg) => r2(avg) + T.star)))}</p>` : ''}</div></div>`;
  };
  const genres = () => model.genres.length ? `<div class="cmp-rows">${model.genres.map((g) => {
    const genre = T.genreNames[g.person.id] || String(g.person.id);
    return `<button type="button" class="cmp-row cmp-genre" data-g="${open(g, 'genre', genre, t.genres)}" aria-haspopup="dialog"><span>${esc(genre)}</span><span class="cmp-bars" aria-hidden="true">${g.shares.map((share, i) => `<i class="cmp-${slots[i]}" style="width:${share * 100}%"></i>`).join('')}</span>${pair(g.shares.map(percent))}</button>`;
  }).join('')}</div>` : empty();
  const recommend = (from) => {
    const target = 1 - from, items = model.recommendations[from];
    const title = t.forMember(sides[target].user);
    const r = reel(title, items, items.map((f) => `${name(from)} ${rating(f.rating)}`));
    return card(t.forMember(name(target)), 's12', items.length ? `<p class="sub">${t.unseen(name(from), name(target))}</p>${shelf(items, items.map((f) => `<b class="cmp-${slots[from]}">${rating(f.rating)}</b>`), items.map((f) => `${sides[from].user}: ${half(f.rating)}${T.star}`), r, 'cmp-eight')}` : empty(t.noPicks));
  };
  const [common, commonLabel] = t.common(model.common);
  const summary = `<div class="cmp-summary">${model.taste != null ? `<div><div class="cmp-taste num">${percent(model.taste)}</div><p class="sub">${esc(t.ratedLine(model.rated, r2(model.gap)))}</p></div>` : ''}
    <div class="kv"><div><b class="num">${esc(common)}</b>${esc(commonLabel)}</div><div><b class="num">${percent(model.close)}</b>${esc(t.close)}</div><div><span class="num cmp-share">${pair(model.shares.map(percent))}</span>${t.shareOf(name(0), name(1))}</div></div></div>`;
  return {
    directorResult,
    directorTip: (d) => model.directors[d] ? person(model.directors[d], true) : '',
    cards: () => [card(esc(model.taste == null ? t.overlap : t.taste), 's12', summary), watchCard(model.watch, sides, ctx), ctx.persona || '', card(esc(t.loved), 's12', togetherPosters()),
      gapCard(esc(t.gaps), disagreements()), card(esc(t.directorMap), 's12', directors()), card(esc(t.genres), 's6', genres()),
      card(esc(t.actors), 's6', model.actors.length ? personRows(model.actors, 'actor', t.actors) : empty()), recommend(0), recommend(1)].join(''),
  };
}

// Compare point tips share one interaction. The hit area is a plot or rating track; the tip can
// use the full width of its card when the track is narrow. .on is shown and .pin is kept on tap.
const HIT_AREA = '.cmp-map-plot, .cmp-gap';
const TIP_BOX = '.cmp-map-plot, .cmp-gap-card';
const POINT = ':is(circle[data-d], .cmp-gap button.cmp-dot)';
const REACH = { mouse: 12, touch: 24 };
const tipBox = (hit) => hit?.closest(TIP_BOX);
const kept = (box) => box.querySelector(`${POINT}.pin`);

function nearest(hit, e, reach) {
  let found = null, best = reach;
  for (const point of hit.querySelectorAll(POINT)) {
    const r = point.getBoundingClientRect();
    const away = Math.hypot(r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY) - r.width / 2;
    if (away <= best) { found = point; best = away; }
  }
  return found;
}

function showPoint(box, point, directorTip) {
  const tip = box.querySelector('.tip');
  if (point && point.classList.contains('on') && !tip.hidden) return;
  box.querySelector(`${POINT}.on`)?.classList.remove('on');
  if (!point) { tip.hidden = true; return; }
  point.classList.add('on');
  if (point.dataset.d != null) tip.innerHTML = directorTip(+point.dataset.d);
  else tip.textContent = point.getAttribute('aria-label');
  tip.hidden = false;
  const bounds = box.getBoundingClientRect(), r = point.getBoundingClientRect();
  const x = r.left + r.width / 2 - bounds.left;
  placeTip(tip, bounds.width, x, r.top - bounds.top - 6, r.bottom - bounds.top + 6);
  // On narrow screens the tip can reach into the film's text column. Clear the row's text.
  const label = point.closest('.cmp-film-gap')?.querySelector('.cmp-rating-line').parentElement;
  if (label) {
    const text = label.getBoundingClientRect(), shown = tip.getBoundingClientRect();
    if (shown.left < text.right && shown.top < text.bottom && shown.bottom > text.top) {
      placeTip(tip, bounds.width, x, text.top - bounds.top - 4, text.bottom - bounds.top + 4);
    }
  }
}

export function wireCompareTips(root, directorTip) {
  root.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const hit = e.target.closest(HIT_AREA), box = tipBox(hit);
    if (box) showPoint(box, nearest(hit, e, REACH.mouse) || kept(box), directorTip);
  });
  root.addEventListener('pointerout', (e) => {
    const hit = e.target.closest(HIT_AREA), box = tipBox(hit);
    if (box && !hit.contains(e.relatedTarget)) showPoint(box, kept(box), directorTip);
  });
  root.addEventListener('click', (e) => {
    const hit = e.target.closest(HIT_AREA), box = tipBox(hit);
    if (!box) return;
    const point = e.detail === 0 && e.target.matches(POINT) ? e.target
      : nearest(hit, e, e.pointerType === 'mouse' ? REACH.mouse : REACH.touch);
    const was = kept(box), keep = point && point !== was ? point : null;
    was?.classList.remove('pin');
    keep?.classList.add('pin');
    showPoint(box, keep, directorTip);
  });
  root.addEventListener('focusin', (e) => {
    if (e.target.matches(`${POINT}:focus-visible`)) showPoint(tipBox(e.target), e.target, directorTip);
  });
  root.addEventListener('focusout', (e) => {
    if (!e.target.matches(POINT)) return;
    const box = tipBox(e.target);
    showPoint(box, kept(box), directorTip);
  });
}

if (typeof document !== 'undefined') {
  const release = (stay, all = false) => {
    for (const box of document.querySelectorAll(TIP_BOX)) {
      const point = kept(box);
      if (box === stay || (!point && !all)) continue;
      point?.classList.remove('pin');
      showPoint(box, null);
    }
  };
  document.addEventListener('pointerdown', (e) => release(tipBox(e.target.closest?.(HIT_AREA))));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') release(null, true); });
}

export function groupCompareView(model, sides, ctx) {
  const { T, esc, poster, reel, half, r2, rankingCard } = ctx;
  const t = T.compare;
  const name = (i) => memberName(sides[i].user, slotOf(sides, i), esc);
  const percent = new Intl.NumberFormat(T.locale, { style: 'percent', maximumFractionDigits: 0 });
  const stars = (value) => esc(half(value) + T.star);
  const average = (value) => esc(r2(value) + T.star);
  // A most watched film leaves out the members who did not watch it (no copy, so no rating).
  const art = ({ films }) => films.find((f) => f?.tmdb?.poster) || films.find((f) => f?.tmdb) || films.find(Boolean);
  const empty = () => `<p class="sub">${esc(t.noGroupRatings)}</p>`;
  const details = (ratings, films) => ratings.flatMap((rating, i) => films && !films[i] ? [] : [`${name(i)}${rating == null ? '' : ` ${stars(rating)}`}`]).join(' · ');
  const drawShelf = compareShelf(poster), row = compareRow(ctx);
  const shelf = (items, title, label, describe) => {
    if (!items.length) return empty();
    const films = items.map(art);
    const r = reel(title, films, items.map(({ ratings, films: copies }) => details(ratings, copies)));
    return drawShelf(films, items.map((item) => `<b class="num">${label(item)}</b>`), items.map(describe), r, 'cmp-eight');
  };
  const pairList = `<ul class="cmp-pairs">${model.pairs.map(({ members: [a, b], rated, taste }) => `<li><span>${name(a)} <span class="muted">${esc(t.and)}</span> ${name(b)}</span><strong class="num">${taste == null ? esc(t.noScore) : esc(percent.format(taste))}</strong><small>${esc(t.coRatings(rated))}</small></li>`).join('')}</ul>`;
  const outliers = () => {
    if (!model.odd.length) return `<p class="sub">${esc(t.noOdd)}</p>`;
    const r = reel(t.odd, model.odd.map(art), model.odd.map(({ ratings }) => details(ratings)));
    return model.odd.map((item, i) => {
      const { ratings, odd, gap } = item;
      const rest = ratings[odd] + (ratings[odd] > item.average ? -gap : gap);
      return gapRow(row({
        r, i, f: art(item), ratings: `${name(odd)} ${stars(ratings[odd])} · ${esc(t.rest)} ${average(rest)}`,
        more: `<span class="sr">${ratings.map((rating, i) => `${esc(sides[i].user)}: ${stars(rating)}`).join(' · ')}</span>`,
      }), ratings, sides, ctx);
    }).join('');
  };
  return {
    cards: () => [card(esc(t.taste), 's12', pairList), watchCard(model.watch, sides, ctx), ctx.persona || '',
      card(esc(t.allSame), 's12', shelf(model.same, t.allSame, ({ average }) => stars(average), ({ average }) => half(average) + T.star)),
      gapCard(esc(t.odd), outliers()),
      // The group's films, sorted as a member's ranking cards are, with the same control.
      rankingCard({ title: t.groupFilms, width: 's12', panes: [
        shelf(model.most, `${t.groupFilms} · ${T.sorts[0]}`, ({ watches }) => esc(T.times(watches)), ({ watches }) => T.times(watches)),
        ...[model.best, model.lowest].map((items, i) => shelf(items, `${t.groupFilms} · ${T.sorts[i + 1]}`,
          ({ average: value }) => average(value), ({ average }) => `${r2(average)}${T.star} · ${t.groupAverage}`)),
      ] }),
    ].join(''),
  };
}
