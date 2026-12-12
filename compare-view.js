import { directorPlot } from './compare.js';

// `slot` is the member's place in the comparison link: their colour stays the same when members
// without a .zip are left out of the results (`side.slot`).
export const memberName = (user, slot, esc) => `<span class="cmp-name"><i class="cmp-dot cmp-${slot}" aria-hidden="true"></i><span>${esc(user)}</span></span>`;
export const slotOf = (sides, i) => sides[i].slot ?? i;
const card = (title, width, body) => `<section class="card ${width}"><h2 class="k">${title}</h2>${body}</section>`;

export const posterShelf = (films, classes, draw) => `<div class="${classes}">${films.map(draw).join('')}</div>`;
const compareShelf = (poster) => (films, labels, accessible, reel, size) => posterShelf(films, `cmp-posters ${size}`,
  (f, i) => poster(f, reel, i, { label: `${f.name} · ${accessible[i]}`, caption: labels[i] }));

function ratingBar(ratings, slots, stack = false) {
  const pos = (rating) => (rating - 0.5) / 4.5 * 100;
  const dots = ratings.map((rating, i) => {
    // Equal ratings share a position on the scale; separate their dots vertically.
    const offset = stack ? (ratings.slice(0, i).filter((value) => value === rating).length
      - (ratings.filter((value) => value === rating).length - 1) / 2) * 7 : 0;
    return `<b class="cmp-dot cmp-${slots[i]}" style="--x:${pos(rating)}%${stack ? `;--dy:${offset}px` : ''}"></b>`;
  }).join('');
  return `<span class="cmp-gap" aria-hidden="true"><i style="--lo:${pos(Math.min(...ratings))}%;--hi:${pos(Math.max(...ratings))}%"></i>${dots}</span>`;
}

const LEFT_SHOWN = 4;

