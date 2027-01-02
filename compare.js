const FAVORITE = 4.5;
const MIN_TASTE = 10;
const MIN_DIRECTOR_RATINGS = 2;

// TMDB reuses numeric ids across films and series. An RSS id works even without a metadata record.
export function filmIdentity(film) {
  const ref = film.ref || film.tmdb;
  return ref?.id && ref.type ? `${ref.type}:${ref.id}` : null;
}

const titleKey = (film) => `${String(film.name || '').trim().toLowerCase()}\u0000${String(film.year || '').trim()}`;

// Films found again by identity: where both sides carry a TMDB id, the ids decide, so two films
// sharing a title and year stay apart; title and year match only where one side has no id yet,
// and only when they name one film.
export function filmIndex() {
  const byId = new Map(), byTitle = new Map();
  return {
    add(film, value = film) {
      const id = filmIdentity(film), k = titleKey(film);
      if (id && !byId.has(id)) byId.set(id, value);
      if (!byTitle.has(k)) byTitle.set(k, []);
      byTitle.get(k).push({ id, value });
    },
    get(film) {
      const id = filmIdentity(film);
      return id ? byId.get(id) : undefined;
    },
    find(film) {
      const id = filmIdentity(film);
      if (id && byId.has(id)) return byId.get(id);
      // Entries of one title and year name one film while they carry at most one TMDB id (diary
      // rewatches); a film with an id of its own meets only a title no id claims.
      const all = byTitle.get(titleKey(film)) || [];
      const ids = new Set(all.map((e) => e.id).filter(Boolean));
      if (ids.size > (id ? 0 : 1)) return undefined;
      return (all.find((e) => e.id) || all[0])?.value;
    },
  };
}

const rated = (film) => Number.isFinite(film.rating) && film.rating > 0;
const mean = (xs) => xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : null;

// The films in several members' lists, each film once: `film` is a copy with a poster where any
// has one, and `logged[i]` member i's own copy (their rating), or null when they have not logged
// it. Films logged by more members come first, then the best rated on average, the newest and by
// title. The lists are a comparison's (compareMembers), whose films all carry a TMDB id.
export function filmsTogether(lists) {
  const index = filmIndex(), entries = [];
  lists.forEach((films, member) => {
    for (const film of films) {
      let entry = index.get(film);
      if (!entry) {
        entries.push(entry = { film, logged: lists.map(() => null) });
        index.add(film, entry);
      } else if (!entry.film.tmdb?.poster && film.tmdb?.poster) entry.film = film;
      entry.logged[member] ??= film;
    }
  });
  const seen = (e) => e.logged.filter(Boolean).length;
  const average = (e) => mean(e.logged.filter((f) => f && rated(f)).map((f) => f.rating)) ?? 0;
  return entries.sort((a, b) => seen(b) - seen(a) || average(b) - average(a)
    || (b.film.year || 0) - (a.film.year || 0) || String(a.film.name).localeCompare(String(b.film.name)));
}

const byId = (films) => {
  const ids = new Map();
  for (const film of films) {
    const id = filmIdentity(film);
    if (!id) continue;
    const other = ids.get(id);
    if (!other || (!rated(other) && rated(film))) ids.set(id, film);
  }
  return ids;
};

function credits(films, key) {
  const groups = new Map();
  for (const f of films) {
    const keys = new Map((f.tmdb?.[key] || []).map((p) => typeof p === 'number' ? [p, { id: p }] : [p.id, p]));
    for (const [id, person] of keys) {
      if (!groups.has(id)) groups.set(id, { person, films: [], ratings: [] });
      const g = groups.get(id);
      g.films.push(f);
      if (rated(f)) g.ratings.push(f.rating);
    }
  }
  return groups;
}

function pairCredits(members, key, shared = true) {
  const [a, b] = members.map((films) => credits(films.values(), key));
  const ids = shared ? [...a.keys()].filter((id) => b.has(id)) : new Set([...a.keys(), ...b.keys()]);
  return Array.from(ids, (id) => {
    const groups = [a.get(id), b.get(id)];
    return {
      person: (groups.find((g) => g?.person.photo) || groups.find(Boolean)).person,
      films: groups.map((g) => g?.films || []),
      counts: groups.map((g) => g?.films.length || 0),
      rated: groups.map((g) => g?.ratings.length || 0),
      averages: groups.map((g) => mean(g?.ratings || [])),
    };
  });
}

