/**
 * Optical properties of the water, per metre for linear red/green/blue, used on both sides of the
 * single surface and for bed irradiance. Stage08 balances clear coastal shallows against real
 * 28m channel: red strongly absorbed, blue downwelling light survives somewhat farther than
 * green in a clear lagoon. Turbidity remains the original live sediment/bubble model.
 */
export type Rgb = [number, number, number];
export type WaterTint = 'lagoon' | 'atlantic' | 'emerald';

export interface WaterOptics {
  /** Per metre. */
  absorption: Rgb;
  /** Per metre. */
  scattering: Rgb;
}

interface Preset { absorption: Rgb; scattering: Rgb }

/** At a clarity of 0.7. */
const PRESETS: Record<WaterTint, Preset> = {
  // Calibrated shared coast: slightly greener shallows, blue/cyan deep suspended medium.
  lagoon: { absorption: [0.29, 0.064, 0.032], scattering: [0.009, 0.025, 0.065] },
  // Colder and less clear: more particles, open water blue-grey.
  atlantic: { absorption: [0.31, 0.076, 0.040], scattering: [0.012, 0.033, 0.078] },
  // Yellow matter takes the blue: open water green.
  emerald: { absorption: [0.31, 0.056, 0.061], scattering: [0.012, 0.035, 0.072] },
};

/** Suspended sand and silt: scatters nearly grey, absorbs mostly blue. Per metre at clarity 0. */
const SILT_SCATTER: Rgb = [0.57, 0.60, 0.63];
const SILT_ABSORB: Rgb = [0.05, 0.07, 0.12];

/**
 * clarity: 0 = murky, 0.7 = the default, 1 = very clear.
 * Green contrast visibility is always derived from absorption + scattering (not a fixed fog distance).
 */
export function waterOptics(tint: WaterTint = 'lagoon', clarity = 0.7): WaterOptics {
  const p = PRESETS[tint] ?? PRESETS.lagoon;
  const c = Math.min(1, Math.max(0, clarity));
  // Clearer than the default: fewer fine particles. Murkier: sediment, which is grey, not blue.
  const fine = 1 - 0.55 * (Math.max(0, c - 0.7) / 0.3);
  const silt = (Math.max(0, 0.7 - c) / 0.7) ** 1.5;
  return {
    absorption: p.absorption.map((a, i) => a + SILT_ABSORB[i] * silt) as Rgb,
    scattering: p.scattering.map((b, i) => b * fine + SILT_SCATTER[i] * silt) as Rgb,
  };
}

/** Distance in metres at which a dark object fades into the water (2 % contrast, green). */
export function visibility(o: WaterOptics): number {
  return Math.log(50) / (o.absorption[1] + o.scattering[1]);
}

