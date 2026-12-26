/** Independent MatSynth visual swatch for exactly Rock_Reserve_10. Original rock.wgsl stays unchanged. */
import { texture, uniform } from 'three/tsl';
import type { Surfaces } from '../../render/materials/surfaces.ts';
import type { MatsynthTrialMaps } from '../../render/materials/matsynthTrial.ts';
import type { RockLibrary } from './RockLibrary.ts';
import { rockSolid } from './rockMaterial.ts';
import type { Rock } from './types.ts';
import { buildRockTrialCode } from './rockTrialShader.ts';

type Surface = Parameters<Surfaces['solid']>[0];
/** Build a second material descriptor only for the selected authored scan. No modification of base maps or original look. */
export function rockSolidTrial(library: RockLibrary, rock: Rock, trial: MatsynthTrialMaps['rock']): Surface {
  if (rock.id !== 'boulder_slab') throw new Error('MatSynth trial restricted to actual Rock_Reserve_10 scan');
  const base = rockSolid(library, rock);
  const means = trial.meanLinear;
  if (![means.x, means.y, means.z].every(x => Number.isFinite(x) && x > 0 && x <= 1)) throw new Error('Invalid source swatch linear mean');
  return {
    ...base,
    name: 'rock_solid_matsynth_trial',
    params: 'matTrialColor: texture_2d<f32>, matTrialNormalRough: texture_2d<f32>, matTrialMean: vec3f, matTrialMix: f32, ' + base.params,
    args: { ...base.args, matTrialColor: texture(trial.albedo), matTrialNormalRough: texture(trial.normalRough), matTrialMean: uniform(means), matTrialMix: trial.mix },
    call: 'matTrialColor, matTrialNormalRough, matTrialMean, matTrialMix, ' + base.call,
    code: buildRockTrialCode(base.code),
  };
}