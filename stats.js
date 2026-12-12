// Turns the CSV files of a Letterboxd export into the numbers the page shows.
// Pure functions: no DOM, so the same code runs in a browser or in Node.
import { MIN_RATED_FILMS, rankByRating } from './rated-ranking.js';

export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  text = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter((r) => r.length > 1 || r[0]).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

// The export files the page reads, at the top of the .zip (not in deleted/ or orphaned/).
export const FILES = ['watched.csv', 'diary.csv', 'ratings.csv', 'profile.csv', 'reviews.csv', 'watchlist.csv'];

export function pickFile(names, file) {
  return names.find((n) => n === file) || names.find((n) => n.endsWith('/' + file) && !/(^|\/)(deleted|orphaned|likes|lists)\//.test(n));
}

// The films the member liked (likes/films.csv) and their lists (one lists/<list>.csv each), at the
// export's top level: deleted/ and orphaned/ hold copies of removed ones.
export const LIKED_FILMS = 'likes/films.csv';
const kept = (n) => !/(^|\/)(deleted|orphaned)\//.test(n);
export const pickLiked = (names) => names.find((n) => n === LIKED_FILMS) || names.find((n) => n.endsWith('/' + LIKED_FILMS) && kept(n));
export const listFiles = (names) => names.filter((n) => /(^|\/)lists\/[^/]+\.csv$/i.test(n) && kept(n));

const key = (name, year) => name.trim().toLowerCase() + '\u0000' + String(year || '').trim();
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const DAY = 86400000;
export const monthIndex = (iso) => +iso.slice(5, 7) - 1;
export const weekdayIndex = (iso) => (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7;
const dayNum = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), monthIndex(iso), +iso.slice(8, 10)) / DAY);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

function countBy(list, f) {
  const m = new Map();
  for (const x of list) { const k = f(x); if (k == null) continue; m.set(k, (m.get(k) || 0) + 1); }
  return m;
}

// Ranks groups of films three ways: most watched, best rated and lowest rated.
function rankGroups(groups) {
  const rows = [...groups.entries()].map(([k, g]) => ({ key: k, n: g.n, rated: g.r.length, avg: avg(g.r), films: g.films }));
  const most = rows.slice().sort((a, b) => b.n - a.n || (b.avg ?? 0) - (a.avg ?? 0) || String(a.key).localeCompare(String(b.key)));
  return { most, ...rankByRating(rows), minRated: MIN_RATED_FILMS };
}

export function computeStats(files, now = new Date()) {
  return statsFromRows({
    watched: parseCSV(files['watched.csv']),
    diary: parseCSV(files['diary.csv']),
    ratings: parseCSV(files['ratings.csv']),
    profile: parseCSV(files['profile.csv'])[0] || {},
    reviews: parseCSV(files['reviews.csv']),
    watchlist: parseCSV(files['watchlist.csv']),
    filmsLiked: parseCSV(files[LIKED_FILMS]).length,
    lists: files.lists || 0,
  }, now);
}

// A member's public RSS feed (their last 50 diary entries, newest first, from lib/letterboxd.js)
// turned into the rows an export holds, so the same stats come out of it.
export function feedStats(feed, now = new Date()) {
  const entries = (feed.entries || []).filter((e) => e.name);
  if (!entries.length) throw new Error('empty_feed');
  const row = (e) => ({ Name: e.name, Year: e.year ? String(e.year) : '', tmdb: e.tmdb });
  const diary = entries.map((e) => ({ ...row(e), Date: e.date || '', 'Watched Date': e.date || '', Rating: e.rating ? String(e.rating) : '', Rewatch: e.rewatch ? 'Yes' : 'No', Tags: '' }));
  // A film's rating is the one of its newest rated entry.
  const ratings = [], seen = new Set();
  for (const e of entries) {
    const k = key(e.name, e.year);
    if (e.rating && !seen.has(k)) { seen.add(k); ratings.push({ ...row(e), Rating: String(e.rating), Date: e.date || '' }); }
  }
  // The feed holds each entry's review (its guid) and like, but no count of lists.
  const liked = new Set(entries.filter((e) => e.liked).map((e) => key(e.name, e.year)));
  const s = statsFromRows({ watched: [], diary, ratings, profile: { Username: feed.user }, reviews: [], watchlist: [], filmsLiked: liked.size }, now);
  s.reviews = entries.filter((e) => e.review).length;
  const dates = entries.map((e) => e.date).filter(Boolean).sort();
  s.feed = { entries: entries.length, from: dates[0] || null, to: dates[dates.length - 1] || null };
  return s;
}

