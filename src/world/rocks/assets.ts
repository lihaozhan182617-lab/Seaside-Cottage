/** The whole library as assets for placeScenery(), in place of standinStones(). */
import type { Surfaces } from '../../render/materials/surfaces.ts';
import type { SolidAsset } from '../Scenery.ts';
import type { RockLibrary } from './RockLibrary.ts';
import { rockSolid } from './rockMaterial.ts';
import { rockSolidTrial } from './rockMaterialTrial.ts';
import { getMatsynthTrial } from '../../render/materials/matsynthTrial.ts';
import type { SizeClass } from './types.ts';

const KINDS: Partial<Record<SizeClass, SolidAsset['kinds']>> = { large: ['boulder'], medium: ['rock'], small: ['stone'], pebble: ['pebble'], shell: ['shell'] };

export function rockAssets(library: RockLibrary, surfaces: Surfaces): SolidAsset[] {
  const trial = getMatsynthTrial()?.rock;
  return [...library.rocks, ...library.pebbles].map((rock) => ({
    id: rock.id,
    // Driftwood has no class of its own in the layout; place it by its id.
    kinds: KINDS[rock.sizeClass] ?? [],
    lods: rock.lods,
    low: rock.low,
    hull: rock.hull,
    size: rock.size,
    scales: rock.scale,
    material: surfaces.solid(rockSolid(library, rock)),
    ...(trial && rock.id === 'boulder_slab' ? { trialMaterial: surfaces.solid(rockSolidTrial(library, rock, trial)) } : {}),
  }));
}
