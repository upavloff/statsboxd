import { filmIdentity, filmIndex } from './compare.js';
import { FILM_PART_BYTES, PARTY, PICK_KINDS, SIDES, UNSEEN_FROM, aloneOn, askedKey, bigFan, directorKey, evenMix, filmParts, kindFits, mixWeight, nameKey, nameKind, nameScore, needsFilms, partyRounds, roundFilm, sameRatings } from './party-rules.js';
import { untitled } from './shared-history.js';

const rating = (f) => Number.isFinite(f?.rating) && f.rating >= 0.5 && f.rating <= 5 ? f.rating : null;
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const validYear = (value) => Number.isSafeInteger(value) && value > 0;
const year = ({ film }) => [film.year, film.tmdb?.year].find(validYear);
const timedMovie = ({ film: { tmdb } }) => tmdb?.type === 'movie' && Number.isFinite(tmdb.runtime) && tmdb.runtime > 0
  && !tmdb.genres?.includes(10770);
// A feature film, as Statsboxd's people rankings count one: a movie of 40 minutes or more.
const feature = (row) => timedMovie(row) && row.film.tmdb.runtime >= 40;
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

// Every choice is a film by its title: a shared film TMDB has not named yet, which reads "TMDB <id>",
// is never offered, in the one-screen game or the party.
export function guessDeck(history, members, random = Math.random) {
  const choices = history.filter((row) => row.seen.size === members && row.ratings.every((r) => r != null) && year(row) && !untitled(row.film))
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
    // All four options must fit one 12-year window, and only the answer may match the clues.
    const pools = [], answerLabel = label(answer);
    for (let start = year(answer) - 12; start <= year(answer); start++) {
      const window = windows.get(start);
      if (!window || window.size < 4) continue;
      const distractors = [];
      for (const [key, row] of window) if (key !== answerLabel && !sameRatings(row, answer)) distractors.push(row);
      if (distractors.length >= 3) pools.push(distractors);
    }
    if (!pools.length) return [];
    const pool = pools[Math.floor(random() * pools.length)];
    const options = shuffle(pool, random).slice(0, 3);
    return [{ kind: 'guess', answer, options: shuffle([...options, answer], random) }];
  }), random);
}

// When a group was last asked about a film row: its number in `asked` (films by askedKey, a larger
// number for a later game), or -1 for a film it was never asked about.
const askedAt = (asked, row) => asked.get(askedKey(roundFilm(row))) ?? -1;

// Who rated it: one member's rating of a film, a star or more from every other member's rating of it
// wherever a film allows that, else the largest gap any film has. Films the group was never asked
// about come first, then the ones asked longest ago (`asked`, as gameDeck takes it); among those,
// films more members have seen, then films outside `avoid` (this deck's Guess the film answers), in
// random order among equals.
export function whoRounds(history, count, avoid = new Set(), random = Math.random, asked = new Map()) {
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
    .sort((a, b) => askedAt(asked, a.answer) - askedAt(asked, b.answer) || b.answer.seen.size - a.answer.seen.size
      || avoid.has(a.answer.id) - avoid.has(b.answer.id))
    .slice(0, count)
    .map(({ answer, picks }) => {
      const { member, value } = picks[Math.floor(random() * picks.length)];
      return { kind: 'who', answer, member, value };
    });
}

// Films, or directors, the group was never asked about first, then the ones asked longest ago
// (`asked`, as gameDeck takes it), in random order among equals.
const unaskedFirst = (rounds, key, asked, random) => shuffle(rounds, random).sort((a, b) => (asked.get(key(a)) ?? -1) - (asked.get(key(b)) ?? -1));

// Who is the bigger fan?: a director with a TMDB photo whose feature films one member has seen at
// least FAN_LEAD more of than every other member. The round's `answer` stands for the director, so
// a deck asks about each one once.
export function fanRounds(history, members, random = Math.random, asked = new Map()) {
  const rounds = people(history.filter(feature), 'directors').flatMap(({ person, films }) => {
    if (!person.photo) return [];
    const counts = Array.from({ length: members }, (_, member) => [...films.values()].filter((row) => row.seen.has(member)).length);
    const member = counts.indexOf(Math.max(...counts));
    return bigFan(counts, member) ? [{ kind: 'fan', answer: { id: `director:${person.id}` }, person, member, counts }] : [];
  });
  return unaskedFirst(rounds, ({ person }) => directorKey(person.name), asked, random);
}

