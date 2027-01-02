// A live Game night party's rules: who may join, when the game starts, what each round accepts,
// how it scores and what each player may see. No DOM and no storage: the relay's room
// (worker/party.js) keeps one state object and calls these functions, and the page reads its
// snapshots with the same `standings`. Times are milliseconds since 1970, from the room's clock.
const answerRevealMs = 4200;

export const PARTY = {
  minPlayers: 2,
  maxPlayers: 6,
  minRounds: 1,
  maxRounds: 50,
  // The round count a new party starts with, and the one a party made before the host chose its rounds plays.
  defaultRounds: 10,
  answerMs: 20000,
  // A round where each player names a film lasts longer: they type, look through the suggestions and lock one.
  nameMs: 45000,
  answerRevealMs,
  revealMs: answerRevealMs + 6000,
  // A right answer's points, and the fastest right answer's in a room of `fastFrom` seats or more.
  rightPoints: 10,
  fastestPoints: 14,
  fastFrom: 4,
  // A right answer's points by the way it was given when each player chooses (ANSWERS each): typed
  // (Cash), one of four (Square) or one of two (Duo). A blind guess is worth 1.5 either way.
  modePoints: { cash: 10, square: 6, duo: 3 },
  // The fastest right answer earns this many times its own points, rounded: 14 for 10.
  fastFactor: 1.4,
  countdownMs: 3000,
  lifeMs: 2 * 3600e3,
  photoBytes: 20480,
  photoSide: 96,
  // The largest message the host sends, in UTF-8 bytes: its deck, or one part of the films the deck's
  // name rounds accept (filmParts). Half the 1 MiB a WebSocket message to a Worker may carry, and a
  // quarter of the 2 MB a Durable Object keeps in one row, where the room keeps each part.
  hostBytes: 512 * 1024,
  // The films a deck's name rounds accept, sent in parts: six players' histories of ten thousand
  // distinct films each, and at most filmsBytes of them as the host sends them.
  filmsMost: 60000,
  filmsBytes: 8 * 1024 * 1024,
};

