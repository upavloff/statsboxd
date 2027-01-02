// Finds a visit's films on TMDB through the relay, in as few calls as the relay allows. It has no
// DOM code, so it also runs in Node (test/lookup.test.js).
//
// The relay's /api/status says how many films a call takes (batch) and how many uncached ones it
// looks up on TMDB in that call (newPerCall); it answers the others { later: true }. A relay
// from before batching says only filmsPerCall, and the page's own server (server.js) neither.

// Calls at a time (measured on 838 films with the Cloudflare relay, see docs/details.md).
export const PARALLEL = 12;
// Failed calls in a row after which nothing more is sent: the relay is refusing (its daily limit,
// say), and every further call would fail too.
export const STOP_AFTER = 3;

export function perCall(status) {
  const batch = Math.max(1, Math.min(100, +status.batch || +status.filmsPerCall || 25));
  return { batch, again: Math.max(1, Math.min(batch, +status.newPerCall || batch)) };
}

// `post(films)` sends one call and answers the relay's { films }, or throws. Each film found gets
// f.tmdb, its record or null when TMDB has none; a film left unanswered keeps no f.tmdb. find() may
// run several times (the films drawn first, then the rest): a stop carries over. `failed` counts
// the calls that answered nothing.
export function relayLookup(status, post, { parallel = PARALLEL } = {}) {
  const { batch, again } = perCall(status);
  let failedInRow = 0;
  // A failed call's films are sent once more, `again` a call: a call of many films can fail on
  // its own weight (the relay's CPU limit), and sent alike it would fail alike. A film whose
  // second call fails too is left unanswered.
  const resent = new WeakSet();
  const lookup = {
    stopped: false,
    calls: 0,
    failed: 0,
    // `onAnswer(films)` runs after each call with the films it answered; `alive()` false stops.
    async find(films, { alive = () => true, onAnswer = () => {} } = {}) {
      let todo = films, size = batch;
      while (todo.length && !lookup.stopped && alive()) {
        const chunks = [];
        for (let i = 0; i < todo.length; i += size) chunks.push(todo.slice(i, i + size));
        const later = [];
        let next = 0;
        const worker = async () => {
          while (next < chunks.length && !lookup.stopped && alive()) {
            const c = chunks[next++];
            lookup.calls++;
            let got = null;
            try { got = (await post(c)).films; } catch (e) { console.error(e); }
            const answered = [];
            if (Array.isArray(got)) {
              c.forEach((f, i) => {
                if (got[i] && got[i].later) later.push(f);
                else { f.tmdb = got[i] || null; answered.push(f); }
              });
            } else {
              for (const f of c) if (!resent.has(f)) { resent.add(f); later.push(f); }
            }
            // A call that answers nothing counts as failed too, so a relay that only says "later"
            // cannot keep the page sending.
            if (answered.length) failedInRow = 0;
            else if ((lookup.failed++, ++failedInRow) >= STOP_AFTER) lookup.stopped = true;
            if (answered.length) onAnswer(answered);
          }
        };
        await Promise.all(Array.from({ length: Math.min(parallel, chunks.length) }, worker));
        todo = later;
        size = again;
      }
    },
  };
  return lookup;
}