// Watch together (public/compare.js's watchTogether), on the two-member and group pages alike:
// eight posters labelled with whose watchlists hold them, every film behind Show all, and up to
// four films left out because one of you saw it. Without `watch`, the watchlists are still being
// looked up on TMDB.
export function watchCard(watch, sides, { T, esc, film, poster, reel, half, showAll, filmGroup }) {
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
        <div class="cmp-left-rows">${shown.map((e, i) => `<button type="button" class="cmp-row cmp-film" data-r="${r}" data-i="${i}" aria-haspopup="dialog">${poster(e.film)}<span>${film(e.film)}<small class="cmp-rating-line">${lines[i]}</small></span></button>`).join('')}</div>
        ${watch.left.length > LEFT_SHOWN ? `<p class="foot">${esc(t.watchMore(watch.left.length - LEFT_SHOWN))}</p>` : ''}`);
    }
    parts.push(`<p class="foot">${esc(t.watchFoot)}</p>`);
  }
  if (watch.missing.length) parts.push(`<p class="sub cmp-watch-missing">${t.watchMissing(list.format(watch.missing.map(name)), watch.missing.length)}</p>`);
  return `<section class="card s12 cmp-watch"><h2 class="k">${esc(t.watch)}</h2>${parts.join('')}</section>`;
}

export function compareView(model, sides, best, ctx) {
  const { T, esc, film, poster, photo, group, reel, half, r2, n } = ctx;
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
  const shelf = compareShelf(poster);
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
    return `<div class="cmp-rows">${model.disagreements.map(({ films }, i) => `<button type="button" class="cmp-row cmp-film" data-r="${r}" data-i="${i}" aria-haspopup="dialog">${poster(art(films))}<span>${film(art(films))}<small class="cmp-rating-line">${pairRatings(films.map((f) => f.rating))}</small></span>${ratingBar(films.map((f) => f.rating), slots)}</button>`).join('')}</div>`;
  };
  const personRows = (rows, key, kicker, directors) => `<div class="cmp-rows">${rows.map((g) => `<button type="button" class="cmp-row cmp-person" data-g="${open(g, key, g.person.name, kicker, g.person)}" aria-haspopup="dialog">${photo(g.person)}<span>${esc(g.person.name)}${directors ? `<small>${pair(g.counts.map(n))} ${esc(t.filmsSeen)}</small>` : ''}</span>${pair(directors ? g.averages.map((x) => esc(r2(x) + T.star)) : g.counts.map(n))}</button>`).join('')}</div>`;
  const averages = [a.stats.avgRating, b.stats.avgRating];
  const plot = ({ x, y, corner, ticks, points }) => {
    const dots = (lit) => points.filter((p) => p.selected === lit).map(({ g, x, y }) => `<circle cx="${x}" cy="${y}" r="${lit ? 0.015 : 0.011}"${lit ? ' class="cmp-map-lit" stroke-width="0.004"' : ''}><title>${esc(g.person.name)} · ${sides.map((s, i) => `${esc(s.user)}: ${esc(r2(g.averages[i]) + T.star)}`).join(' · ')}</title></circle>`).join('');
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
      <div>${sides.map((s, i) => `<div class="cmp-toggle">${name(i)}<div class="mini" role="group" aria-label="${esc(s.user)}">${[true, false].map((value) => `<button type="button" data-cmp-side="${i}" data-cmp-best="${value}" aria-pressed="${value === best[i]}">${esc(value ? T.bestRatedP : T.lowRatedP)}</button>`).join('')}</div></div>`).join('')}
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
    cards: () => [card(esc(model.taste == null ? t.overlap : t.taste), 's12', summary), watchCard(model.watch, sides, ctx), ctx.persona || '', card(esc(t.loved), 's12', togetherPosters()),
      card(esc(t.gaps), 's12', disagreements()), card(esc(t.directorMap), 's12', directors()), card(esc(t.genres), 's6', genres()),
      card(esc(t.actors), 's6', model.actors.length ? personRows(model.actors, 'actor', t.actors) : empty()), recommend(0), recommend(1)].join(''),
  };
}

export function groupCompareView(model, sides, ctx) {
  const { T, esc, film, poster, reel, half, r2 } = ctx;
  const t = T.compare;
  const name = (i) => memberName(sides[i].user, slotOf(sides, i), esc);
  const percent = new Intl.NumberFormat(T.locale, { style: 'percent', maximumFractionDigits: 0 });
  const stars = (value) => esc(half(value) + T.star);
  const average = (value) => esc(r2(value) + T.star);
  const art = ({ films }) => films.find((f) => f.tmdb?.poster) || films.find((f) => f.tmdb) || films[0];
  const empty = () => `<p class="sub">${esc(t.noGroupRatings)}</p>`;
  const details = (ratings) => ratings.map((rating, i) => `${name(i)} ${stars(rating)}`).join(' · ');
  const drawShelf = compareShelf(poster);
  const shelf = (items, title, label, describe) => {
    if (!items.length) return empty();
    const films = items.map(art);
    const r = reel(title, films, items.map(({ ratings }) => details(ratings)));
    return drawShelf(films, items.map((item) => `<b class="num">${label(item)}</b>`), items.map(describe), r, 'cmp-eight');
  };
  const pairList = `<ul class="cmp-pairs">${model.pairs.map(({ members: [a, b], rated, taste }) => `<li><span>${name(a)} <span class="muted">${esc(t.and)}</span> ${name(b)}</span><strong class="num">${taste == null ? esc(t.noScore) : esc(percent.format(taste))}</strong><small>${esc(t.coRatings(rated))}</small></li>`).join('')}</ul>`;
  const outliers = () => {
    if (!model.odd.length) return `<p class="sub">${esc(t.noOdd)}</p>`;
    const r = reel(t.odd, model.odd.map(art), model.odd.map(({ ratings }) => details(ratings)));
    return model.odd.map((item, i) => {
      const { ratings, odd, gap } = item;
      const rest = ratings[odd] + (ratings[odd] > item.average ? -gap : gap);
      return `<button type="button" class="cmp-row cmp-film cmp-odd" data-r="${r}" data-i="${i}" aria-haspopup="dialog">${poster(art(item))}<span>${film(art(item))}<small class="cmp-rating-line">${name(odd)} ${stars(ratings[odd])} · ${esc(t.rest)} ${average(rest)}</small><span class="sr">${ratings.map((rating, i) => `${esc(sides[i].user)}: ${stars(rating)}`).join(' · ')}</span></span>${ratingBar(ratings, sides.map((_, i) => slotOf(sides, i)), true)}</button>`;
    }).join('');
  };
  return {
    cards: () => [card(esc(t.taste), 's12', pairList), watchCard(model.watch, sides, ctx), ctx.persona || '',
      card(esc(t.allSame), 's12', shelf(model.same, t.allSame, ({ average }) => stars(average), ({ average }) => half(average) + T.star)),
      card(esc(t.odd), 's12', outliers()),
      card(esc(t.groupLowest), 's12', shelf(model.lowest, t.groupLowest, ({ average: value }) => average(value), ({ average }) => `${r2(average)}${T.star} · ${t.groupAverage}`)),
    ].join(''),
  };
}
