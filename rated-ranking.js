export const MIN_RATED_FILMS = 2;
const MIDPOINT = 2.5;

// Rank by the unrounded average. Exactly 2.5 belongs only to Lowest rated.
export function rankByRating(rows, tie = () => 0) {
  const best = [], low = [];
  for (const row of rows) {
    if (row.rated < MIN_RATED_FILMS || row.avg == null) continue;
    (row.avg > MIDPOINT ? best : low).push(row);
  }
  const byCount = (a, b) => b.rated - a.rated || tie(a, b);
  best.sort((a, b) => b.avg - a.avg || byCount(a, b));
  low.sort((a, b) => a.avg - b.avg || byCount(a, b));
  return { best, low };
}