export function statsFromRows({ watched, diary, ratings, profile, reviews, watchlist, filmsLiked = 0, lists = 0 }, now = new Date()) {
  if (!watched.length && !diary.length && !ratings.length) throw new Error('empty_export');

  // One row per film: watched.csv, plus any rated or logged film missing from it.
  const films = new Map();
  const add = (r) => {
    const k = key(r.Name, r.Year);
    if (!films.has(k)) films.set(k, { name: r.Name, year: +r.Year || null, uri: r['Letterboxd URI'], rating: null });
    const f = films.get(k);
    if (r.tmdb && !f.ref) f.ref = r.tmdb; // the film's TMDB id, when the source gives it (the RSS feed does)
    return f;
  };
  watched.forEach(add);
  ratings.forEach((r) => { const f = add(r); const v = parseFloat(r.Rating); if (v) f.rating = v; });
  diary.forEach(add);
  const all = [...films.values()];
  const rated = all.filter((f) => f.rating);

  // Each film's review, the latest one written when there are several, for the film's sheet.
  const reviewDate = new Map();
  for (const r of reviews) {
    const f = films.get(key(r.Name, r.Year)), text = (r.Review || '').trim();
    if (!f || !text) continue;
    const d = String(r['Watched Date'] || r.Date || '');
    if (!f.review || d >= reviewDate.get(f)) { f.review = text; reviewDate.set(f, d); }
  }

  // Favourites from the profile, matched to watched films by their short link
  const byUri = new Map(all.filter((f) => f.uri).map((f) => [f.uri, f]));
  const favourites = (profile['Favorite Films'] || '').split(',').map((u) => u.trim()).filter(Boolean)
    .map((u) => byUri.get(u)).filter(Boolean);

  // Best liked first: the profile's favourites, then the highest rating, then the latest rated.
  const ratingDate = new Map(ratings.map((r) => [key(r.Name, r.Year), r.Date]));
  const ratedOn = (f) => String(ratingDate.get(key(f.name, f.year)) || '');
  const fav = new Set(favourites);
  const liked = (a, b) => fav.has(b) - fav.has(a) || (b.rating || 0) - (a.rating || 0) || ratedOn(b).localeCompare(ratedOn(a));

  // Ratings
  const steps = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  const ratingHist = steps.map((s) => ({ step: s, n: rated.filter((f) => f.rating === s).length }));

  // Diary entries with a watched date
  const entries = diary.map((r) => ({ name: r.Name, year: +r.Year || null, date: isDate(r['Watched Date']) ? r['Watched Date'] : (isDate(r.Date) ? r.Date : null), rating: parseFloat(r.Rating) || null, rewatch: r.Rewatch === 'Yes', tags: (r.Tags || '').split(',').map((t) => t.trim()).filter(Boolean) }))
    .filter((e) => e.date);

  // Weekday (0 = Monday)
  const weekday = [0, 0, 0, 0, 0, 0, 0];
  entries.forEach((e) => { weekday[weekdayIndex(e.date)]++; });

  // Months of the year, across every year
  const months = new Array(12).fill(0);
  entries.forEach((e) => { months[monthIndex(e.date)]++; });

  // Biggest day and longest streak of consecutive days
  const perDay = countBy(entries, (e) => e.date);
  let bigDay = null;
  for (const [d, n] of perDay) if (!bigDay || n > bigDay.n || (n === bigDay.n && d > bigDay.date)) bigDay = { date: d, n };
  const days = [...perDay.keys()].map(dayNum).sort((a, b) => a - b);
  let streak = { n: 0, end: null }, run = 0;
  days.forEach((d, i) => {
    run = i && d === days[i - 1] + 1 ? run + 1 : 1;
    if (run >= streak.n) streak = { n: run, end: d };
  });
  if (streak.end != null) {
    const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
    streak = { n: streak.n, from: iso(streak.end - streak.n + 1), to: iso(streak.end) };
  }

  // Year in review: this calendar year if it has entries, else the latest logged year
  const years = [...new Set(entries.map((e) => +e.date.slice(0, 4)))].sort((a, b) => a - b);
  const thisYear = now.getFullYear();
  const yearShown = years.includes(thisYear) ? thisYear : years[years.length - 1] ?? null;
  // Each day's films, in diary order, for the every-day grid in the year card
  const dayFilms = new Map();
  for (const e of entries) { const f = films.get(key(e.name, e.year)); if (!dayFilms.has(e.date)) dayFilms.set(e.date, []); dayFilms.get(e.date).push(f); }
  const yearOf = (yearShown) => {
    const ye = entries.filter((e) => +e.date.slice(0, 4) === yearShown);
    const prev = entries.filter((e) => +e.date.slice(0, 4) === yearShown - 1);
    const ym = new Array(12).fill(0);
    ye.forEach((e) => { ym[monthIndex(e.date)]++; });
    const tagCount = [...countBy(ye.flatMap((e) => e.tags), (t) => t).entries()].sort((a, b) => b[1] - a[1]);
    return {
      year: yearShown,
      n: ye.length,
      films: new Set(ye.map((e) => key(e.name, e.year))).size,
      avg: avg(ye.map((e) => e.rating).filter(Boolean)),
      prevAvg: avg(prev.map((e) => e.rating).filter(Boolean)),
      released: ye.filter((e) => e.year === yearShown).length,
      months: ym,
      tags: tagCount.slice(0, 2),
      partial: yearShown === thisYear,
      // The year's films, best rated first, for its row of posters
      top: [...new Map(ye.slice().sort((a, b) => b.date.localeCompare(a.date)).map((e) => [key(e.name, e.year), films.get(key(e.name, e.year))])).values()]
        .sort((a, b) => (b.rating || 0) - (a.rating || 0)),
    };
  };
  const year = yearShown ? yearOf(yearShown) : null;

  // Release years: most watched, best rated and lowest rated
  const byYear = new Map();
  all.forEach((f) => {
    if (!f.year) return;
    if (!byYear.has(f.year)) byYear.set(f.year, { n: 0, r: [], films: [] });
    const g = byYear.get(f.year); g.n++; g.films.push(f); if (f.rating) g.r.push(f.rating);
  });
  const releaseYears = rankGroups(byYear);
  releaseYears.most.concat(releaseYears.best).forEach((r) => r.films.sort(liked));
  // The lowest rated years show their lowest rated films first.
  releaseYears.low.forEach((r) => { r.worst = r.films.filter((f) => f.rating).sort((a, b) => a.rating - b.rating || ratedOn(b).localeCompare(ratedOn(a))); });

  // Decades, each with its films, best liked first, for the posters under the chart
  const byDecade = new Map();
  all.forEach((f) => {
    if (!f.year) return;
    const d = Math.floor(f.year / 10) * 10;
    if (!byDecade.has(d)) byDecade.set(d, []);
    byDecade.get(d).push(f);
  });
  const decades = [...byDecade.entries()].sort((a, b) => a[0] - b[0]).map(([d, list]) => {
    const r = list.filter((f) => f.rating).map((f) => f.rating);
    return { decade: d, n: list.length, rated: r.length, avg: avg(r), films: list.sort(liked) };
  });

  // Rewatches
  const rewatchEntries = entries.filter((e) => e.rewatch);
  const timesSeen = countBy(entries, (e) => key(e.name, e.year));
  const rewatched = [...countBy(rewatchEntries, (e) => key(e.name, e.year)).entries()]
    .map(([k, n]) => { const f = films.get(k); return { film: f, get name() { return f.name; }, year: f.year, n: Math.max(n + 1, timesSeen.get(k) || 0) }; })
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));

  // Tags (cinema, festivals...)
  const tags = [...countBy(entries.flatMap((e) => e.tags), (t) => t).entries()].sort((a, b) => b[1] - a[1]).map(([tag, n]) => ({ tag, n }));

  // Five stars, latest rated first
  const fiveStars = rated.filter((f) => f.rating === 5).sort((a, b) => ratedOn(b).localeCompare(ratedOn(a)));

  const firstEntry = entries.reduce((m, e) => (!m || e.date < m ? e.date : m), null);

  return {
    films: all,
    user: profile.Username || null,
    joined: isDate(profile['Date Joined']) ? profile['Date Joined'] : null,
    filmsWatched: all.length,
    ratedCount: rated.length,
    avgRating: avg(rated.map((f) => f.rating)),
    entries: entries.length,
    reviews: reviews.filter((r) => (r.Review || '').trim()).length,
    watchlist: watchlist.length,
    filmsLiked,
    lists,
    ratingHist,
    weekday,
    months,
    bigDay,
    streak,
    year,
    dayFilms,
    // Every dated diary entry with its film and the entry's own rating, for the cinematic
    // personality's 90 days (public/personality.js).
    log: entries.map((e) => ({ date: e.date, rating: e.rating, film: films.get(key(e.name, e.year)) })),
    years,
    yearOf,
    releaseYears,
    decades,
    favourites,
    rewatchCount: rewatchEntries.length,
    rewatched,
    tags,
    fiveStars,
    firstEntry,
  };
}