// Who loved it alone? / Who hated it alone?: a titled film every member rated, one member's rating
// ODD_GAP stars or more above (loved), or below (hated), every other member's. A film with both, as
// any such film has for two members, asks one of them at random.
export function oddRounds(history, members, random = Math.random, asked = new Map()) {
  const rounds = history.flatMap((answer) => {
    if (members < 2 || !answer.film.tmdb?.poster || untitled(answer.film) || answer.ratings.some((r) => r == null)) return [];
    const picks = answer.ratings.flatMap((_, member) => SIDES.filter((side) => aloneOn(answer.ratings, member, side)).map((side) => ({ member, side })));
    if (!picks.length) return [];
    const { member, side } = picks[Math.floor(random() * picks.length)];
    return [{ kind: 'odd', answer, member, side }];
  });
  return unaskedFirst(rounds, ({ answer }) => askedKey(roundFilm(answer)), asked, random);
}

// Who hasn't seen it?, in a group of UNSEEN_FROM members or more: a titled film with a poster and at
// least FAMOUS_VOTES TMDB votes that every member but one logged, rated or not. The one who never
// logged it is the answer. A film missing from a history is no proof its member has not seen it (they
// may have seen it before using Letterboxd, or never marked it), so the reveal says they never logged
// it. Films the group was never asked about come first, then the ones asked longest ago, the films
// with the most TMDB votes first among each.
const FAMOUS_VOTES = 10000;
export function unseenRounds(history, members, asked = new Map()) {
  if (members < UNSEEN_FROM) return [];
  const rounds = history.flatMap((answer) => {
    if (answer.seen.size !== members - 1 || !answer.film.tmdb?.poster || untitled(answer.film) || !(answer.film.tmdb.votes >= FAMOUS_VOTES)) return [];
    return [{ kind: 'unseen', answer, member: answer.ratings.findIndex((_, i) => !answer.seen.has(i)) }];
  });
  return rounds.sort((a, b) => askedAt(asked, a.answer) - askedAt(asked, b.answer) || popular(a.answer, b.answer));
}

// Search only near the answer in each seat's sorted list. Taking candidates on both sides
// prevents a large history from turning each answer into a scan of the whole catalog.
function closeFilms(list, value, count) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid].value < value) lo = mid + 1;
    else hi = mid;
  }
  return list.slice(Math.max(0, lo - count), lo + count)
    .sort((a, b) => Math.abs(a.value - value) - Math.abs(b.value - value))
    .filter((film) => Math.abs(film.value - value) <= Math.log(2) / 2).slice(0, count);
}

function seenRounds(rows, players, answers, asked, random) {
  if (!answers) return [];
  const choices = rows.filter(({ film }) => film.tmdb?.type === 'movie' && film.tmdb.poster);
  const shared = choices.filter((row) => row.seen.size === players);
  const featured = unaskedFirst(shared.map((answer) => ({ kind: 'seen', answer })), ({ answer }) => askedKey(roundFilm(answer)), asked, random);
  if (answers === 'cash') return featured.map((round) => ({ ...round, options: [round.answer] }));
  const count = players === 2 ? 2 : 1;
  const popularity = (row) => Math.log(row.film.tmdb.popularity);
  const seats = Array.from({ length: players }, () => [[], []]);
  for (const row of choices) {
    const value = popularity(row);
    if (row.seen.size !== players - 1 || !Number.isFinite(value)) continue;
    const missed = row.ratings.findIndex((_, seat) => !row.seen.has(seat));
    seats[missed][Number(askedAt(asked, row) >= 0)].push({ row: { ...row, missed }, value });
  }
  for (const lists of seats) for (const list of lists) list.sort((a, b) => a.value - b.value);
  return featured.flatMap((round) => {
    const center = popularity(round.answer);
    if (!Number.isFinite(center)) return [];
    const bySeat = seats.map((lists) => lists.flatMap((list) => closeFilms(list, center, count)).slice(0, count));
    const best = (a, b) => Number(askedAt(asked, a.row) >= 0) - Number(askedAt(asked, b.row) >= 0)
      || Math.abs(a.value - center) - Math.abs(b.value - center);
    const first = bySeat.flatMap((list) => list.slice(0, 1)).sort(best);
    if (players === 2 && first.length === 2) first.push(...bySeat.flatMap((list) => list.slice(1)).sort(best).slice(0, 1));
    if (first.length < 3) return [];
    const options = [round.answer, ...first.slice(0, 3).map(({ row }) => row)];
    return [{ ...round, options: shuffle(options, random) }];
  });
}

