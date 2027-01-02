// Stats that need TMDB (people, genres, runtimes, TMDB average) and Wikidata (directors' countries).
// Pure functions: each film carries its export fields and, when found, a `tmdb` record from the relay.
import { byRated, rankByRating } from './rated-ranking.js';

const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const byName = (a, b) => String(a.name ?? a.id).localeCompare(String(b.name ?? b.id));

// gapVotes: the TMDB votes a film needs for its average to count against a member's rating.
// nicheVotes: fewer TMDB votes than this make a film little known (Most niche films).
export const MIN = { people: 2, gapVotes: 50, nicheVotes: 50, shortMinutes: 40 };

// Groups films under each key `keys(film)` gives (people, genres, countries), counting each film once per key.
function group(films, keys) {
  const m = new Map();
  for (const f of films) {
    const seen = new Set();
    for (const k of keys(f)) {
      if (k == null || seen.has(k.id)) continue;
      seen.add(k.id);
      if (!m.has(k.id)) m.set(k.id, { ...k, n: 0, r: [], films: [] });
      const g = m.get(k.id);
      if (!g.photo && k.photo) g.photo = k.photo;
      if (g.popularity == null && k.popularity != null) g.popularity = k.popularity;
      g.n++;
      g.films.push(f);
      if (f.rating) g.r.push(f.rating);
    }
  }
  return [...m.values()].map(({ r, ...g }) => ({ ...g, rated: r.length, avg: avg(r) }));
}

const most = (rows, min = 1) => rows.filter((r) => r.n >= min).sort((a, b) => b.n - a.n || (b.avg ?? 0) - (a.avg ?? 0) || byName(a, b));
const rankings = (rows, min, tie = (a, b) => byRated(a, b) || byName(a, b)) => ({ most: most(rows, min), ...rankByRating(rows, tie) });
// Actors and directors tied on average: the one with more films watched first, then the most famous
// on TMDB (its popularity), then by name.
const byWatched = (a, b) => b.n - a.n || (b.popularity ?? 0) - (a.popularity ?? 0) || byName(a, b);

export function tmdbStats(films, nationality = {}) {
  const linked = films.filter((f) => f.tmdb);
  // Shorts under 40 minutes are left out of actors and directors, as on the prototype.
  const features = linked.filter((f) => !(f.tmdb.runtime && f.tmdb.runtime < MIN.shortMinutes));

  const actors = group(features, (f) => f.tmdb.cast);
  const directors = group(features, (f) => f.tmdb.directors);

  // Countries: the nationality of each film's directors.
  const codes = (f) => [...new Set(f.tmdb.directors.flatMap((d) => nationality[d.id] || []))];
  const withCountry = linked.filter((f) => codes(f).length);
  const countries = group(withCountry, (f) => codes(f).map((c) => ({ id: c, code: c })));

  const genres = group(linked, (f) => f.tmdb.genres.map((g) => ({ id: g })));

  // Runtimes
  const timed = linked.filter((f) => f.tmdb.runtime);
  const minutes = timed.reduce((s, f) => s + f.tmdb.runtime, 0);
  const longest = timed.filter((f) => f.tmdb.type === 'movie').sort((a, b) => b.tmdb.runtime - a.tmdb.runtime)[0] || null;

  // Films (not series) from fewest people rated on TMDB to most, with no vote floor and shorts
  // included; among films tied on votes, the one you rated highest comes first (unrated last), then
  // by title. The most obscure film is its first. Also the languages films were made in.
  const movies = linked.filter((f) => f.tmdb.type === 'movie');
  const niche = movies.slice().sort((a, b) => (a.tmdb.votes ?? 0) - (b.tmdb.votes ?? 0) || (b.rating || 0) - (a.rating || 0) || byName(a, b));
  const obscure = niche[0] || null;
  // The film with the earliest release year (from the export), the one you rated highest first, then by title.
  const oldest = movies.filter((f) => f.year).sort((a, b) => a.year - b.year || (b.rating || 0) - (a.rating || 0) || byName(a, b))[0] || null;
  const languages = most(group(linked, (f) => (f.tmdb.lang ? [{ id: f.tmdb.lang }] : [])));

  // Your ratings against the TMDB average (out of 10 there, halved here)
  const compared = linked.filter((f) => f.rating && f.tmdb.vote && f.tmdb.votes >= MIN.gapVotes)
    .map((f) => ({ film: f, you: f.rating, them: f.tmdb.vote / 2, gap: f.rating - f.tmdb.vote / 2 }));
  const gaps = compared.slice().sort((a, b) => b.gap - a.gap);
  // Gap sizes as the card shows them (to 0.01★); films tied on it go by most TMDB votes, then title.
  const size = (c) => Math.round(Math.abs(c.gap) * 100);
  const tie = (a, b) => b.film.tmdb.votes - a.film.tmdb.votes || byName(a.film, b.film);
  const aboveAll = gaps.filter((c) => c.gap > 0), belowAll = gaps.slice().reverse().filter((c) => c.gap < 0);
  const vs = compared.length ? {
    n: compared.length,
    you: avg(compared.map((c) => c.you)),
    them: avg(compared.map((c) => c.them)),
    // Every film rated above (or below) the average, largest gap first; the card shows two of each.
    aboveAll,
    belowAll,
    above: aboveAll.slice(0, 2),
    below: belowAll.slice(0, 2),
    // Every compared film, closest to the average first (close) or furthest first (far).
    close: compared.slice().sort((a, b) => size(a) - size(b) || tie(a, b)),
    far: compared.slice().sort((a, b) => size(b) - size(a) || tie(a, b)),
  } : null;

  return {
    linked: linked.length,
    total: films.length,
    actors: rankings(actors, MIN.people, byWatched),
    directors: rankings(directors, MIN.people, byWatched),
    countries: { ...rankings(countries), linked: withCountry.length },
    genres: rankings(genres),
    hours: Math.round(minutes / 60),
    longest,
    obscure,
    niche,
    oldest,
    languages,
    vs,
  };
}
