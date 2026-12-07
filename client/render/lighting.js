// Precomputed light maps. Each frame the renderer scales these by animated
// intensities (flicker, lightning, TV glow) and multiplies the albedo.
import { W, H, LAMP, NEON, EXIT_SIGN, WINDOW, TV, SHRINE, BAR_LAMP, SCONCE, TABLE_E, WALL } from './layout.js';
import { smoothstep, clamp } from './noise.js';

// Light is smooth, so maps live at layout resolution (W x H): the renderer
// lights each 2x2 block of render pixels with one sample.
export const LAMP_PAD = 12; // lamp map is wider so it can sway
export const LAMP_W = W + LAMP_PAD * 2;
const N = W * H;
const vx = (X) => X;

function radial(map, cx, cy, radius, power = 2, sx = 1, sy = 1, gain = 1, add = false) {
  for (let Y = 0; Y < H; Y++) {
    const y = vx(Y);
    for (let X = 0; X < W; X++) {
      const x = vx(X);
      const dx = (x - cx) / sx, dy = (y - cy) / sy;
      const d = Math.sqrt(dx * dx + dy * dy) / radius;
      const v = d >= 1 ? 0 : Math.pow(1 - d, power) * gain;
      const i = Y * W + X;
      map[i] = add ? map[i] + v : v;
    }
  }
}

export function buildLightMaps() {
  // ---- Main hanging lamp: a cone pointing down onto the table.
  const lamp = new Float32Array(LAMP_W * H);
  for (let Y = 0; Y < H; Y++) {
    const y = vx(Y);
    for (let xx = 0; xx < LAMP_W; xx++) {
      const x = vx(xx - LAMP_PAD);
      const dx = x - LAMP.x;
      const dy = y - LAMP.y;
      let v = 0;
      if (dy > -2) {
        const halfW = 16 + Math.max(0, dy) * 1.5;
        const t = Math.abs(dx) / halfW;
        const cone = smoothstep(1.4, 0.35, t);
        const dist = Math.sqrt(dx * dx + (dy * 1.35) ** 2);
        const fall = 1 / (1 + (dist / 150) ** 2);
        v = cone * fall * (1.05 + 0.4 * smoothstep(90, 170, y));
        // Pool of light on the felt.
        const ex = (x - TABLE_E.cx) / (TABLE_E.rx * 0.78);
        const ey = (y - (TABLE_E.cy - 26)) / (TABLE_E.ry * 0.9);
        const pool = Math.max(0, 1 - Math.sqrt(ex * ex + ey * ey));
        v += pool * 0.85;
        // Soft wide fill so the whole room gets a little bounce.
        v += 0.2 / (1 + (dist / 230) ** 2);
      } else {
        // Above the shade: only a dim spill on the ceiling.
        const dist = Math.sqrt(dx * dx + dy * dy * 4);
        v = 0.09 / (1 + (dist / 30) ** 2);
      }
      lamp[Y * LAMP_W + xx] = v;
    }
  }

  // ---- Neon sign: red wash over the bar side.
  const neon = new Float32Array(N);
  radial(neon, NEON.x, NEON.y + 6, 150, 1.8, 1.25, 1, 0.75);
  radial(neon, NEON.x, NEON.y, 55, 1.5, 1.6, 1, 0.5, true);

  // ---- Static warm lights (RGB): ambient + exit sign + bar lamp + candles.
  const stat = new Float32Array(N * 3);
  const tmp = new Float32Array(N);
  const addRGB = (r, g, b) => {
    for (let i = 0; i < N; i++) {
      const v = tmp[i];
      if (!v) continue;
      stat[i * 3] += v * r; stat[i * 3 + 1] += v * g; stat[i * 3 + 2] += v * b;
    }
  };
  for (let i = 0; i < N; i++) {
    const y = vx((i / W) | 0);
    // A little more ambient near the floor/table than the ceiling.
    const k = 0.75 + 0.25 * clamp((y - 20) / 200, 0, 1);
    stat[i * 3] = 0.1 * k; stat[i * 3 + 1] = 0.068 * k; stat[i * 3 + 2] = 0.072 * k;
  }
  radial(tmp, EXIT_SIGN.x, EXIT_SIGN.y + 14, 50, 2, 1, 1.3, 0.45); addRGB(1.0, 0.12, 0.1);
  radial(tmp, BAR_LAMP.x, BAR_LAMP.y + 16, 46, 2.2, 1.4, 1, 0.42); addRGB(0.9, 0.42, 0.22);   // a dying bulb
  radial(tmp, SHRINE.x, SHRINE.y - 6, 48, 1.8, 1, 1, 0.7); addRGB(1.0, 0.62, 0.28);

  // warm red bounce off the felt that lights everyone seated at the table
  tmp.fill(0);
  radial(tmp, TABLE_E.cx, TABLE_E.cy - 20, 250, 1.4, 1, 0.55, 0.42);
  for (let i = 0; i < N; i++) { const y = vx((i / W) | 0); if (y < 110) tmp[i] *= Math.max(0, (y - 70) / 40); }
  addRGB(1.0, 0.42, 0.32);
  radial(tmp, SCONCE.x, SCONCE.y + 4, 62, 1.7, 1.15, 1, 0.55); addRGB(1.0, 0.6, 0.32);
  // soft side fills on the near chairs, so players at the table's edge read
  // as silhouettes with warm rims instead of vanishing into the dark
  tmp.fill(0);
  radial(tmp, 52, 168, 95, 1.6, 0.9, 1.2, 0.34); addRGB(1.0, 0.55, 0.3);
  tmp.fill(0);
  radial(tmp, 428, 168, 95, 1.6, 0.9, 1.2, 0.34); addRGB(1.0, 0.5, 0.32);

  // ---- TV: cold flickering glow.
  const tv = new Float32Array(N);
  radial(tv, TV.x + TV.w / 2 + 6, TV.y + TV.h / 2, 80, 2, 1.1, 1, 0.8);

  // ---- Window: lightning floods in from above the dealer.
  const win = new Float32Array(N);
  for (let Y = 0; Y < H; Y++) {
    const y = vx(Y);
    for (let X = 0; X < W; X++) {
      const x = vx(X);
      const cx = WINDOW.x + WINDOW.w / 2;
      const dx = (x - cx) / (1.0 + Math.max(0, y - WINDOW.y) * 0.02);
      const dy = y - (WINDOW.y + WINDOW.h / 2);
      const d = Math.sqrt(dx * dx * 0.5 + dy * dy) / 260;
      win[Y * W + X] = Math.max(0, 1 - d) ** 1.6 + (y > WALL.T ? 0.08 : 0.02);
    }
  }

  // ---- Vignette multiplier.
  const vig = new Float32Array(N);
  for (let Y = 0; Y < H; Y++) {
    const y = vx(Y);
    for (let X = 0; X < W; X++) {
      const x = vx(X);
      const dx = (x - W / 2) / (W / 2), dy = (y - H / 2) / (H / 2);
      const d = Math.sqrt(dx * dx * 0.85 + dy * dy * 1.05);
      vig[Y * W + X] = clamp(1.12 - d * d * 0.55, 0.2, 1);
    }
  }

  return { lamp, neon, stat, tv, win, vig };
}