// The name rounds, where each player names a film (public/party-rules.js nameScore), asked whenever
// the party's `films` (partyFilms) hold an answer that keeps the round's rule:
//   most5   once a film has 5★ from a player;
//   lowest  once a film has enough raters;
//   exact   one round for each N★ (1★ to 5★ by half-stars) once a film every player rated exists.
// A round whose films keeping the rule all score the same is `tied`: those films tie with each other,
// though a player who names one can still be the only one keeping the rule. The order is a
// preference: rounds the group was not asked before come first (unaskedFirst), then, within that,
// rounds that are not tied, then for exact the N★ whose best film is nearest for everyone (Paper
// Tiger at 3.5★ and 2.5★ is half a star from 3★ ahead of one whose best is a star away).
// The round's `answer` stands for its question, so a deck asks each once.
const HALF_STARS = Array.from({ length: 9 }, (_, i) => 1 + i / 2);
export function nameRounds(films, members, kind, random = Math.random, asked = new Map()) {
  if (members < 2) return [];
  const ratings = films.map(([, , r]) => r);
  // The lowest and highest score of the films keeping the round's rule, or null when none does. A
  // reduce, not Math.min(...scores): a catalog of PARTY.filmsMost films is past what a call's
  // arguments safely hold.
  const range = (question) => ratings.reduce((seen, r) => {
    const score = nameScore(question, r);
    if (score === null) return seen;
    return seen ? { low: Math.min(seen.low, score), high: Math.max(seen.high, score) } : { low: score, high: score };
  }, null);
  const near = new Map();
  const rounds = (kind === 'exact' ? HALF_STARS : [undefined]).flatMap((value) => {
    const seen = range({ kind, value });
    if (!seen) return [];
    near.set(value, seen.low);
    return [{ kind, ...(kind === 'exact' && { value }), answer: { id: `name:${nameKey({ kind, value })}` }, tied: seen.low === seen.high }];
  });
  const tier = (r) => asked.get(nameKey(r)) ?? -1;
  return unaskedFirst(rounds, nameKey, asked, random).sort((a, b) => tier(a) - tier(b) || a.tied - b.tied || near.get(a.value) - near.get(b.value));
}

// The films a party's name rounds accept (public/party-rules.js validFilms), the one catalog its
// rounds are chosen, suggested and scored from: every titled film any member logged (`histories`,
// each member's films), with each member's rating of it. Films are found again as the comparison
// finds them (compare.js filmIndex): TMDB records decide, so two films sharing a title and year stay
// two, and a title and year with no record joins the one film that carries them. Films that share a
// title and year carry a label telling them apart, never a rating: their directors, numbered (#1,
// #2) where another of them has the same directors or none are known.
export const partyFilms = (histories) => partyCatalog(histories).films;
// The same films, with `filmAt`, the place among them of a film a member logged (-1 for none), so a
// film round finds its answer among them for a typed answer. With `everyone`, keep only films
// every member rated.
export function partyCatalog(histories, { everyone = false, seen = false, markShared = false } = {}) {
  const index = filmIndex(), found = [], entries = new Map();
  const logged = histories.flatMap((films, member) => films.filter((film) => film.name && !untitled(film)).map((film) => ({ film, member })));
  // Films with a record come first, so a title alone cannot join two records into one film.
  for (const { film, member } of [...logged.filter((l) => filmIdentity(l.film)), ...logged.filter((l) => !filmIdentity(l.film))]) {
    let entry = filmIdentity(film) ? index.get(film) : index.find(film);
    if (!entry) found.push(entry = { film, ratings: Array(histories.length).fill(null), ...(seen && { seen: new Set() }) });
    else if ((!entry.film.tmdb && film.tmdb) || (seen && !entry.film.tmdb?.poster && film.tmdb?.poster)) entry.film = film;
    entry.seen?.add(member);
    entry.ratings[member] ??= rating(film);
    index.add(film, entry);
    entries.set(film, entry);
  }
  const catalog = everyone ? found.filter(({ ratings }) => ratings.every((r) => r !== null)) : found;
  const titled = catalog.map(({ film }) => ({ name: film.name, year: year({ film }) ?? null }));
  const groups = new Map(), labels = [];
  titled.forEach((film, i) => {
    if (!groups.has(askedKey(film))) groups.set(askedKey(film), []);
    groups.get(askedKey(film)).push(i);
  });
  for (const same of groups.values()) {
    if (same.length < 2) continue;
    const credits = same.map((i) => (catalog[i].film.tmdb?.directors || []).slice(0, 2).map((d) => d.name).join(', ').slice(0, 120));
    const numbered = new Map();
    same.forEach((i, k) => {
      const by = credits[k];
      if (by && credits.indexOf(by) === credits.lastIndexOf(by)) labels[i] = by;
      else {
        numbered.set(by, (numbered.get(by) || 0) + 1);
        labels[i] = `${by ? `${by} ` : ''}#${numbered.get(by)}`;
      }
    });
  }
  const places = new Map(catalog.map((entry, i) => [entry, i]));
  const films = catalog.map(({ ratings }, i) => {
    const { name, year: made } = titled[i];
    if (markShared && catalog[i].seen.size === histories.length && catalog[i].film.tmdb?.type !== 'tv') return [name, made, ratings, labels[i] ?? null, true];
    return labels[i] ? [name, made, ratings, labels[i]] : [name, made, ratings];
  });
  const creditNames = (group) => [...new Set((group ?? []).map(({ name }) => name).filter((name) => typeof name === 'string' && name.trim() && name.length <= 300))];
  const credits = catalog.map(({ film }) => [creditNames(film.tmdb?.directors), creditNames(film.tmdb?.cast?.slice(0, 3))]);
  return { films, credits, filmAt: (film) => places.get(entries.get(film)) ?? -1,
    seenRows: seen ? catalog.map((entry, id) => ({ ...entry, id: exportIdentity(entry.film), label: labels[id] })) : [] };
}

