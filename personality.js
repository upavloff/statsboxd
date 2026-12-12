// The cinematic personality: five 0–100 scores from a member's diary over the same last 90
// complete days for everyone. Pure functions, no DOM, so they also run in Node.
//   Consensus   share of rated films within half a star of the TMDB average (≥ 50 TMDB votes)
//   Explorer    share of matched films with 1–49 TMDB votes
//   Pace        distinct films logged, 52 or more scoring 100
//   Genre mix   normalized Shannon entropy over TMDB's 19 film genres
//   Era breadth normalized Simpson diversity over eight release eras
// A spoke without enough data is null, never 0, and keeps how many films were eligible.
import { filmIdentity } from './compare.js';
import { MIN } from './tmdbstats.js';

export const SPOKES = ['consensus', 'explorer', 'pace', 'genres', 'eras'];
export const DAYS = 90;
// Pace reaches 100 at 52 films in 90 days, about four a week.
export const PACE_CAP = 52;
// Every spoke but Pace needs at least MIN_ELIGIBLE films, and data for MIN_SHARE of its candidates.
export const MIN_ELIGIBLE = 10;
export const MIN_SHARE = 0.7;
// TMDB's 19 film genres, the ones the page names; series' genres are folded into them by the relay.
export const FILM_GENRES = [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 10770, 53, 10752, 37];
// Release eras: before 1960, each decade from the 1960s to the 2010s, and 2020 onwards.
export const ERAS = 8;
const era = (year) => Math.min(ERAS - 1, Math.max(0, Math.floor((year - 1950) / 10)));

const DAY = 86400000;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The last DAYS complete calendar days in the browser's time zone, ending yesterday.
export function personalityWindow(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  return { from: iso(new Date(today - DAYS * DAY)), to: iso(new Date(today - DAY)) };
}

// Whether the member's history holds every diary entry of the window. A feed alone (its last 50
// entries) covers it only when its oldest entry is from before the window. A .zip or shared
// history misses entries after its export when the feed could not be read, and between the export
// and the feed's first entry when they do not overlap (a gap).
export function windowCovered(s, { from, to }) {
  if (s.feed) return !!s.feed.from && s.feed.from < from;
  const z = s.zip;
  if (!z) return true;
  const exported = z.date || '';
  if (z.feedFailed && exported < to) return false;
  if (z.gap && exported < to) {
    const next = s.logged?.length ? (s.logged[0].date || s.logged[0].logged?.slice(0, 10) || '') : '';
    if (!next || next > from) return false;
  }
  return true;
}

const ratio = (count, of) => (of ? count / of : 0);
const enough = (eligible, candidates) => eligible >= MIN_ELIGIBLE && ratio(eligible, candidates) >= MIN_SHARE;
const spoke = (eligible, score, ok = true) => ({ score: ok ? Math.max(0, Math.min(100, score())) : null, eligible });

// The member's distinct films logged in the window, each with its latest rating in the window.
function windowFilms(log, { from, to }) {
  const films = new Map();
  for (const e of [...log].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!e.film || e.date < from || e.date > to) continue;
    const id = filmIdentity(e.film) || e.film;
    if (!films.has(id)) films.set(id, { film: e.film, rating: null });
    if (e.rating) films.get(id).rating = e.rating;
  }
  return [...films.values()];
}

// `s` is a member's stats (public/stats.js), its films with their `tmdb` records once the relay
// answered. Returns the window, whether the history covers it, the films counted and each spoke.
export function personality(s, window = personalityWindow()) {
  const covered = windowCovered(s, window);
  const titles = windowFilms(s.log || [], window);
  if (!covered) return { window, covered, titles: titles.length, spokes: SPOKES.map(() => ({ score: null, eligible: 0 })) };

  // Consensus: rated films with a TMDB average from enough votes; data for 70% of the rated ones.
  const rated = titles.filter((t) => t.rating);
  const averaged = rated.filter((t) => t.film.tmdb?.vote > 0 && t.film.tmdb.votes >= MIN.gapVotes);
  const close = averaged.filter((t) => Math.abs(t.rating - t.film.tmdb.vote / 2) <= 0.5 + 1e-9);
  const consensus = spoke(averaged.length, () => 100 * close.length / averaged.length,
    averaged.length >= MIN_ELIGIBLE && ratio(rated.filter((t) => t.film.tmdb).length, rated.length) >= MIN_SHARE);

  // Explorer: films (series left out) whose vote count is known and positive; an unmatched film
  // counts only against the 70%.
  const movies = titles.filter((t) => t.film.tmdb?.type !== 'tv');
  const voted = movies.filter((t) => t.film.tmdb?.type === 'movie' && t.film.tmdb.votes > 0);
  const explorer = spoke(voted.length, () => 100 * voted.filter((t) => t.film.tmdb.votes < MIN.nicheVotes).length / voted.length,
    enough(voted.length, movies.length));

  const pace = spoke(titles.length, () => 100 * titles.length / PACE_CAP);

  // Genre mix: each film shares one unit among its distinct film genres.
  const genred = titles.map((t) => [...new Set(t.film.tmdb?.genres || [])].filter((g) => FILM_GENRES.includes(g))).filter((g) => g.length);
  const genres = spoke(genred.length, () => {
    const weight = new Map();
    for (const list of genred) for (const g of list) weight.set(g, (weight.get(g) || 0) + 1 / list.length);
    const entropy = [...weight.values()].reduce((h, w) => { const p = w / genred.length; return h - p * Math.log(p); }, 0);
    return 100 * entropy / Math.log(FILM_GENRES.length);
  }, enough(genred.length, titles.length));

  const dated = titles.filter((t) => t.film.year);
  const eras = spoke(dated.length, () => {
    const counts = new Array(ERAS).fill(0);
    for (const t of dated) counts[era(t.film.year)]++;
    const simpson = 1 - counts.reduce((sum, c) => sum + (c / dated.length) ** 2, 0);
    return 100 * simpson / (1 - 1 / ERAS);
  }, enough(dated.length, titles.length));

  return { window, covered, titles: titles.length, spokes: [consensus, explorer, pace, genres, eras] };
}