// Party codes are 8 characters of Crockford's base 32: no I, L, O or U, so a typed O reads as 0 and
// an I or L as 1. 32 characters keep each random byte's low five bits uniform.
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
export const newCode = (bytes) => Array.from(bytes.slice(0, 8), (b) => CODE_ALPHABET[b & 31]).join('');
export function readCode(typed) {
  const code = String(typed || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return CODE.test(code) ? code : null;
}
export const showCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

const PHASES = new Set(['lobby', 'countdown', 'round', 'reveal', 'final']);

// The kinds of question a party may ask, in the order Game options lists them: Guess the film, Who
// rated it, Who is the bigger fan?, Who loved it alone? (or hated it alone) and Who hasn't seen it?,
// where players pick one of the choices shown, then the name rounds (NAME_KINDS), where each player
// names a film: the film most of them gave 5★, a film at least three of them rated with the lowest
// average, and a film they all gave N★. A party plays the kinds its host ticked, every kind unless
// they untick some. A party made before the host chose its kinds, and a page from before then, asks
// the two kinds there were (FIRST_KINDS). The comparison page's one-screen Game night plays the pick
// kinds only (PICK_KINDS); the name and viewing-history questions are party-only.
export const NAME_KINDS = ['most5', 'lowest', 'exact'];
export const KINDS = ['guess', 'who', 'fan', 'odd', 'unseen', 'seen', ...NAME_KINDS];
export const FIRST_KINDS = ['guess', 'who'];
export const nameKind = (kind) => NAME_KINDS.includes(kind);
export const PICK_KINDS = KINDS.filter((kind) => !nameKind(kind) && kind !== 'unseen' && kind !== 'seen');
// These pick rounds carry their own films, rather than seats or catalog choices.
const filmOptionsKind = (kind) => kind === 'guess' || kind === 'seen';
export const seatKind = (kind) => !filmOptionsKind(kind) && !nameKind(kind);

// How players answer, as the host sets it in Game options (ANSWERS): each player chooses Duo, Square
// or Cash on each round, after reading its question ('each'), or every round plays Square ('square')
// or Cash ('cash'). Duo offers two choices, Square four (every player when there are fewer), Cash a
// typed film or player with suggestions. A new party starts on DEFAULT_ANSWERS. A party made before
// this setting, or by a page from before it, has none (answersOf null) and plays as parties did:
// four films in Guess the film, every player in the player rounds and a typed film in the name rounds.
export const ANSWERS = ['each', 'square', 'cash'];
export const MODES = ['duo', 'square', 'cash'];
export const DEFAULT_ANSWERS = 'square';
export const answersOf = (state) => state.answers ?? null;
// The film rounds (Guess the film and the name rounds) offer films; the others offer the players.
export const filmKind = (kind) => !seatKind(kind);
// A player round in a party of two has two possible answers: with Duo, Square or Cash on each answer
// it shows both to everyone and plays as Duo; Square only shows both, and Cash only stays typed.
export const twoAnswers = (kind, players) => seatKind(kind) && players === 2;
export const initialMode = (kind, players, answers) => answers !== 'each' ? answers : twoAnswers(kind, players) ? 'duo' : null;
// A right answer's points in `mode` under setting `answers`, and the fastest right answer's.
export const modePoints = (answers, mode) => (answers === 'each' ? PARTY.modePoints[mode] : PARTY.rightPoints);
export const fastPoints = (points) => Math.round(points * PARTY.fastFactor);
// What a party's rounds hold for `answers`: Square's and Duo's choices, and Guess the film's answer
// among the deck's films for Cash (needsFilms).
const needsSquare = (answers) => answers === 'each' || answers === 'square';
const needsDuo = (answers) => answers === 'each';
const needsCash = (answers) => answers === 'each' || answers === 'cash';
// The choice lists a round holds under `answers`, the only ones the room reads, checks and keeps:
// Square's and Duo's where the setting plays them, except Guess the film's Square, which is its four
// options (as is the shared-film round’s), and a player round in a party of two, which offers both players.
const choiceLists = (kind, answers, players) => (!answers || twoAnswers(kind, players) ? []
  : [...(needsSquare(answers) && !filmOptionsKind(kind) ? ['square'] : []), ...(needsDuo(answers) ? ['duo'] : [])]);
// How long a round lasts: a film round where Cash is possible gives time to type, look through the
// suggestions and lock one; a party made before the setting gives it to its name rounds.
export const roundMs = (kind, answers) => (answers ? filmKind(kind) && needsCash(answers) : nameKind(kind)) ? PARTY.nameMs : PARTY.answerMs;

// Who is the bigger fan?: the answer has seen at least FAN_LEAD more of a director's feature films
// than every other player. Who loved it alone?: the answer rated a film at least ODD_GAP stars above
// every other player's rating; Who hated it alone?: that far below.
export const FAN_LEAD = 2;
export const ODD_GAP = 1.5;
export const SIDES = ['loved', 'hated'];
const others = (values, seat) => values.filter((_, i) => i !== seat);
export const bigFan = (counts, seat) => others(counts, seat).every((count) => counts[seat] - count >= FAN_LEAD);
export const aloneOn = (ratings, seat, side) => others(ratings, seat).every((value) => (side === 'loved' ? ratings[seat] - value : value - ratings[seat]) >= ODD_GAP);
// Who hasn't seen it?: a well-known film every player but one logged, the answer being the one who
// did not. It needs UNSEEN_FROM players or more, so that the film is one most of the group has seen;
// Game options shows its tick only from that many players (kindFits).
export const UNSEEN_FROM = 4;
export const kindFits = (kind, players) => kind !== 'unseen' || players >= UNSEEN_FROM;
// The name rounds' rules. A named film's number, from each player's rating of it (null for none), or
// null when the film breaks the round's rule, and so scores nothing:
//   most5   how many players gave it 5★; a film nobody gave 5★ breaks the rule. Most wins.
//   lowest  the average of the players who rated it; fewer than three raters (in a party of two,
//           fewer than both) break the rule. Lowest wins.
//   exact   the largest distance from the round's N★ among the players, so 1★, 3★ and 5★ is no 3★
//           film; a player who has not rated it breaks the rule. Lowest wins.
// Ratings are half-stars, so sums are exact and equal averages compare equal.
export const lowestRaters = (players) => Math.min(3, players);
export const higherWins = (kind) => kind === 'most5';
export const exactStars = (value) => typeof value === 'number' && value >= 1 && value <= 5 && Number.isInteger(value * 2);
export function nameScore(round, ratings) {
  const given = ratings.filter((r) => r !== null);
  if (round.kind === 'most5') return given.filter((r) => r === 5).length || null;
  if (round.kind === 'lowest') return given.length >= lowestRaters(ratings.length) ? given.reduce((sum, r) => sum + r, 0) / given.length : null;
  if (round.kind === 'exact') return given.length === ratings.length ? Math.max(...given.map((r) => Math.abs(r - round.value))) : null;
  return null;
}
// Which seats' numbers (nameScore, null for no answer or a broken rule) are the round's best; ties all are.
export function bestScores(kind, scores) {
  const valid = scores.filter((score) => score !== null);
  const best = valid.length ? (higherWins(kind) ? Math.max(...valid) : Math.min(...valid)) : null;
  return scores.map((score) => score !== null && score === best);
}

// A list of kinds the room takes: at least one, each known, none twice.
export const validKinds = (kinds) => Array.isArray(kinds) && kinds.length > 0 && kinds.every((kind) => KINDS.includes(kind)) && new Set(kinds).size === kinds.length;
export const MIX = { min: 1, max: 5, even: 3 };
export const mixWeight = (mix, kind) => mix?.[kind] ?? MIX.even;
export const evenMix = (mix, kinds) => kinds.every((kind) => mixWeight(mix, kind) === mixWeight(mix, kinds[0]));
export const validMix = (mix) => !!mix && typeof mix === 'object' && !Array.isArray(mix)
  && Object.entries(mix).every(([kind, weight]) => KINDS.includes(kind) && validCount(weight, MIX.min, MIX.max));
// Missing entries are weight 3, including every entry in a room made before the mix setting.
const keptMix = (mix) => Object.fromEntries(KINDS.filter((kind) => mixWeight(mix, kind) !== MIX.even)
  .map((kind) => [kind, mix[kind]]));
export const validAnswers = (answers) => ANSWERS.includes(answers);

// `rounds` is the most rounds the host asked for; the game plays fewer when the histories make fewer.
// `scale` marks a party scored 10 or 14 a right answer; a party made before it has none and keeps
// one point a right answer to its end, so its totals never mix scales. `ready` holds each seat's
// Ready, which a player sets in the lobby; the game starts once every seat has it.
export function createParty({ code, user, key, expected, rounds = PARTY.defaultRounds, kinds = KINDS, answers, mix, now }) {
  return {
    v: 1, code, created: now, expires: now + PARTY.lifeMs, expected, rounds, kinds: KINDS.filter((kind) => kinds.includes(kind)),
    ...(validAnswers(answers) && { answers }), ...(validMix(mix) && { mix: keptMix(mix) }), phase: 'lobby', rev: 1, scale: PARTY.rightPoints,
    seats: [{ user, key }], ready: [false], noRounds: 0, stuck: 0, deck: null, at: -1, opens: 0, deadline: 0, next: 0,
    picks: [], order: [], points: [0], streaks: [0], wins: [0], scored: null,
  };
}

export const expired = (state, now) => !state || now >= state.expires;

export const validCount = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
// A party made before the host chose its rounds plays as many as a party could then.
export const roundsOf = (state) => state.rounds ?? PARTY.defaultRounds;
// A party made before the host chose its kinds asks the two kinds there were then.
export const kindsOf = (state) => state.kinds ?? FIRST_KINDS;
// A party made before Ready counts every seat ready, so it starts as it did, once everyone is connected.
export const isReady = (state, seat) => !state.ready || state.ready[seat] === true;

// `key` is the hash of the rejoin token the player presented (null for none), `fresh` the hash of
// a new token for a new seat. A username already seated takes its seat back only with its token,
// and a new seat never takes a token another seat holds: a connection finds its seat by token alone
// (seatOf).
export function joinParty(state, { user, key, fresh }, now) {
  if (expired(state, now)) return { error: 'no_room' };
  const at = state.seats.findIndex((seat) => seat.user === user);
  if (at >= 0) return key && state.seats[at].key === key ? { seat: at } : { error: 'taken' };
  if (seatOf(state, fresh) >= 0) return { error: 'taken' };
  if (state.phase !== 'lobby') return { error: 'started' };
  if (state.seats.length >= state.expected) return { error: 'full' };
  state.seats.push({ user, key: fresh });
  for (const list of [state.points, state.streaks]) list.push(0);
  state.ready?.push(false);
  state.wins?.push(0);
  state.rev++;
  return { seat: state.seats.length - 1, joined: true };
}

export const seatOf = (state, key) => (key ? state.seats.findIndex((seat) => seat.key === key) : -1);
export const isHost = (seat) => seat === 0;

// The host corrects the headcount in the lobby: no lower than the seats taken or two.
export function setExpected(state, seat, n) {
  if (!isHost(seat) || state.phase !== 'lobby' || !validCount(n, Math.max(PARTY.minPlayers, state.seats.length), PARTY.maxPlayers) || n === state.expected) return false;
  state.expected = n;
  state.rev++;
  return true;
}

// The host corrects the round count in the lobby. A new roster revision drops a deck already made
// for the old count, so the host's browser makes it again.
export function setRounds(state, seat, n) {
  if (!isHost(seat) || state.phase !== 'lobby' || !validCount(n, PARTY.minRounds, PARTY.maxRounds) || n === roundsOf(state)) return false;
  state.rounds = n;
  state.rev++;
  return true;
}

// The host ticks the kinds of question the party asks, in the lobby; like a new round count, a new
// list asks for a new deck.
export function setKinds(state, seat, kinds) {
  if (!isHost(seat) || state.phase !== 'lobby' || !validKinds(kinds)) return false;
  const next = KINDS.filter((kind) => kinds.includes(kind));
  if (next.join() === kindsOf(state).join()) return false;
  state.kinds = next;
  state.rev++;
  return true;
}

// Changing the mix invalidates a deck being made for the old weights, just like changing the ticks.
export function setMix(state, seat, mix) {
  if (!isHost(seat) || state.phase !== 'lobby' || !validMix(mix)
    || KINDS.every((kind) => mixWeight(mix, kind) === mixWeight(state.mix, kind))) return false;
  state.mix = keptMix(mix);
  state.rev++;
  return true;
}

// The host sets how players answer, in the lobby. The deck's rounds hold what the setting plays (the
// choices of Square and Duo, the films Cash suggests), so a new setting asks for a new deck. A party
// made before the setting takes one too, and plays it from then on.
export function setAnswers(state, seat, answers) {
  if (!isHost(seat) || state.phase !== 'lobby' || !validAnswers(answers) || answers === answersOf(state)) return false;
  state.answers = answers;
  state.rev++;
  return true;
}

// A player says they are ready, or no longer are, in the lobby. Being ready asks nothing new of the
// host's browser, so the roster revision stays.
export function setReady(state, seat, ready) {
  if (state.phase !== 'lobby' || !state.ready || typeof ready !== 'boolean' || !(seat >= 0 && seat < state.seats.length) || state.ready[seat] === ready) return false;
  state.ready[seat] = ready;
  return true;
}

// The host's browser could not make the deck for roster revision `rev` (`stuck` true), or is trying
// again (false). Everyone's lobby then says so instead of showing the questions being prepared; a
// new roster revision clears it.
export function setStuck(state, seat, { rev, stuck } = {}) {
  if (!isHost(seat) || state.phase !== 'lobby' || rev !== state.rev || typeof stuck !== 'boolean') return false;
  const was = state.stuck === rev;
  state.stuck = stuck ? rev : 0;
  return was !== stuck;
}

export const gameOf = (state) => state.game ?? 1;

export function setReplay(state, seat, replay, now) {
  if (state.phase !== 'final' || typeof replay !== 'boolean' || !(seat >= 0 && seat < state.seats.length)) return false;
  const votes = state.replay ?? state.seats.map(() => false);
  if (votes[seat] === replay) return false;
  votes[seat] = replay;
  state.replay = votes;
  if (votes.every(Boolean)) newGame(state, votes, now);
  return true;
}

export function reopenLobby(state, seat, now) {
  if (!isHost(seat) || state.phase !== 'final') return false;
  newGame(state, state.seats.map((_, at) => !isHost(at) && !!state.replay?.[at]), now);
  return true;
}

function newGame(state, ready, now) {
  Object.assign(state, {
    phase: 'lobby', game: gameOf(state) + 1, rev: state.rev + 1, expires: now + PARTY.lifeMs, scale: PARTY.rightPoints, ready: ready.slice(),
    noRounds: 0, stuck: 0, deck: null, at: -1, opens: 0, deadline: 0, next: 0, picks: [], order: [], scored: null,
    points: state.seats.map(() => 0), streaks: state.seats.map(() => 0),
  });
  for (const key of ['replay', 'named', 'modes', 'said']) delete state[key];
}

// The room asks the host's browser for a deck once every expected player has a seat, is connected
// and is ready, unless that browser already found no round for this roster.
const everyoneHere = (state, online) => state.seats.length === state.expected && state.seats.every((_, seat) => online.has(seat));
const everyoneReady = (state) => state.seats.every((_, seat) => isReady(state, seat));
export const wantsDeck = (state, online) => state.phase === 'lobby' && everyoneHere(state, online) && everyoneReady(state) && state.noRounds !== state.rev;

const text = (value) => typeof value === 'string' && value.length > 0 && value.length <= 300;
const year = (value) => value === null || (Number.isSafeInteger(value) && value > 0 && value < 10000);
const rating = (value) => value === null || (typeof value === 'number' && value >= 0.5 && value <= 5 && Number.isInteger(value * 2));
const poster = (value) => typeof value === 'string' && /^\/[A-Za-z0-9_-]{1,80}\.(?:jpg|png)$/.test(value);
const film = (value) => !!value && text(value.name) && year(value.year);

// A round as the host's browser sends it. Guess the film: each player's rating of the answer, four
// titles and the answer's place among them, its poster shown only once revealed. Who rated it: the
// film and its poster, one player's rating, that player's seat, and every player's rating of it.
// Who is the bigger fan?: a director's name and photo, each player's count of their feature films
// and the seat of the one who has seen most. Who loved it alone? (`side` loved, or hated): the film
// and its poster, every player's rating of it and the seat of the one far from all the others. Who
// hasn't seen it?: the film and its poster, every player's rating of it and the seat of the one who
// never logged it, whose rating is null; only in a party of UNSEEN_FROM players or more. A name
// round holds only its kind, and for All gave N★ its N (`value`): the films it accepts and every
// player's rating of them come with the deck (validFilms), and the best answer is the players' to find.
// Which film have you all seen? carries the featured film and, when choices are offered, three
// decoys. Each carries its poster and missing seat (null for the featured film).
// A round also holds what its party's answer setting plays (answersOf), checked by validChoices:
// Square's and Duo's choices (`square`, `duo`), as seats in the player rounds, places among the four
// `options` in the film pick rounds (Square is all four) and places among the deck's films in the
// name rounds; and for Cash in a film pick round, the featured film's catalog place (`film`). The
// right answer is always among them; a player round in a party of two needs neither list.
const aSeat = (value, players) => Number.isInteger(value) && value >= 0 && value < players;
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const places = (list, size, valid) => Array.isArray(list) && list.length === size && list.every(valid) && new Set(list).size === size;
function validChoices(round, players, answers) {
  const { kind } = round, seats = seatKind(kind);
  const size = (mode) => (mode === 'duo' ? 2 : seats ? Math.min(4, players) : 4);
  const valid = seats ? (value) => aSeat(value, players) : filmOptionsKind(kind) ? (value) => aSeat(value, 4) : count;
  return choiceLists(kind, answers, players).every((mode) => places(round[mode], size(mode), valid) && (nameKind(kind) || round[mode].includes(round.answer)))
    && (!filmOptionsKind(kind) || !answers || !needsCash(answers) || count(round.film));
}
export function validRound(round, players, answers = null) {
  if (!round || typeof round !== 'object') return false;
  if (round.kind === 'seen') {
    const { answer, options } = round;
    const size = answers === 'cash' ? 1 : 4;
    if (!answers || !Array.isArray(options) || options.length !== size || !aSeat(answer, size)
      || !options.every((row, i) => film(row) && poster(row.poster) && (row.by === undefined || text(row.by))
        && (i === answer ? row.missed === null : aSeat(row.missed, players)))
      || new Set(options.map(({ name, year, by }) => JSON.stringify([name, year, by]))).size !== size
      || (size === 4 && new Set(options.filter((_, i) => i !== answer).map((row) => row.missed)).size !== Math.min(players, 3))) return false;
    return validChoices(round, players, answers);
  }
  return validQuestion(round, players) && validChoices(round, players, answers);
}
function validQuestion(round, players) {
  if (nameKind(round.kind)) return round.kind !== 'exact' || exactStars(round.value);
  if (!poster(round.poster)) return false;
  const { ratings } = round;
  if (round.kind === 'fan') {
    return !!round.person && text(round.person.name) && Array.isArray(round.counts) && round.counts.length === players
      && round.counts.every(count) && aSeat(round.answer, players) && bigFan(round.counts, round.answer);
  }
  if (!Array.isArray(ratings) || ratings.length !== players || !ratings.every(rating)) return false;
  if (round.kind === 'guess') {
    return ratings.every((r) => r !== null) && Array.isArray(round.options) && round.options.length === 4
      && round.options.every(film) && Number.isInteger(round.answer) && round.answer >= 0 && round.answer < 4;
  }
  if (round.kind === 'who') {
    return film(round.film) && rating(round.value) && round.value !== null && aSeat(round.answer, players)
      && ratings[round.answer] === round.value;
  }
  if (round.kind === 'odd') {
    return film(round.film) && SIDES.includes(round.side) && ratings.every((r) => r !== null) && aSeat(round.answer, players)
      && aloneOn(ratings, round.answer, round.side);
  }
  if (round.kind === 'unseen') return kindFits(round.kind, players) && film(round.film) && aSeat(round.answer, players) && ratings[round.answer] === null;
  return false;
}

// The films a deck with name rounds accepts, as the host's browser sends them: every titled film any
// player logged, as [name, year (null for none), ratings, label], `ratings` holding each player's
// rating in seat order (null for none) and `label`, only on films that share a title and year, what
// tells them apart (public/game-night.js partyFilms). Players see only names, years and labels
// (filmTitles) until a round is revealed. A fifth slot, present only for a shared log in a
// catalog used for the shared-film round, keeps that fact independent of ratings.
export function validFilms(films, players) {
  if (!Array.isArray(films) || !films.length || films.length > PARTY.filmsMost) return false;
  return films.every((entry) => validFilm(entry, players));
}
const validFilm = (entry, players) => Array.isArray(entry) && (entry.length === 3 || (entry.length === 4 && text(entry[3]))
    || (entry.length === 5 && (entry[3] === null || text(entry[3])) && entry[4] === true))
  && text(entry[0]) && year(entry[1]) && Array.isArray(entry[2]) && entry[2].length === players && entry[2].every(rating);
export const filmTitles = (films) => films.map(([name, year, , by]) => (by ? [name, year, by] : [name, year]));

// `films` (validFilms, or their filmTitles) in consecutive parts whose JSON is at most `most` UTF-8
// bytes, including any credit fields. Leave room for the message envelope. The people list in each
// part extends the earlier parts' list, so the director and cast references stay catalog-wide.
export const FILM_PART_BYTES = PARTY.hostBytes - 256;
const utf8 = new TextEncoder();
export function filmParts(films, most = FILM_PART_BYTES, credits = []) {
  const parts = [], people = new Map();
  const size = (value) => utf8.encode(JSON.stringify(value)).length;
  const creditFields = ',"credits":,"people":'.length;
  let part, filmBytes, creditBytes, peopleBytes, hasCredits;
  films.forEach((film, i) => {
    const names = [];
    const ref = (name) => {
      if (!people.has(name)) {
        people.set(name, people.size);
        names.push(name);
      }
      return people.get(name);
    };
    const credit = credits[i]?.some((group) => group.length) ? credits[i].map((group) => group.map(ref)) : null;
    const filmSize = size(film) + 1, creditSize = size(credit) + 1;
    const namesSize = names.reduce((sum, name) => sum + size(name) + 1, 0);
    const addedPeopleBytes = () => namesSize - (names.length && !part.people.length ? 1 : 0);
    if (!part || filmBytes + filmSize + (hasCredits || credit ? creditBytes + creditSize + peopleBytes + addedPeopleBytes() + creditFields : 0) > most) {
      parts.push(part = { from: i, films: [], credits: [], people: [], bytes: 0 });
      filmBytes = creditBytes = 1; // brackets, with each entry counted as if followed by a comma
      peopleBytes = 2; // the empty list; the first name takes no comma
      hasCredits = false;
    }
    hasCredits ||= !!credit;
    filmBytes += filmSize;
    creditBytes += creditSize;
    peopleBytes += addedPeopleBytes();
    part.films.push(film);
    part.credits.push(credit);
    part.people.push(...names);
    part.bytes = filmBytes + (hasCredits ? creditBytes + peopleBytes + creditFields : 0);
  });
  return parts.map(({ credits, people, ...part }) => credits.some(Boolean) ? { ...part, credits, people } : part);
}

// The films a page holds from the room's parts (filmParts): `coming` with `part` added when it follows
// them, `part` alone when it is the first, and `coming` unchanged for any other part.
export const addPart = (coming, part) => (part.from === 0 ? part.films.slice() : part.from === coming.length ? coming.concat(part.films) : coming);

// One part of the films a deck's name rounds will accept (filmParts), which the room keeps until the
// deck comes: from the host, while the room asks for that roster revision's deck, in order from the
// first film (`kept` films already kept for `rev`, or 0 to start over), and never past filmsMost.
const validCredits = (films, credits, people) => (credits === undefined && people === undefined)
  || (Array.isArray(people) && people.every(text) && Array.isArray(credits) && credits.length === films.length
    && credits.every((credit) => credit === null || (Array.isArray(credit) && credit.length === 2
      && credit.every(Array.isArray) && credit[1].length <= 3
      && credit.every((group) => group.every((i) => Number.isInteger(i) && i >= 0)))));
export function validPart(state, seat, { rev, from, films, credits, people } = {}, online, kept) {
  return isHost(seat) && wantsDeck(state, online) && rev === state.rev && (from === 0 || from === kept)
    && Array.isArray(films) && films.length > 0 && from + films.length <= PARTY.filmsMost
    && films.every((entry) => validFilm(entry, state.seats.length)) && validCredits(films, credits, people);
}

// Match each word against a title, year, label or credit, ignoring case and accents. Keep the
// existing title ranking, then label/year matches, then matches needing a credit. Only the last
// group gets a credit line; use the person who matched the most words not already in the label.
const fold = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function filmFinder(titles, credits = [], people = []) {
  const names = people.map((name) => ({ name, key: fold(name) }));
  const films = titles.map(([name, year, by], at) => ({ at, name, title: fold(name), label: fold(`${name} ${year ?? ''} ${by ?? ''}`),
    people: (credits[at] ?? []).flatMap((group, i) => group.flatMap((ref) => names[ref] ? [{ ...names[ref], role: i === 0 ? 'director' : 'actor' }] : [])),
  }));
  return (typed, most, locale) => {
    const text = fold(typed.trim()), words = text.split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return films.flatMap((film) => {
      const missing = words.filter((word) => !film.label.includes(word));
      if (!missing.length) return [{ film, rank: film.title.startsWith(text) ? 0 : film.title.includes(text) ? 1 : 2 }];
      if (!missing.every((word) => film.people.some(({ key }) => key.includes(word)))) return [];
      let credit, best = 0;
      for (const person of film.people) {
        const hits = missing.filter((word) => person.key.includes(word)).length;
        if (hits > best) { credit = { name: person.name, role: person.role }; best = hits; }
      }
      return [{ film, rank: 3, credit }];
    }).sort((a, b) => a.rank - b.rank || a.film.name.localeCompare(b.film.name, locale))
      .slice(0, most).map(({ film, credit }) => ({ at: film.at, credit }));
  };
}

const named = ({ name, year }) => ({ name, year });
const seenOption = ({ name, year, by, poster }) => ({ name, year, ...(by && { by }), poster });
// A film of the deck's films (validFilms) as players read it: its title, year and label.
const filmName = ([name, year, , by]) => ({ name, year, ...(by && { by }) });
// A name round's question as every boundary passes it on: its kind's own fields, All gave N★'s N.
const nameQuestion = (round) => (round.kind === 'exact' ? { value: round.value } : {});
const nameQuestions = (shape = nameQuestion) => Object.fromEntries(NAME_KINDS.map((kind) => [kind, shape]));
const COPY = {
  guess: (round) => ({ options: round.options.map(named) }),
  seen: (round) => ({ options: round.options.map((option) => ({ ...seenOption(option), missed: option.missed })) }),
  who: (round) => ({ value: round.value, film: named(round.film) }),
  fan: (round) => ({ person: { name: round.person.name }, counts: round.counts.slice() }),
  odd: (round) => ({ side: round.side, film: named(round.film) }),
  unseen: (round) => ({ film: named(round.film) }),
  ...nameQuestions(),
};
// What the room keeps of a round's choices for its answer setting (choiceLists): seats and option
// places as they are, a name round's films with their places among the deck's films and their names,
// so a snapshot names them without the films; and for Cash in Guess the film the answer's place among
// the films, with its label when another film shares its title and year.
const choicesCopy = (round, answers, films, players) => ({
  ...Object.fromEntries(choiceLists(round.kind, answers, players).map((mode) => [mode, nameKind(round.kind) ? round[mode].map((at) => ({ at, ...filmName(films[at]) })) : round[mode].slice()])),
  ...(filmOptionsKind(round.kind) && answers && needsCash(answers) && { film: round.film, ...(films[round.film][3] && { by: films[round.film][3] }) }),
});
const copyRound = (round, answers, films, players) => ({ ...(nameKind(round.kind) ? { kind: round.kind, ...COPY[round.kind](round) } : { kind: round.kind, poster: round.poster, answer: round.answer,
  ...(round.ratings && { ratings: round.ratings.slice() }), ...COPY[round.kind](round) }), ...choicesCopy(round, answers, films, players) });

// The host's deck for roster revision `rev`, taken only while the room still asks for it: everyone
// expected seated, connected and ready. A deck for an older roster, or with a kind the host
// unticked, is dropped; an empty deck keeps the party in the lobby, which then says no round fits
// this group. A deck with a name round comes with the films it accepts (validFilms), which the room
// keeps beside its state, not in it (worker/party.js), and hands to `pick`.
// A deck needs the films too when Cash may name one in a film pick round.
export const needsFilms = (rounds, answers = null) => rounds.some((round) => nameKind(round.kind) || (filmOptionsKind(round.kind) && !!answers && needsCash(answers)));
// The players need the films' titles only where one of them may type a film: Cash in a film round,
// or a name round in a party from before the setting.
export const typesFilms = (rounds, answers = null) => rounds.some((round) => (answers ? filmKind(round.kind) && needsCash(answers) : nameKind(round.kind)));
// The deck's sender, roster revision and rounds, checked before anything reads its rounds or its films.
export const validDeck = (state, seat, { rev, rounds } = {}, online) => isHost(seat) && wantsDeck(state, online) && rev === state.rev
  && Array.isArray(rounds) && rounds.length <= roundsOf(state) && rounds.every((r) => validRound(r, state.seats.length, answersOf(state)) && kindsOf(state).includes(r.kind));
// A round's choices among the deck's films, read only from the lists validChoices checked: Guess the
// film's Cash answer is the film its four options name as the answer; a name round's Square and Duo
// each hold one film better than the others, which keeps the round's rule, the same best score in
// both, so exactly one choice is right and Duo's is as good as Square's.
function fitsFilms(round, answers, films, players) {
  if (!answers) return true;
  if (filmOptionsKind(round.kind)) {
    if (!needsCash(answers)) return true;
    const film = films[round.film], answer = round.options[round.answer];
    return !!film && film[0] === answer.name && film[1] === answer.year && (round.kind !== 'seen' || film[4] === true);
  }
  if (!nameKind(round.kind)) return true;
  const lists = choiceLists(round.kind, answers, players).map((mode) => round[mode]);
  if (!lists.every((list) => list.every((at) => at < films.length))) return false;
  const tops = lists.map((list) => {
    const scores = list.map((at) => nameScore(round, films[at][2])), best = bestScores(round.kind, scores);
    return best.filter(Boolean).length === 1 ? scores[best.indexOf(true)] : null;
  });
  return tops.every((top) => top !== null && top === tops[0]);
}
export function takeDeck(state, seat, deck = {}, now, online) {
  const { rev, rounds, films } = deck, answers = answersOf(state);
  if (!validDeck(state, seat, deck, online)) return false;
  if (needsFilms(rounds, answers) && !validFilms(films, state.seats.length)) return false;
  if (!rounds.every((round) => fitsFilms(round, answers, films, state.seats.length))) return false;
  if (!rounds.length) {
    state.noRounds = rev;
    return true;
  }
  state.deck = rounds.map((round) => copyRound(round, answers, films, state.seats.length));
  state.phase = 'countdown';
  state.opens = now + PARTY.countdownMs;
  return true;
}

// A name round also keeps each seat's named film with every player's rating of it (`named`), from
// the moment the room takes the pick, so the round can be scored and revealed without the films.
// A party with an answer setting keeps each seat's mode for the round (`modes`): the setting's own in
// Square only and Cash only; in Duo, Square or Cash on each answer, Duo for everyone in a round with
// two possible answers, and otherwise none until the player chooses (setMode). A pick round keeps each seat's answer (`said`) with
// whether it is right, as the reveal shows it.
function open(state, index, now) {
  const { kind } = state.deck[index], answers = answersOf(state), players = state.seats.length;
  state.at = index;
  state.phase = 'round';
  state.deadline = now + roundMs(kind, answers);
  state.picks = state.seats.map(() => null);
  state.order = [];
  if (nameKind(kind)) state.named = state.seats.map(() => null);
  else delete state.named;
  if (answers) {
    state.modes = state.seats.map(() => initialMode(kind, players, answers));
    if (nameKind(kind)) delete state.said;
    else state.said = state.seats.map(() => null);
  } else {
    delete state.modes;
    delete state.said;
  }
}

// In Duo, Square or Cash on each answer, a player chooses how they answer the open round once they
// have read its question, before its deadline, once: the room then sends them that mode's choices
// and nothing of the others.
export function setMode(state, seat, { round, mode } = {}, now) {
  if (state.phase !== 'round' || round !== state.at || now >= state.deadline || !state.modes || !(seat >= 0 && seat < state.seats.length)
    || state.modes[seat] !== null || !MODES.includes(mode)) return false;
  state.modes[seat] = mode;
  return true;
}

// The choices a seat's mode offers in the open round, as the round keeps them (choicesCopy): seats in a
// player round, both players in a party of two, places among the four options in Guess the film,
// films in a name round; null for Cash.
function modeChoices(round, mode, players) {
  if (mode === 'cash') return null;
  if (seatKind(round.kind)) return twoAnswers(round.kind, players) ? [0, 1] : round[mode];
  if (filmOptionsKind(round.kind)) return mode === 'square' ? [0, 1, 2, 3] : round.duo;
  return round[mode];
}
// What a seat answered in `mode`: `choice` is the place of its pick among the mode's choices in Duo
// and Square, and in Cash the typed player's seat or the typed film's place among the deck's `films`.
// A player round's or Guess the film's answer says whether it is right; a name round's is the film
// with every player's rating of it, scored when the round closes.
function answerOf(state, round, mode, choice, films) {
  const players = state.seats.length, list = modeChoices(round, mode, players);
  if (list && choice >= list.length) return null;
  if (seatKind(round.kind)) {
    const seat = list ? list[choice] : choice;
    return aSeat(seat, players) ? { seat, right: seat === round.answer } : null;
  }
  if (round.kind === 'guess') {
    if (list) return { ...named(round.options[list[choice]]), right: list[choice] === round.answer };
    // Players see only the answer's ratings, so a typed film any player rated exactly as they rated
    // the answer is right too.
    const film = films?.[choice];
    return film ? { ...filmName(film), right: choice === round.film || sameRatings({ ratings: film[2] }, round) } : null;
  }
  if (round.kind === 'seen') {
    if (list) return { ...filmLabel(round.options[list[choice]]), right: list[choice] === round.answer };
    const film = films?.[choice];
    return film ? { ...filmName(film), right: film[4] === true } : null;
  }
  const film = films?.[list ? list[choice].at : choice];
  return film ? { ...filmName(film), ratings: film[2].slice() } : null;
}

// What each seat earns: a winning answer (`wins`, by seat) earns the party's scale, and in a room of
// PARTY.fastFrom seats or more scored on the 10-point scale the first winning answer the room
// accepted (`order`, the seats in the order their picks were taken) earns PARTY.fastestPoints
// instead. Other answers earn nothing, and nobody is fastest when nobody wins.
// A party with an answer setting gives each winning seat its own mode's points (`points`, by seat),
// and the fastest PARTY.fastFactor times its own.
function awards({ wins, order, scale = 1, points = null }) {
  const gains = wins.map((win, seat) => (!win ? 0 : points ? points[seat] : scale));
  const fastest = (points || scale === PARTY.rightPoints) && wins.length >= PARTY.fastFrom ? order.find((seat) => wins[seat]) ?? -1 : -1;
  if (fastest >= 0) gains[fastest] = points ? fastPoints(points[fastest]) : PARTY.fastestPoints;
  return { gains, fastest };
}

// A pick round's winners picked its answer; a name round's named its best film (bestScores).
const namedScores = (round, named) => named.map((film) => (film ? nameScore(round, film.ratings) : null));
function winners(state) {
  const round = state.deck[state.at];
  if (nameKind(round.kind)) return bestScores(round.kind, namedScores(round, state.named));
  return state.said ? state.said.map((said) => !!said?.right) : state.picks.map((pick) => pick === round.answer);
}

// Scores the round and keeps what its reveal draws: the totals before it, each seat's gain, the
// fastest seat (-1 for none) and when it closed, which the reveal's beats count from.
function close(state, now) {
  const answers = answersOf(state), points = state.modes && state.modes.map((mode) => (mode ? modePoints(answers, mode) : 0));
  const { gains, fastest } = awards({ wins: winners(state), order: state.order ?? [], scale: state.scale, points });
  const before = state.points.slice();
  gains.forEach((gain, seat) => {
    state.points[seat] += gain;
    state.streaks[seat] = gain ? state.streaks[seat] + 1 : 0;
  });
  state.scored = { at: state.at, closed: now, before, gains, fastest };
  const last = state.at === state.deck.length - 1;
  state.phase = last ? 'final' : 'reveal';
  state.next = last ? 0 : now + PARTY.revealMs;
  if (last) countWins(state);
}

function countWins(state) {
  const wins = state.seats.map((_, seat) => state.wins?.[seat] ?? 0);
  for (const { seat, rank } of standings(state.points)) if (rank === 1) wins[seat]++;
  state.wins = wins;
}

// Moves the party along the clock: the countdown opens round one, a round's deadline reveals it,
// and a reveal opens the next round. Round one opens only with everyone expected connected (`online`
// holds the connected seats); otherwise the party goes back to the lobby under a new roster revision,
// so the host's browser is asked for a deck again once they all are. Answers whether anything changed.
export function tick(state, now, online) {
  let changed = false;
  for (;;) {
    if (state.phase === 'countdown' && now >= state.opens) {
      if (everyoneHere(state, online)) open(state, 0, state.opens);
      else Object.assign(state, { phase: 'lobby', deck: null, opens: 0, rev: state.rev + 1 });
    } else if (state.phase === 'round' && now >= state.deadline) close(state, state.deadline);
    else if (state.phase === 'reveal' && now >= state.next) open(state, state.at + 1, state.next);
    else return changed;
    changed = true;
  }
}

// One locked pick per player for the open round, before its deadline. The last pick reveals the
// round at once; a player who is not connected still has to answer or run out of time. In a name
// round the pick is the named film's place among the deck's `films` (validFilms), which the room
// passes in.
export function pick(state, seat, { round, choice } = {}, now, films = null) {
  if (state.phase !== 'round' || round !== state.at || now >= state.deadline || state.picks[seat] !== null || !Number.isInteger(choice) || choice < 0) return false;
  const asked = state.deck[state.at], kind = asked.kind;
  if (state.modes) {
    const mode = state.modes[seat], said = mode && answerOf(state, asked, mode, choice, films);
    if (!said) return false;
    if (nameKind(kind)) state.named[seat] = said;
    else state.said[seat] = said;
  } else if (nameKind(kind)) {
    const film = Array.isArray(films) ? films[choice] : undefined;
    if (!film) return false;
    state.named[seat] = { name: film[0], year: film[1], ...(film[3] && { by: film[3] }), ratings: film[2].slice() };
  } else if (choice >= (seatKind(kind) ? state.seats.length : 4)) return false;
  state.picks[seat] = choice;
  (state.order ??= []).push(seat);
  if (state.picks.every((p) => p !== null)) close(state, now);
  return true;
}

// When the room must wake next: the countdown's end, a round's deadline, a reveal's end, or the
// party's expiry.
export function wakeAt(state) {
  const due = { countdown: state.opens, round: state.deadline, reveal: state.next }[state.phase];
  return Math.min(due || Infinity, state.expires);
}

// Ranks by points; players with equal points share a rank (1, 1, 3).
export function standings(points) {
  const order = points.map((value, seat) => ({ seat, points: value })).sort((a, b) => b.points - a.points || a.seat - b.seat);
  let rank = 0;
  return order.map((row, i) => ({ ...row, rank: i && order[i - 1].points === row.points ? rank : (rank = i + 1) }));
}

// What `seat` sees. Before a round is revealed it holds no answer, no answer poster for Guess the
// film, no player's rating for Who rated it, Who loved it alone or Who hasn't seen it, no count for
// Who is the bigger fan, no film another player named and no rating of a film anyone named; the
// player's own pick is always there, so a reconnected page shows it locked. Once revealed it holds
// every seat's pick and the round's score (`close`), whose `closed` is on the room's clock like
// `now`; a name round then holds each seat's named film (`answers`, null for none) with every
// player's rating of it and its number (nameScore, null when it breaks the rule).
const ASKED = {
  guess: (round, state) => ({ ratings: round.ratings, ...(!state.modes && { options: round.options }) }),
  seen: () => ({}),
  who: (round) => ({ film: round.film, poster: round.poster, value: round.value }),
  fan: (round) => ({ person: round.person, poster: round.poster }),
  odd: (round) => ({ film: round.film, poster: round.poster, side: round.side }),
  unseen: (round) => ({ film: round.film, poster: round.poster }),
  ...nameQuestions(),
};
const namedAnswers = (round, state) => ({ answers: state.named.map((film) => film && { ...film, score: nameScore(round, film.ratings) }) });
const ratingsOf = (round) => ({ ratings: round.ratings });
const ANSWERED = {
  guess: (round, state) => ({ poster: round.poster, ...(state.modes && { options: round.options }), ...(round.by && { by: round.by }) }),
  seen: (round) => ({ options: round.options }),
  who: ratingsOf,
  fan: (round) => ({ counts: round.counts }),
  odd: ratingsOf,
  unseen: ratingsOf,
  ...nameQuestions(namedAnswers),
};
// A player sees only their own mode's choices once known: seats, films by name, or films with
// posters in the shared-film round. Cash has none. Shared-film options omit the missing seats
// until reveal, when all options are sent. Revealed, the round holds every seat's mode and, in a
// pick round, every seat's answer (`said`) with whether it is right; in Guess the film with Cash, the
// answer's label (`by`) when another of the deck's films shares its title and year.
export const shownChoices = (round, mode, players) => {
  const list = mode && modeChoices(round, mode, players);
  if (!list) return null;
  if (round.kind === 'guess') return list.map((at) => round.options[at]);
  if (round.kind === 'seen') return list.map((at) => seenOption(round.options[at]));
  return nameKind(round.kind) ? list.map(filmLabel) : list.slice();
};
const filmLabel = ({ name, year, by }) => ({ name, year, ...(by && { by }) });
function modeView(state, round, seat, revealed) {
  const mode = state.modes[seat] ?? null, choices = shownChoices(round, mode, state.seats.length);
  return { mode, ...(choices && { choices }),
    ...(revealed && { modes: state.modes.slice(), ...(state.said && { said: state.said.map((said) => said && { ...said }) }) }) };
}
export function view(state, seat, online, now) {
  const revealed = state.phase === 'reveal' || state.phase === 'final';
  const deck = state.deck, round = deck && state.at >= 0 ? deck[state.at] : null;
  const shown = round && {
    index: state.at, total: deck.length, kind: round.kind, deadline: state.deadline, pick: state.picks[seat] ?? null,
    ...ASKED[round.kind](round, state),
    ...(state.modes && modeView(state, round, seat, revealed)),
    ...(revealed && { ...('answer' in round && { answer: round.answer }), picks: state.picks.slice(), ...ANSWERED[round.kind](round, state) }),
    ...(revealed && state.scored?.at === state.at && { score: state.scored }),
  };
  const settings = { rounds: roundsOf(state), kinds: kindsOf(state), ...(state.answers && { answers: state.answers }),
    ...(state.mix && { mix: state.mix }) };
  return {
    t: 'state', now, you: seat, phase: PHASES.has(state.phase) ? state.phase : 'lobby', game: gameOf(state), expected: state.expected, ...settings,
    seats: state.seats.map(({ user }, i) => ({
      user, online: online.has(i), ready: isReady(state, i), points: state.points[i], streak: state.streaks[i],
      ...(state.phase === 'round' && { answered: state.picks[i] !== null }),
      ...(state.phase === 'final' && { replay: !!state.replay?.[i], wins: state.wins?.[i] ?? 0 }),
    })),
    preparing: wantsDeck(state, online),
    noRounds: state.phase === 'lobby' && state.noRounds === state.rev && state.seats.length === state.expected,
    stuck: wantsDeck(state, online) && state.stuck === state.rev,
    ...(isHost(seat) && wantsDeck(state, online) && { prepare: { rev: state.rev, users: state.seats.map(({ user }) => user), ...settings } }),
    ...(state.phase === 'countdown' && { opens: state.opens }),
    ...(state.phase === 'reveal' && { next: state.next }),
    ...(shown && { round: shown }),
  };
}

// Whether two films match the same Guess the film clues (one rating per player).
export const sameRatings = (a, b) => a.ratings.every((value, i) => value === b.ratings[i]);

// A Game night film row (public/game-night.js gameHistory) as a party round names it, and the key a
// browser keeps it under among the films a group of players was already asked (askedKey), which
// Game night's deck asks last. A director a Who is the bigger fan? round asked about is kept under
// directorKey, and a name round's question (its kind, and for All gave N★ its N) under nameKey.
export const roundFilm = ({ film }) => ({ name: film.name, year: film.year || film.tmdb?.year || null });
export const askedKey = ({ name, year }) => `${name}\u0000${year ?? ''}`;
export const directorKey = (name) => `${name}\u0000director`;
export const nameKey = ({ kind, value }) => `${kind}${kind === 'exact' ? ` ${value}` : ''}\u0000name`;
// The key a revealed party round is remembered under.
export const roundAsked = (round) => nameKind(round.kind) ? nameKey(round) : round.kind === 'fan' ? directorKey(round.person.name)
  : askedKey(filmOptionsKind(round.kind) ? round.options[round.answer] : round.film);

// The deck's rounds in the shape the room takes, from Game night's deck (public/game-night.js
// gameDeck) for these players in seat order, at most `most` of them (the host's round count). A round is left out
// when it asks again about a film, or a director, an earlier round answered (Game night's deck never
// does), or when it has two right choices: a Guess the film option every player rated as they rated
// the answer.
// A round about one film the players pick a player for: the film, its poster, the answer's seat and
// every player's rating of it.
const aboutFilm = (round) => ({ film: roundFilm(round.answer), poster: round.answer.film.tmdb.poster, answer: round.member, ratings: round.answer.ratings });
const PARTY_ROUND = {
  guess: (round) => ({ ratings: round.answer.ratings, poster: round.answer.film.tmdb.poster,
    options: round.options.map(roundFilm), answer: round.options.indexOf(round.answer) }),
  seen: (round) => ({ options: round.options.map((row) => ({ ...roundFilm(row), poster: row.film.tmdb.poster,
    ...(row.label && { by: row.label }), missed: row.missed ?? null })), answer: round.options.indexOf(round.answer) }),
  who: (round) => ({ ...aboutFilm(round), value: round.value }),
  fan: (round) => ({ person: { name: round.person.name }, poster: round.person.photo, counts: round.counts, answer: round.member }),
  odd: (round) => ({ ...aboutFilm(round), side: round.side }),
  unseen: aboutFilm,
  ...nameQuestions(),
};
// With an answer setting (`answers`), each round also gets what the setting plays (validChoices),
// made here with the deck: Duo's two choices and Square's four, Duo's among Square's, and for Cash
// in a film pick round the featured film's place among `films`, the deck's films (public/game-night.js
// partyCatalog, whose `filmAt` finds a history row's film among them). A round the setting cannot
// play, such as a name round with fewer than four films, is left out.
export function partyRounds(deck, most = PARTY.maxRounds, { answers = null, players = 2, films = [], filmAt = () => -1, random = Math.random } = {}) {
  const asked = new Set(), rounds = [];
  for (const round of deck) {
    if (rounds.length === most) break;
    if (asked.has(round.answer.id) || (round.kind === 'seen' && !answers)) continue;
    if (round.kind === 'guess' && round.options.some((option) => option !== round.answer && sameRatings(option, round.answer))) continue;
    const made = { kind: round.kind, ...PARTY_ROUND[round.kind](round) };
    const choices = answers ? roundChoices(made, round, { answers, players, films, filmAt, random }) : {};
    if (!choices) continue;
    asked.add(round.answer.id);
    rounds.push({ ...made, ...choices });
  }
  return rounds;
}

// `n` items of `list` at random, without repeats.
function sample(list, n, random) {
  const copy = list.slice(), out = [];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(random() * copy.length), 1)[0]);
  return out;
}
const ascending = (a, b) => a - b;
function roundChoices(round, from, { answers, players, films, filmAt, random }) {
  const made = {}, lists = choiceLists(round.kind, answers, players);
  if (filmOptionsKind(round.kind) && needsCash(answers)) {
    // The room takes the film only where the deck's films name it as the options do (fitsFilms).
    const film = filmAt(from.answer.film), shown = round.options[round.answer];
    if (!(film >= 0 && films[film][0] === shown.name && films[film][1] === shown.year)) return null;
    made.film = film;
  }
  if (!lists.length) return made;
  let offered;
  if (seatKind(round.kind)) {
    const others = sample(Array.from({ length: players }, (_, seat) => seat).filter((seat) => seat !== round.answer), 3, random);
    offered = { square: [round.answer, ...others].sort(ascending), duo: [round.answer, others[0]].sort(ascending) };
  } else if (filmOptionsKind(round.kind)) {
    offered = { duo: [round.answer, sample([0, 1, 2, 3].filter((at) => at !== round.answer), 1, random)[0]].sort(ascending) };
  } else {
    // Duo holds Square's best film, so both offer the same best score (fitsFilms).
    const named = nameChoices(films, round, random);
    if (!named) return null;
    offered = { square: sample(named, 4, random), duo: sample([named[0], named[1]], 2, random) };
  }
  for (const mode of lists) made[mode] = offered[mode];
  return made;
}

// A name round's Square: one of the films scoring best for its question (nameScore), first, then
// three films scoring worse, the ones keeping its rule before those breaking it, and among those the
// films a player rated before the others, each group in random order. Null when the films hold no
// answer keeping the rule or fewer than four films. The caller shuffles what it shows. A reduce
// finds the best score, as a deck's films are past what a call's arguments safely hold.
function nameChoices(films, round, random) {
  const scores = films.map(([, , ratings]) => nameScore(round, ratings));
  const better = higherWins(round.kind) ? Math.max : Math.min;
  const top = scores.reduce((best, score) => (score === null ? best : best === null ? score : better(best, score)), null);
  if (top === null) return null;
  const best = sample(scores.flatMap((score, at) => (score === top ? [at] : [])), 1, random)[0];
  const tiers = [[], [], []];
  scores.forEach((score, at) => {
    if (score === top) return;
    tiers[score !== null ? 0 : films[at][2].some((r) => r !== null) ? 1 : 2].push(at);
  });
  const others = [];
  for (const tier of tiers) others.push(...sample(tier, 3 - others.length, random));
  return others.length === 3 ? [best, ...others] : null;
}