// Game night's deck: the `kinds` asked for (a party's ticked kinds, the pick kinds on the comparison
// page) take turns according to the mix, in an order shuffled for each deck. A kind with no round
// left drops out of the turn. No film, or director, is asked about twice. `asked` holds the films this group of
// players was already asked, each with a number that is larger for a later game: each kind asks
// first, in random order, about films the group was never asked about, then about the ones asked
// longest ago, so the same players get new questions for as long as their histories have them.
// The name kinds ask about a party's `films` (partyFilms).
export function gameDeck(history, members, random = Math.random, { kinds = PICK_KINDS, asked = new Map(), films = [], mix, seen = [], preferGuessRepeats = false } = {}) {
  const guesses = kinds.includes('guess')
    ? guessDeck(history, members, random).sort((a, b) => askedAt(asked, a.answer) - askedAt(asked, b.answer)) : [];
  const lists = {
    guess: () => guesses,
    who: () => whoRounds(history, Infinity, new Set(guesses.map(({ answer }) => answer.id)), random, asked),
    fan: () => fanRounds(history, members, random, asked),
    odd: () => oddRounds(history, members, random, asked),
    unseen: () => unseenRounds(history, members, asked),
    seen: () => seen.slice(),
    most5: () => nameRounds(films, members, 'most5', random, asked),
    lowest: () => nameRounds(films, members, 'lowest', random, asked),
    exact: () => nameRounds(films, members, 'exact', random, asked),
  };
  const turns = shuffle(Object.keys(lists).filter((kind) => kinds.includes(kind)), random)
    .map((kind) => {
      const rounds = lists[kind]();
      return { kind, rounds, weight: mixWeight(mix, kind), credit: 0, tied: !!rounds[0]?.tied, played: false };
    }).sort((a, b) => a.tied - b.tied);
  const used = new Set(), deck = [], even = evenMix(mix, kinds.filter((kind) => kindFits(kind, members)));
  let active = turns;
  while (active.length) {
    active = active.filter(({ rounds }) => {
      while (rounds.length && used.has(rounds[0].answer.id)) rounds.shift();
      return rounds.length;
    });
    if (!active.length) break;
    // Keep the original cyclic order for Even: removing a kind must not shift another kind's turn.
    // The default mix prefers fresh ratings puzzles after each playable kind has had its first turn.
    const guessAt = even && preferGuessRepeats && active.every(({ played }) => played)
      ? active.findIndex(({ kind }) => kind === 'guess') : -1;
    const chosen = even ? active.splice(Math.max(0, guessAt), 1)[0] : weightedTurn(active);
    const round = chosen.rounds.shift();
    if (round.kind === 'seen') chosen.rounds.length = 0;
    chosen.played = true;
    used.add(round.answer.id);
    deck.push(round);
    if (even) active.push(chosen);
  }
  return deck;
}

