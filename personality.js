// The cinematic personality: five 0–100 scores from every film a member has watched, each with its
// current rating. Pure functions, no DOM, so they also run in Node.
//   Independence share of rated films more than half a star from the TMDB average (≥ 50 TMDB votes)
//   Explorer    the median TMDB vote count of the member's films, on a log scale from 20,000 or more
//               votes (0) to 500 or fewer (100)
//   Pace        diary entries per 90 days over the diary's latest stretch, 52 or more scoring 100
//   Genre mix   normalized Shannon entropy over TMDB's 19 film genres
//   Era breadth normalized Simpson diversity over eight release eras
// A page known only from the RSS feed holds just its last 50 diary entries, and is scored on them.
// A spoke without enough data is null, never 0, and keeps how many films were eligible. Each scored
// spoke also keeps its `fact`, the counts its sentence and its detail sheet name.
import { dayNum } from './stats.js';
import { MIN } from './tmdbstats.js';

export const SPOKES = ['independence', 'explorer', 'pace', 'genres', 'eras'];
// Pace reaches 100 at 52 films in 90 days, about four a week. A diary younger than 90 days is
// averaged over 90 days, so a burst of a few days does not read as a lasting pace. Pace averages
// over the diary's latest stretch: a silence of SILENCE days or more between two entries, or after
// the last one, ends a stretch, so one old entry or a diary left for years does not set the pace.
export const DAYS = 90;
export const PACE_CAP = 52;
export const SILENCE = 365;
// Comparisons need at least MIN_ELIGIBLE films per spoke other than Pace.
// Both views require data for MIN_SHARE of the applicable candidates.
export const MIN_ELIGIBLE = 10;
export const MIN_SHARE = 0.7;
// TMDB's 19 film genres, the ones the page names; series' genres are folded into them by the relay.
export const FILM_GENRES = [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 10770, 53, 10752, 37];
// Release eras: before 1960, each decade from the 1960s to the 2010s, and 2020 onwards.
export const ERAS = 8;
const era = (year) => Math.min(ERAS - 1, Math.max(0, Math.floor((year - 1950) / 10)));
// Explorer: a median of EXPLORER.most votes or fewer scores 100, of EXPLORER.least or more 0, and
// the score falls with the median's logarithm in between. VOTE_BINS split a member's films by their
// vote counts on the measure's detail sheet.
export const EXPLORER = { most: 500, least: 20000 };
export const VOTE_BINS = [100, 1000, 5000, 20000];
export const explorerScore = (median) => 100 * Math.max(0, Math.min(1,
  (Math.log(EXPLORER.least) - Math.log(median)) / (Math.log(EXPLORER.least) - Math.log(EXPLORER.most))));
const median = (list) => {
  const v = [...list].sort((a, b) => a - b), n = v.length;
  return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
};

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ratio = (count, of) => (of ? count / of : 0);
const spoke = (eligible, score, ok = true) => ({ score: ok ? Math.max(0, Math.min(100, score())) : null, eligible });

// The last day the member's diary is known to: today in the browser's time zone, or the export's
// day when a .zip or published history's feed could not be read.
function lastDay(s, now) {
  const today = iso(now), z = s.zip;
  return z?.feedFailed && z.date && z.date < today ? z.date : today;
}

// The diary's latest stretch: its first and last days and the entries between them, from the first
// entry after the last silence of SILENCE days or more, to the last day the diary is known to, or
// to the last entry when the diary has been silent that long since. Null without a dated entry.
function latestStretch(s, now) {
  const days = [...(s.dayFilms?.keys() || [])].sort().map((d) => [d, dayNum(d)]);
  if (!days.length) return null;
  let start = 0;
  for (let k = 1; k < days.length; k++) if (days[k][1] - days[k - 1][1] >= SILENCE) start = k;
  const last = dayNum(lastDay(s, now)), end = last - days.at(-1)[1] >= SILENCE ? days.at(-1)[1] : last;
  const entries = days.slice(start).reduce((n, [d]) => n + s.dayFilms.get(d).length, 0);
  return { days: end - days[start][1] + 1, entries, from: days[start][0] };
}