function pairRatings(a, b) {
  const common = [...a].filter(([id]) => b.has(id)).map(([id, f]) => [f, b.get(id)]);
  const pairs = common.filter((pair) => pair.every(rated)).map((films) => ({ films, gap: Math.abs(films[0].rating - films[1].rating) }));
  const gap = mean(pairs.map((pair) => pair.gap));
  return { common: common.length, pairs, gap, taste: pairs.length >= MIN_TASTE ? Math.max(0, 1 - gap / 2.5) : null };
}

const limited = (sides) => sides.some((s) => s.films.some((f) => !f.tmdb));

export function compareMembers(sides) {
  const members = sides.map((s) => byId(s.films));
  const totals = sides.map((s) => s.films.length);
  const [a, b] = members;
  const { common, pairs, gap, taste } = pairRatings(a, b);
  const liked = (a, b) => [...a].filter(([id, f]) => f.rating >= FAVORITE && !b.has(id))
    .map(([, f]) => f).sort((a, b) => b.rating - a.rating).slice(0, 8);
  const sum = (xs) => xs[0] + xs[1];
  return {
    common,
    rated: pairs.length,
    gap,
    taste,
    close: pairs.length ? pairs.filter((pair) => pair.gap <= 0.5).length / pairs.length : null,
    shares: totals.map((total) => total ? common / total : 0),
    loved: pairs.filter(({ films }) => films.every((f) => f.rating >= FAVORITE))
      .sort((a, b) => sum(b.films.map((f) => f.rating)) - sum(a.films.map((f) => f.rating))).slice(0, 10),
    disagreements: pairs.filter(({ gap }) => gap > 0).sort((a, b) => b.gap - a.gap).slice(0, 6),
    directors: pairCredits(members, 'directors').filter((g) => g.rated.every((n) => n >= MIN_DIRECTOR_RATINGS)),
    genres: pairCredits(members, 'genres', false).map((g) => ({ ...g, shares: g.counts.map((n, i) => totals[i] ? n / totals[i] : 0) }))
      .sort((a, b) => sum(b.shares) - sum(a.shares)).slice(0, 6),
    actors: pairCredits(members, 'cast').sort((a, b) => sum(b.counts) - sum(a.counts)).slice(0, 6),
    recommendations: [liked(a, b), liked(b, a)],
    limited: limited(sides),
  };
}

export function compareGroup(sides) {
  const members = sides.map((s) => byId(s.films));
  const pairs = [];
  for (let a = 0; a < members.length; a++) {
    for (let b = a + 1; b < members.length; b++) {
      const { pairs: coRated, taste } = pairRatings(members[a], members[b]);
      pairs.push({ members: [a, b], rated: coRated.length, taste });
    }
  }
  pairs.sort((a, b) => (b.taste ?? -1) - (a.taste ?? -1));

  const together = [];
  for (const id of members[0].keys()) {
    const films = members.map((m) => m.get(id));
    if (!films.every((f) => f && rated(f))) continue;
    const ratings = films.map((f) => f.rating);
    const total = ratings.reduce((sum, rating) => sum + rating, 0);
    const average = total / ratings.length;
    // Compare scaled distances before dividing so a rounding error cannot break a tie.
    const deviations = ratings.map((rating) => Math.abs(rating * ratings.length - total));
    const farthest = Math.max(...deviations);
    const odd = deviations.filter((value) => value === farthest).length === 1 ? deviations.indexOf(farthest) : null;
    const gap = odd == null ? 0 : farthest / (ratings.length - 1);
    together.push({ films, ratings, average, odd, gap, unanimous: ratings.every((r) => r === ratings[0]) });
  }
  return {
    pairs,
    same: together.filter((row) => row.unanimous).sort((a, b) => b.average - a.average).slice(0, 8),
    odd: together.filter((row) => row.odd != null).sort((a, b) => b.gap - a.gap).slice(0, 6),
    // The group's films card sorts three ways, as a member's ranking cards do: most watched (any
    // film a member watched), best and lowest rated (films everyone rated, by their average).
    most: mostWatched(sides, members).slice(0, 8),
    best: together.slice().sort((a, b) => b.average - a.average).slice(0, 8),
    lowest: together.slice().sort((a, b) => a.average - b.average).slice(0, 8),
    limited: limited(sides),
  };
}

// The films any member watched, with each member's copy (`films`, undefined for a member who did
// not watch it) and rating (`ratings`, null when unrated). The group's watches of a film count each
// member's rewatches (s.rewatched): more watches first, then more of you, then the higher average
// of the ratings given.
function mostWatched(sides, members) {
  const times = sides.map((s) => new Map((s.rewatched || []).map(({ film, n }) => [film, n])));
  const ids = new Set(members.flatMap((m) => [...m.keys()]));
  return Array.from(ids, (id) => {
    const films = members.map((m) => m.get(id));
    const ratings = films.map((f) => f && rated(f) ? f.rating : null);
    return {
      films, ratings,
      watchers: films.filter(Boolean).length,
      watches: films.reduce((sum, f, i) => f ? sum + (times[i].get(f) || 1) : sum, 0),
      average: mean(ratings.filter((r) => r != null)),
    };
  }).sort((a, b) => b.watches - a.watches || b.watchers - a.watchers || (b.average ?? 0) - (a.average ?? 0));
}