// Smooth weighted round-robin: each active kind accrues credit, and the winner gives up the total.
// Equal credits use the shuffled order; tied openings wait until the clearer kinds play.
function weightedTurn(active) {
  const opening = active.some(({ tied, played }) => !tied && !played);
  let chosen, total = 0;
  for (const turn of active) {
    total += turn.weight;
    turn.credit += turn.weight;
    if (opening && turn.tied) continue;
    if (!chosen || turn.credit > chosen.credit) chosen = turn;
  }
  chosen.credit -= total;
  return chosen;
}

// A deck made without the players' films.
const NO_FILMS = { films: [], credits: [], filmAt: () => -1, seenRows: [] };
// The party deck the host's browser makes for `histories` (each player's films, in seat order): at
// most `most` rounds of the ticked `kinds` for the answer setting `answers` (partyRounds), and the
// films the room keeps for its name rounds and typed Guess the film and shared-film answers.
// Name rounds, and Guess the film where Cash may name its answer, need every film the players logged
// (partyCatalog). Histories past what the room keeps (PARTY.filmsMost films, PARTY.filmsBytes as
// sent) play the other ticked kinds instead, and Guess the film with only the films every player
// rated: its answer and every film rated as the answer was are among them, so typed words match and
// picks score by the same rules, and the films left out could never be right. When even those are
// past the room's limits, Guess the film plays only where it needs no film.
export function partyDeck(histories, { kinds, mix, answers = null, most, asked = new Map(), random = Math.random }) {
  const players = histories.length, history = gameHistory(histories);
  const typedGuess = kinds.includes('guess') && needsFilms([{ kind: 'guess' }], answers);
  const hasSeen = kinds.includes('seen');
  const typedSeen = hasSeen && needsFilms([{ kind: 'seen' }], answers);
  const catalog = kinds.some(nameKind) || typedGuess || hasSeen ? partyCatalog(histories, { seen: hasSeen, markShared: typedSeen }) : NO_FILMS;
  const seen = hasSeen ? seenRounds(catalog.seenRows, players, answers, asked, random) : [];
  const deckOf = (ticked, { films, filmAt }) => partyRounds(gameDeck(history, players, random, { kinds: ticked, asked, films, seen, mix, preferGuessRepeats: hasSeen }), most,
    { answers, players, films, filmAt, random });
  // The films in parts, or null past the room's limits.
  const kept = ({ films, credits }) => {
    if (films.length > PARTY.filmsMost) return null;
    const fits = (parts) => parts.every(({ bytes }) => bytes <= FILM_PART_BYTES)
      && parts.reduce((sum, part) => sum + part.bytes, 0) <= PARTY.filmsBytes;
    const enriched = filmParts(films, undefined, credits);
    if (fits(enriched)) return enriched;
    // Optional credits must not make otherwise playable rounds disappear.
    const bare = filmParts(films);
    return fits(bare) ? bare : null;
  };
  const rounds = deckOf(kinds, catalog), parts = needsFilms(rounds, answers) ? kept(catalog) : [];
  if (parts) return { rounds, parts };
  // Filtered shared titles would reveal which films are valid in Cash, even without membership flags.
  const remaining = kinds.filter((kind) => !nameKind(kind) && !(kind === 'seen' && typedSeen));
  if (typedGuess) {
    const rated = partyCatalog(histories, { everyone: true });
    const ratedParts = kept(rated);
    if (ratedParts) {
      const left = deckOf(remaining, rated);
      return { rounds: left, parts: needsFilms(left, answers) ? ratedParts : [] };
    }
  }
  return { rounds: deckOf(remaining.filter((kind) => !(kind === 'guess' && typedGuess)), NO_FILMS), parts: [] };
}

// The ids a round offers and the right one: four films in Guess the film, every member in the
// other kinds.
const offer = (round) => round.kind === 'guess'
  ? { ids: round.options.map(({ id }) => id), right: round.answer.id }
  : { ids: (round.counts ?? round.answer.ratings).map((_, member) => member), right: round.member };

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
  const features = history.filter(feature);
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
