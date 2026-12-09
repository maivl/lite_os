/**
 * Double-slit interference painted once onto the desk wallpaper.
 *
 * Two virtual apertures sit above the desk, separated horizontally. For each
 * sample we take the path difference Δr = r₂ − r₁ to the two apertures and keep
 * intensity I = cos²(πΔr/λ), the textbook two-source result.
 *
 * A perfect cos² band would look like a barcode, so the pattern is pushed
 * through two octaves of value noise: the phase is warped (bands bow, pinch and
 * break) and a second field modulates brightness (some fringes fade out). The
 * noise is seeded, so the desk looks the same on every redraw.
 *
 * Everything is computed at a fixed low resolution and let CSS scale it up, so
 * the cost is one pass per resize/theme change and nothing while idle.
 */

const TAU = Math.PI * 2;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Small deterministic PRNG so the noise field is stable across redraws. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A lattice of random values, sampled bilinearly with smoothstep softening. */
function makeNoise(seed: number) {
  const G = 16;
  const grid = new Float32Array(G * G);
  const rand = mulberry32(seed);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  return (x: number, y: number): number => {
    const gx = ((x % G) + G) % G;
    const gy = ((y % G) + G) % G;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = (x0 + 1) % G;
    const y1 = (y0 + 1) % G;
    const tx = smooth(0, 1, gx - x0);
    const ty = smooth(0, 1, gy - y0);
    const a = grid[y0 * G + x0];
    const b = grid[y0 * G + x1];
    const c = grid[y1 * G + x0];
    const d = grid[y1 * G + x1];
    const top = a + (b - a) * tx;
    const bot = c + (d - c) * tx;
    return top + (bot - top) * ty;
  };
}

/** Two-octave fractal noise in 0..1, centred on 0.5. */
function fbm(noise: (x: number, y: number) => number, x: number, y: number): number {
  return noise(x, y) * 0.62 + noise(x * 2.3 + 11, y * 2.3 + 7) * 0.38;
}

export function drawInterference(canvas: HTMLCanvasElement, theme: "light" | "dark"): void {
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  if (cssW < 8 || cssH < 8) return;

  // Fixed sample width: the pass stays the same size whatever the screen is.
  const W = 560;
  const H = Math.max(1, Math.round((W * cssH) / cssW));
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Apertures above the top edge, but close enough that the fringes are dense
  // across the desk. The gap sets how many bands appear (period ≈ λ·D/gap).
  const slitY = -H * 1.4;
  const gap = H * 0.34;
  const ax = W * 0.5 - gap / 2;
  const bx = W * 0.5 + gap / 2;

  const lambda = 14; // fringe spacing in sample pixels
  const gamma = 1.5; // gentle contrast; the desk should read as light, not stripes
  const maxAlpha = theme === "dark" ? 0.34 : 0.42;
  // Multiply blend darkens the light desk, so light mode wants a saturated
  // blue; screen blend in dark mode wants a light one.
  const [cr, cg, cb] = theme === "dark" ? [140, 190, 255] : [130, 178, 246];

  const phaseNoise = makeNoise(0x51ed);
  const shadeNoise = makeNoise(0x9a3b);

  const img = ctx.createImageData(W, H);
  const out = img.data;

  // Noise is sampled in units of roughly a seventh of the desk: fine enough
  // that the warp varies within a band instead of bending the whole sheet.
  const nx = 9;
  const ny = Math.max(3, 9 * (H / W));

  for (let y = 0; y < H; y++) {
    const dy = y - slitY;
    const dy2 = dy * dy;
    // Brightest toward the middle, calmer behind the dock at the bottom.
    const fadeY = 1 - smooth(0.72, 1.0, y / H) * 0.65;
    const v = y / H;

    for (let x = 0; x < W; x++) {
      const u = x / W;

      const ra = Math.sqrt((x - ax) * (x - ax) + dy2);
      const rb = Math.sqrt((x - bx) * (x - bx) + dy2);
      const dr = rb - ra;

      // A third of a wavelength of wander is enough to make the bands bow and
      // pinch without breaking the pattern apart.
      const warp = (fbm(phaseNoise, u * nx, v * ny) - 0.5) * 5;
      const intensity = 0.5 + 0.5 * Math.cos((TAU * (dr + warp)) / lambda);

      // Second field only nudges brightness, so some fringes are a little
      // stronger than their neighbours instead of every band looking cloned.
      const shade = 0.72 + 0.28 * fbm(shadeNoise, u * nx * 0.7 + 4, v * ny * 0.7 + 9);

      // Side envelope: the fan dims away from the centre axis.
      const off = Math.abs(u - 0.5) * 2;
      const fadeX = 1 - smooth(0.45, 1.0, off) * 0.85;

      const a = Math.pow(intensity, gamma) * shade * maxAlpha * fadeX * fadeY;

      const i = (y * W + x) * 4;
      out[i] = cr;
      out[i + 1] = cg;
      out[i + 2] = cb;
      out[i + 3] = Math.round(a * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
}
