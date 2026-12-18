// Statsboxd's logo: three chart points (middle, lower, higher) in Letterboxd's orange, green and
// blue, each a full-colour ring with a see-through centre, joined by grey lines that stop at the
// rings. public/favicon.svg draws the same points in a square. The header draws it still; Game
// night's preparation (public/party-motion.js) moves its points along their vertical axes.
export const MARK = { xs: [6, 22, 38], ys: [15, 24, 6], r: 4.5, colors: ['#FF8000', '#00E054', '#40BCF4'] };

// The two joining lines for points at heights `ys`, each ending at the edge of its rings.
export function markLines(ys) {
  return [0, 1].map((i) => {
    const u = MARK.xs[i + 1] - MARK.xs[i], v = ys[i + 1] - ys[i], length = Math.hypot(u, v);
    const dx = MARK.r * u / length, dy = MARK.r * v / length;
    return [MARK.xs[i] + dx, ys[i] + dy, MARK.xs[i + 1] - dx, ys[i + 1] - dy].map((n) => n.toFixed(2));
  });
}

export const logoMark = (attributes = 'class="mark"') => `<svg ${attributes} viewBox="0 0 44 30" aria-hidden="true">`
  + `<g stroke="var(--fg3)" stroke-width="2" stroke-linecap="round">${markLines(MARK.ys).map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`).join('')}</g>`
  + `<g fill-opacity=".35" stroke-width="2">${MARK.xs.map((x, i) => `<circle cx="${x}" cy="${MARK.ys[i]}" r="${MARK.r}" fill="${MARK.colors[i]}" stroke="${MARK.colors[i]}"/>`).join('')}</g></svg>`;
