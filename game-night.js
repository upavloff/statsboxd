import { filmIdentity } from './compare.js';

const rating = (f) => Number.isFinite(f?.rating) && f.rating >= 0.5 && f.rating <= 5 ? f.rating : null;
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const validYear = (value) => Number.isSafeInteger(value) && value > 0;
const year = ({ film }) => [film.year, film.tmdb?.year].find(validYear);
const timedMovie = ({ film: { tmdb } }) => tmdb?.type === 'movie' && Number.isFinite(tmdb.runtime) && tmdb.runtime > 0
  && !tmdb.genres?.includes(10770);
const popular = (a, b) => (b.film.tmdb?.votes || 0) - (a.film.tmdb?.votes || 0) || a.film.name.localeCompare(b.film.name);
const shuffle = (items, random) => {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

const exportIdentity = (f) => filmIdentity(f) || (validYear(f.year) && f.name ? `title:${f.name.trim().toLowerCase()}\0${f.year}` : null);

export function gameHistory(histories) {
  const rows = new Map();
  for (const [member, films] of histories.entries()) {
    for (const film of films) {
      const id = exportIdentity(film);
      if (!id) continue;
      if (!rows.has(id)) rows.set(id, { id, film, ratings: Array(histories.length).fill(null), seen: new Set() });
      const row = rows.get(id);
      row.seen.add(member);
      row.ratings[member] ??= rating(film);
      if (!row.film.tmdb || (!row.film.tmdb.poster && film.tmdb?.poster)) row.film = film;
    }
  }
  return [...rows.values()];
}

export function guessDeck(history, members, random = Math.random) {
  const choices = history.filter((row) => row.seen.size === members && row.ratings.every((r) => r != null) && year(row))
    .sort((a, b) => year(a) - year(b));
  const windows = new Map();
  const label = (row) => `${row.film.name.toLowerCase()}\0${year(row)}`;
  for (const row of choices) {
    const start = year(row);
    if (!windows.has(start)) windows.set(start, new Map());
  }
  for (const row of choices) for (let start = year(row) - 12; start <= year(row); start++) {
    windows.get(start)?.set(label(row), row);
  }
  return shuffle(choices.flatMap((answer) => {
    if (!answer.film.tmdb?.poster || Math.max(...answer.ratings) - Math.min(...answer.ratings) < 1.5) return [];
    // A window must contain all four options, not just put each distractor within 12 years of the answer.
    const pools = [];
    for (let start = year(answer) - 12; start <= year(answer); start++) {
      const window = windows.get(start);
      if (window?.size >= 4) pools.push(window);
    }
    if (!pools.length) return [];
    const pool = pools[Math.floor(random() * pools.length)];
    const options = shuffle([...pool].filter(([key]) => key !== label(answer)).map(([, row]) => row), random).slice(0, 3);
    return [{ answer, options: shuffle([...options, answer], random) }];
  }), random);
}

// Who rated it: one member's rating of a film, a star or more from every other member's rating of it
// wherever a film allows that, else the largest gap any film has. Films more members have seen come
// first, then films outside `avoid` (this deck's Guess the film answers), in random order among equals.
export function whoRounds(history, count, avoid = new Set(), random = Math.random) {
  const films = history.flatMap((answer) => {
    const rated = answer.ratings.flatMap((value, member) => value == null ? [] : [{ value, member }]);
    if (!answer.film.tmdb?.poster || rated.length < 2) return [];
    const picks = rated.map((pick) => ({ ...pick, gap: Math.min(...rated.filter((other) => other !== pick).map((other) => Math.abs(other.value - pick.value))) }));
    // A gap of a star is as good as a wider one.
    const fit = Math.min(1, Math.max(...picks.map(({ gap }) => gap)));
    return fit > 0 ? [{ answer, fit, picks: picks.filter(({ gap }) => Math.min(1, gap) === fit) }] : [];
  });
  const best = Math.max(0, ...films.map(({ fit }) => fit));
  return shuffle(films.filter(({ fit }) => fit === best), random)
    .sort((a, b) => b.answer.seen.size - a.answer.seen.size || avoid.has(a.answer.id) - avoid.has(b.answer.id))
    .slice(0, count)
    .map(({ answer, picks }) => {
      const { member, value } = picks[Math.floor(random() * picks.length)];
      return { kind: 'who', answer, member, value };
    });
}

// Game night's deck: Guess the film, with every third round asking who rated a film. A group with no
// Guess the film round plays Who rated it alone.
export function gameDeck(history, members, random = Math.random) {
  const guesses = guessDeck(history, members, random);
  const avoid = new Set(guesses.map(({ answer }) => answer.id));
  const who = shuffle(whoRounds(history, guesses.length ? Math.ceil(guesses.length / 2) : Infinity, avoid, random), random);
  const deck = [];
  while (guesses.length || who.length) deck.push((deck.length % 3 === 2 && who.length) || !guesses.length ? who.shift() : guesses.shift());
  return deck;
}

// The ids a round offers and the right one: four films in Guess the film, every member in Who rated it.
const offer = (round) => round.kind === 'who'
  ? { ids: round.answer.ratings.map((_, member) => member), right: round.member }
  : { ids: round.options.map(({ id }) => id), right: round.answer.id };

export function playGuessDeck(shuffleDeck) {
  let deck = shuffleDeck();
  let index = 0, correct = 0, tried = 0, picked = null, replaced = false;
  // The quiz omits the opening six films of each deck and any film whose ratings have appeared since.
  const spoilers = new Set();
  const spoil = () => { for (const { answer } of deck.slice(0, 6)) spoilers.add(answer.id); };
  spoil();
  return {
    get round() { return deck[index]; },
    get number() { return tried + (picked === null ? 1 : 0); },
    get correct() { return correct; },
    get picked() { return picked; },
    spoilers,
    guess(id) {
      const round = deck[index];
      if (!round || picked !== null || !offer(round).ids.includes(id)) return false;
      picked = id;
      tried++;
      if (id === offer(round).right) correct++;
      return true;
    },
    // Members joining the comparison bring a new deck. The round on screen stays, and the new deck
    // starts at the next round with the score kept; with no round on screen it starts now (true).
    replace(next) {
      shuffleDeck = next;
      if (deck[index]) { replaced = true; return false; }
      deck = shuffleDeck();
      index = 0;
      picked = null;
      spoil();
      return true;
    },
    advance() {
      if (picked === null) return false;
      const previous = deck[index].answer.id;
      index++;
      if (replaced || index === deck.length) {
        deck = shuffleDeck();
        index = 0;
        if (deck.length > 1 && deck[0].answer.id === previous) [deck[0], deck[1]] = [deck[1], deck[0]];
        if (replaced) spoil();
        replaced = false;
      }
      if (deck[index]) spoilers.add(deck[index].answer.id);
      picked = null;
      return true;
    },
  };
}

function people(rows, key) {
  const result = new Map();
  for (const row of rows) {
    const credits = row.film.tmdb?.[key] || [];
    for (const person of (key === 'cast' ? credits.slice(0, 10) : credits)) {
      if (!person.id || !person.name) continue;
      if (!result.has(person.id)) result.set(person.id, { person, films: new Map() });
      result.get(person.id).films.set(row.id, row);
    }
  }
  return [...result.values()];
}

export function quizPool(history, members, excluded) {
  const available = history.filter((row) => !excluded.has(row.id));
  const common = available.filter((row) => row.seen.size === members);
  const rated = common.filter((row) => row.ratings.every((r) => r != null));
  const ordered = rated.map((row) => ({ row, average: mean(row.ratings) })).sort((a, b) => a.average - b.average || popular(a.row, b.row));
  const splits = rated.flatMap((row) => row.ratings.map((value, member) => {
    const others = row.ratings.filter((_, i) => i !== member);
    return { row, value, member, gap: value - mean(others), below: value < Math.min(...others) };
  }));
  const disagreement = splits.reduce((best, split) => split.below && split.gap < (best?.gap ?? 0) ? split : best, null);
  const actors = people(common, 'cast').sort((a, b) => b.films.size - a.films.size || a.person.name.localeCompare(b.person.name));
  const longest = common.filter(timedMovie)
    .sort((a, b) => b.film.tmdb.runtime - a.film.tmdb.runtime || popular(a, b))[0];
  const oldest = common.filter(year).sort((a, b) => year(a) - year(b) || popular(a, b)).slice(0, 2);
  const features = history.filter((row) => timedMovie(row) && row.film.tmdb.runtime >= 40);
  const directors = people(features.filter((row) => !excluded.has(row.id)), 'directors');
  const counts = (rows, indexes) => indexes.map((index) => rows.filter((row) => row.seen.has(index)).length);
  return {
    stars(target) {
      const needed = Math.floor(members / 2) + 1;
      const candidates = available.filter((row) => row.ratings.filter((r) => r != null).length >= needed);
      const matches = candidates.filter((row) => row.ratings.filter((r) => r === target).length >= needed).sort(popular);
      const distance = (row) => row.ratings.filter((r) => r != null).map((r) => Math.abs(r - target))
        .sort((a, b) => a - b).slice(0, needed).reduce((sum, d) => sum + d, 0);
      const closest = !matches.length ? candidates.sort((a, b) => distance(a) - distance(b) || popular(a, b))[0] : null;
      return { matches, closest };
    },
    average(high) {
      const value = (high ? ordered.at(-1) : ordered[0])?.average;
      return { value, tied: ordered.filter((item) => item.average === value).map(({ row }) => row) };
    },
    disagreement, longest, oldest,
    actors: actors.filter((item) => item.films.size === actors[0].films.size),
    directors(from, to) {
      const indexes = to == null ? [from, ...Array.from({ length: members }, (_, i) => i).filter((i) => i !== from)] : [from, to];
      const ranks = directors.map(({ person, films }) => {
        const byMember = counts([...films.values()], indexes);
        // Rank against the typical other member, rather than penalizing a larger comparison group.
        const gap = byMember[0] - mean(byMember.slice(1));
        return { person, byMember, gap };
      }).filter(({ gap }) => gap > 0).sort((a, b) => b.gap - a.gap || b.byMember[0] - a.byMember[0] || a.person.name.localeCompare(b.person.name)).slice(0, 5);
      return { indexes, ranks, totals: counts(features, indexes) };
    },
  };
}
