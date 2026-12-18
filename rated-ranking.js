export const MIN_RATED_FILMS = 2;
const MIDPOINT = 2.5;

// Rank by the unrounded average. Exactly 2.5 belongs only to Lowest rated. Rows tied on it go by
// `tie`, more rated films first unless a caller says otherwise.
export const byRated = (a, b) => b.rated - a.rated;
export function rankByRating(rows, tie = byRated) {
  const best = [], low = [];
  for (const row of rows) {
    if (row.rated < MIN_RATED_FILMS || row.avg == null) continue;
    (row.avg > MIDPOINT ? best : low).push(row);
  }
  best.sort((a, b) => b.avg - a.avg || tie(a, b));
  low.sort((a, b) => a.avg - b.avg || tie(a, b));
  return { best, low };
}
