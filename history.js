// A member's .zip, kept in this browser under their username (public/kept.js keeps it), and joined
// with their public RSS feed: each later visit to ?u=<username> adds the feed's diary entries
// logged after the export, and keeps them, so the history grows past the feed's last 50 entries.
// No DOM code, so test/history.test.js runs it in Node.

import { parseCSV, statsFromRows, LIKED_FILMS } from './stats.js';
import { isDate } from './share.js';
import { filmIndex } from './compare.js';

export const HISTORY_VERSION = 1;

const key = (name, year) => String(name || '').trim().toLowerCase() + '\u0000' + String(year || '').trim();

// The export's time from the file name Letterboxd gives it (letterboxd-<username>-2026-12-09-21-04-utc.zip),
// as an ISO time in UTC, or null when the file was renamed without one.
export function exportTime(fileName) {
  const m = String(fileName || '').match(/(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-utc(?:\.zip)?$/i);
  if (!m || !isDate(m[1]) || +m[2] > 23 || +m[3] > 59) return null;
  return `${m[1]}T${m[2]}:${m[3]}:00.000Z`;
}

// The username a page takes from an export: profile.csv's, as Letterboxd writes it in links.
export const exportUser = (profile) => {
  const u = String((profile && profile.Username) || '').trim().toLowerCase();
  return /^[a-z0-9_]{2,40}$/.test(u) ? u : null;
};

// What the browser keeps of an export (`files`: each CSV's text, as computeStats takes them): the
// rows the stats come from, the review texts for the film sheets, the counts the cards show (liked
// films and lists), the watchlist's films, and when the export was made: from the file's name, or
// else the last day the diary logged something.
export function makeRecord(files, fileName) {
  const wanted = wantedFilms(parseCSV(files['watchlist.csv']));
  const diary = parseCSV(files['diary.csv']);
  const profile = parseCSV(files['profile.csv'])[0] || {};
  const at = exportTime(fileName);
  const lastLogged = diary.map((r) => r.Date).filter(isDate).sort().pop() || null;
  return {
    v: HISTORY_VERSION,
    user: exportUser(profile),
    at,
    date: at ? at.slice(0, 10) : lastLogged,
    rows: {
      watched: parseCSV(files['watched.csv']),
      diary,
      ratings: parseCSV(files['ratings.csv']),
      profile,
      reviews: parseCSV(files['reviews.csv']).filter((r) => (r.Review || '').trim()),
    },
    watchlist: wanted.length,
    wanted,
    liked: [...new Set(parseCSV(files[LIKED_FILMS]).map((r) => key(r.Name, r.Year)))],
    lists: files.lists || 0,
    // The feed's entries added since, oldest logged first, and whether entries may be missing.
    added: [],
    gap: false,
  };
}

// watchlist.csv's films, the latest added first. A record kept before watchlists were kept has
// only their count, and no `wanted`.
function wantedFilms(rows) {
  return rows.filter((r) => (r.Name || '').trim()).map((r) => ({ name: r.Name, year: +r.Year || null,
    date: isDate(r.Date) ? r.Date : null, uri: r['Letterboxd URI'] || '' }))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

// The exported watchlist's films not logged since the export (`logged`, the feed entries added
// after it): Letterboxd takes a film off the watchlist when it is logged. A film seen before the
// export but still on its watchlist stays. Until TMDB has answered for the watchlist (`looked`
// false), only a film with a known id can match, so a title is not removed before its id could
// show it is another film.
export function stillWanted(wanted, logged, looked = true) {
  const since = filmIndex();
  for (const e of logged) since.add(e);
  return wanted.filter((w) => !(looked ? since.find(w) : since.get(w)));
}

// The entries logged since the export (`logged`) with the TMDB id found for their diary film among
// `films`: each keeps the title and year it was logged under, which an unresolved watchlist row can
// still match, beside an id its feed row may lack.
export function loggedFilms(logged, films) {
  const diary = filmIndex();
  for (const f of films) diary.add(f);
  return logged.map((e) => {
    const f = diary.find(e);
    return { name: e.name, year: e.year, ref: (f && (f.ref || f.tmdb)) || e.ref || e.tmdb };
  });
}

// The feed's entries (lib/letterboxd.js's parseFeed, newest first) that came after the export and
// are not kept yet. With the export's time, an entry logged after it; without one, an entry logged
// on or after the export's last diary day that is not already that day's entry for the same film,
// watch date and rewatch mark. No overlapping diary entry means watches may be missing between
// the stored history and the feed.
export function joinFeed(record, entries) {
  const known = new Set(record.added.map((e) => e.id));
  const logged = new Set(record.rows.diary.map((r) => [key(r.Name, r.Year), r['Watched Date'] || r.Date, r.Rewatch === 'Yes'].join('\u0000')));
  const inDiary = (e) => logged.has([key(e.name, e.year), e.date || '', !!e.rewatch].join('\u0000'));
  const after = (e) => {
    if (!e.logged) return false;
    if (record.at) return e.logged > record.at;
    return !!record.date && e.logged.slice(0, 10) >= record.date && !inDiary(e);
  };
  const list = (entries || []).filter((e) => e && e.id && e.name);
  const fresh = list.filter((e) => after(e) && !known.has(e.id));
  const gap = !!list.length && !list.some((e) => known.has(e.id) || inDiary(e));
  const keep = ({ id, logged: l, name, year, date, rating, rewatch, liked, review, tmdb }) => ({ id, logged: l, name, year, date, rating, rewatch, liked, review, tmdb });
  const added = fresh.map(keep).sort((a, b) => a.logged.localeCompare(b.logged));
  return { record: { ...record, added: record.added.concat(added), gap: record.gap || gap }, added, gap };
}

// The page's stats from a kept export and the entries added since (public/stats.js's
// statsFromRows). An added entry is one more diary row; its rating, when it has one, becomes the
// film's, as the newest rated entry does in feedStats.
export function recordStats(record, now = new Date()) {
  const { rows, added } = record;
  const row = (e) => ({ Name: e.name, Year: e.year ? String(e.year) : '', tmdb: e.tmdb || undefined });
  const day = (e) => e.logged.slice(0, 10);
  const diary = rows.diary.concat(added.map((e) => ({ ...row(e), Date: day(e), 'Watched Date': e.date || day(e), Rating: e.rating ? String(e.rating) : '', Rewatch: e.rewatch ? 'Yes' : 'No', Tags: '' })));
  // Oldest first, so the newest rating is the one statsFromRows keeps.
  const ratings = rows.ratings.concat(added.filter((e) => e.rating).map((e) => ({ ...row(e), Rating: String(e.rating), Date: day(e) })));
  const liked = new Set(record.liked);
  for (const e of added) if (e.liked) liked.add(key(e.name, e.year));
  const s = statsFromRows({ watched: rows.watched, diary, ratings, profile: rows.profile, reviews: rows.reviews, watchlist: [], filmsLiked: liked.size, lists: record.lists }, now);
  // Without the watchlist's films (a record from before they were kept), only its count shows.
  // `wantedAll` keeps every exported row, in the record's order, for TMDB's answers and publishing.
  s.logged = added;
  s.wantedAll = record.wanted ? record.wanted.map((w) => ({ name: w.name, year: w.year, uri: w.uri || undefined, ref: w.ref })) : null;
  s.wanted = s.wantedAll && stillWanted(s.wantedAll, added, false);
  s.watchlist = s.wanted ? s.wanted.length : record.watchlist;
  s.reviews += added.filter((e) => e.review).length;
  s.zip = { date: record.date, added: added.length, gap: record.gap };
  return s;
}
