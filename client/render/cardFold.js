// A card with one corner bent up off its face: the peek. Drawn in card-local
// units (0..w, 0..h) under whatever transform the caller has set.
//
// The flap is the part of the card past a fold line across the corner. It
// turns about that line by theta toward the viewer; as an affine map,
//   A(P) = P + w (n.P - c)
// where n points into the corner, c places the fold line, and
//   w = -n (1 - cos theta) + lift * sin theta.
// The lift term is the out-of-plane part, which our slightly-from-above view
// sees as a drop down the screen. When the map's determinant goes negative
// the flap has turned past edge-on and we are looking at its underside: the
// card's face, mirrored because it is seen through the card.

function clipHalf(poly, nx, ny, c, keepGreater) {
  const out = [];
  const sd = (p) => (nx * p.x + ny * p.y - c) * (keepGreater ? -1 : 1);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = sd(a), db = sd(b);
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}
function path(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

// fold: { corner: 'br'|'bl'|'tr'|'tl', depth (units along n), theta (rad) }
// Returns the screen-local position of the lifted corner tip (for a thumb).
export function drawFoldedCard(ctx, back, face, w, h, fold) {
  const corner = fold.corner || 'br';
  const sx = corner[1] === 'r' ? 1 : -1, sy = corner[0] === 'b' ? 1 : -1;
  const Kx = sx > 0 ? w : 0, Ky = sy > 0 ? h : 0;
  const depth = fold.depth || 0, theta = fold.theta || 0;
  if (depth < 0.25 || theta < 0.015) {
    ctx.drawImage(back, 0, 0, w, h);
    return { x: Kx, y: Ky };
  }
  let nx = sx * 0.62, ny = sy * 0.78;
  const nl = Math.hypot(nx, ny); nx /= nl; ny /= nl;
  const c = nx * Kx + ny * Ky - depth;
  const rect = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const keep = clipHalf(rect, nx, ny, c, false), flap = clipHalf(rect, nx, ny, c, true);
  const cos = Math.cos(theta), sin = Math.sin(theta);
  const lx = 0.06 * sx, ly = 0.32;
  const wx = -nx * (1 - cos) + lx * sin, wy = -ny * (1 - cos) + ly * sin;
  const A = (p) => { const k = nx * p.x + ny * p.y - c; return { x: p.x + wx * k, y: p.y + wy * k }; };
  const det = 1 + wx * nx + wy * ny;

  // the card, less the flap; the flap's shadow falls on it
  ctx.save();
  path(ctx, keep); ctx.clip();
  ctx.drawImage(back, 0, 0, w, h);
  const lifted = flap.map(A);
  ctx.fillStyle = `rgba(12,4,2,${(0.16 + 0.3 * sin).toFixed(3)})`;
  path(ctx, lifted.map((p) => ({ x: p.x + 0.6 + sin * 0.8, y: p.y + 0.9 + sin * 1.8 }))); ctx.fill();
  ctx.restore();

  // the flap itself: its back while it rises, then the face as it turns over
  ctx.save();
  ctx.transform(1 + wx * nx, wy * nx, wx * ny, 1 + wy * ny, -wx * c, -wy * c);
  path(ctx, flap); ctx.clip();
  if (det > 0) {
    ctx.drawImage(back, 0, 0, w, h);
    // bent toward you and away from the lamp, it darkens
    ctx.fillStyle = `rgba(16,6,4,${(0.36 * (1 - cos) / 2 + 0.06).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.save();
    ctx.translate(w, 0); ctx.scale(-1, 1);
    ctx.drawImage(face, 0, 0, w, h);
    ctx.restore();
    // the underside sits in the card's own shadow; less so as it opens flat
    const g = ctx.createLinearGradient(Kx - nx * depth, Ky - ny * depth, Kx, Ky);
    const shadow = 0.04 + 0.2 * (1 + cos);
    g.addColorStop(0, `rgba(26,10,6,${(shadow + 0.12).toFixed(3)})`);
    g.addColorStop(1, `rgba(26,10,6,${shadow.toFixed(3)})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  // the bend: a lit ridge along the fold, a dark rim round the flap
  const onLine = flap.filter((p) => Math.abs(nx * p.x + ny * p.y - c) < 1e-4);
  if (onLine.length >= 2) {
    ctx.strokeStyle = `rgba(255,236,210,${(0.22 * sin + 0.1).toFixed(3)})`;
    ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(onLine[0].x, onLine[0].y); ctx.lineTo(onLine[1].x, onLine[1].y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(40,24,16,0.55)'; ctx.lineWidth = 0.5;
  path(ctx, lifted); ctx.stroke();
  return A({ x: Kx, y: Ky });
}