export function directorRows(directors, averages, best) {
  const score = ({ averages: [a, b] }) => (best[0] ? a : -a) + (best[1] ? b : -b);
  return directors.filter((g) => g.averages.every((avg, i) => averages[i] != null && (best[i] ? avg > averages[i] : avg < averages[i])))
    .sort((a, b) => score(b) - score(a)).slice(0, 5);
}

const across = (rating) => (rating - 0.5) / 4.5;
const up = (rating) => 1 - across(rating);

export function directorPlot(directors, averages, best) {
  const rows = directorRows(directors, averages, best);
  if (averages.some((avg) => avg == null)) return { rows, map: null };
  const [a, b] = averages;
  const [x, y] = [across(a), up(b)];
  const [right, top] = best;
  const selected = new Set(rows);
  return {
    rows,
    map: {
      x, y,
      corner: { x: right ? x : 0, y: top ? 0 : y, width: right ? 1 - x : x, height: top ? y : 1 - y },
      ticks: [1, 2, 3, 4, 5].map((value) => ({ value, x: across(value), y: up(value) })),
      points: directors.map((g) => ({ g, x: across(g.averages[0]), y: up(g.averages[1]), selected: selected.has(g) })),
    },
  };
}

const vote = (film) => film.tmdb?.vote ?? -1;

// Watch together: the films on any member's watchlist (s.wanted) that no member has seen, the ones
// on more watchlists first, then by TMDB's average rating; and the films left out because a member
// saw them, with who did and their rating. A member whose history holds no watchlist films (one
// kept or shared before watchlists were) is named in `missing`; their watched films still count.
export function watchTogether(sides) {
  // A member's rated entry of a film answers before an unrated one.
  const seen = sides.map((s) => {
    const index = filmIndex();
    for (const f of [...s.films].sort((a, b) => rated(b) - rated(a))) index.add(f);
    return index;
  });
  // Each merged film keeps every member's copy of it (`aliases`): one may carry the poster, another
  // the title a member's history knows it by. Films with a TMDB id are grouped first, by id alone,
  // so a film without one cannot join two different ids into one entry.
  const wanted = filmIndex(), merged = [];
  const rows = sides.flatMap((s, member) => (s.wanted || []).map((film) => ({ film, member })));
  for (const { film, member } of [...rows.filter((r) => filmIdentity(r.film)), ...rows.filter((r) => !filmIdentity(r.film))]) {
    let entry = filmIdentity(film) ? wanted.get(film) : wanted.find(film);
    if (!entry) merged.push(entry = { film, on: [], aliases: [] });
    else if (!entry.film.tmdb?.poster && film.tmdb?.poster) entry.film = film;
    if (!entry.on.includes(member)) entry.on.push(member);
    entry.aliases.push(film);
    wanted.add(film, entry);
  }
  // Every alias is looked up under the merged film's TMDB id, when any alias has one, so a title
  // alias cannot match a film another member saw under a different id. A member who saw the film
  // under its id answers before a title match.
  const seenIn = (index, aliases) => {
    const known = aliases.find(filmIdentity), ref = known && (known.ref || known.tmdb);
    const lookups = ref ? aliases.map((a) => ({ name: a.name, year: a.year, ref })) : aliases;
    return lookups.map((a) => index.get(a)).find(Boolean) || lookups.map((a) => index.find(a)).find(Boolean);
  };
  const entries = merged.map(({ aliases, ...entry }) => {
    const seenBy = seen.flatMap((index, member) => {
      const f = seenIn(index, aliases);
      return f ? [{ member, rating: rated(f) ? f.rating : null }] : [];
    });
    return { ...entry, on: entry.on.sort((a, b) => a - b), seenBy };
  }).sort((a, b) => b.on.length - a.on.length || vote(b.film) - vote(a.film) || String(a.film.name).localeCompare(String(b.film.name)));
  const films = entries.filter((e) => !e.seenBy.length);
  return {
    counts: sides.map((s) => s.wanted ? s.wanted.length : null),
    missing: sides.flatMap((s, i) => s.wanted ? [] : [i]),
    films,
    shared: films.filter((e) => e.on.length > 1).length,
    left: entries.filter((e) => e.seenBy.length),
  };
}