// `s` is a member's stats (public/stats.js), its films with their `tmdb` records once the relay
// answered. Returns each spoke.
export function personality(s, { solo = false, now = new Date() } = {}) {
  // On a member's own page, show scores from smaller samples as long as they can be calculated.
  const minEligible = solo ? 1 : MIN_ELIGIBLE;
  const enough = (eligible, candidates) => eligible >= minEligible && ratio(eligible, candidates) >= MIN_SHARE;
  const films = s.films || [];

  // Independence: rated films with a TMDB average from enough votes, the share rated more than half
  // a star away from it; data for 70% of the rated ones.
  const rated = films.filter((f) => f.rating);
  const averaged = rated.filter((f) => f.tmdb?.vote > 0 && f.tmdb.votes >= MIN.gapVotes);
  const far = averaged.filter((f) => Math.abs(f.rating - f.tmdb.vote / 2) > 0.5 + 1e-9);
  const independence = spoke(averaged.length, () => 100 * far.length / averaged.length,
    averaged.length >= minEligible && ratio(rated.filter((f) => f.tmdb).length, rated.length) >= MIN_SHARE);
  independence.fact = { far: far.length, of: averaged.length };

  // Explorer: films (series left out) whose vote count is known and positive, scored on their
  // median vote count; an unmatched film counts only against the 70%.
  const movies = films.filter((f) => f.tmdb?.type !== 'tv');
  const votes = movies.filter((f) => f.tmdb?.type === 'movie' && f.tmdb.votes > 0).map((f) => f.tmdb.votes);
  const middle = votes.length ? median(votes) : null;
  const explorer = spoke(votes.length, () => explorerScore(middle), enough(votes.length, movies.length));
  const bins = new Array(VOTE_BINS.length + 1).fill(0);
  for (const v of votes) bins[VOTE_BINS.filter((b) => v >= b).length]++;
  explorer.fact = { median: middle, of: votes.length, bins };

  // Pace: dated diary entries per DAYS days over the diary's latest stretch, counting its first and
  // last days and never fewer than DAYS days.
  const stretch = latestStretch(s, now);
  const per = stretch ? stretch.entries * DAYS / Math.max(DAYS, stretch.days) : 0;
  const pace = spoke(stretch?.entries || 0, () => 100 * per / PACE_CAP, !!stretch);
  pace.fact = stretch ? { per, from: stretch.from } : null;

  // Genre mix: each film shares one unit among its distinct film genres.
  const genred = films.map((f) => [...new Set(f.tmdb?.genres || [])].filter((g) => FILM_GENRES.includes(g))).filter((g) => g.length);
  const weight = new Map();
  for (const list of genred) for (const g of list) weight.set(g, (weight.get(g) || 0) + 1 / list.length);
  const genres = spoke(genred.length, () => {
    const entropy = [...weight.values()].reduce((h, w) => { const p = w / genred.length; return h - p * Math.log(p); }, 0);
    return 100 * entropy / Math.log(FILM_GENRES.length);
  }, enough(genred.length, films.length));
  // Each genre's share of the films, largest first.
  genres.fact = { shares: [...weight].map(([g, w]) => [g, w / genred.length]).sort((a, b) => b[1] - a[1]) };

  const dated = films.filter((f) => f.year);
  const counts = new Array(ERAS).fill(0);
  for (const f of dated) counts[era(f.year)]++;
  const eras = spoke(dated.length, () => {
    const simpson = 1 - counts.reduce((sum, c) => sum + (c / dated.length) ** 2, 0);
    return 100 * simpson / (1 - 1 / ERAS);
  }, enough(dated.length, films.length));
  // Each era's share of the films, oldest first.
  eras.fact = { shares: counts.map((c) => ratio(c, dated.length)) };

  return { spokes: [independence, explorer, pace, genres, eras] };
}

// The member's total: the sum of the five scores as the radar shows them (rounded), out of 500,
// or null when a measure has no score.
export function total({ spokes }) {
  return spokes.every((s) => s.score != null) ? spokes.reduce((sum, s) => sum + Math.round(s.score), 0) : null;
}
