/**
 * The places the visitor can go. One is chosen while the page loads (main.ts: the address, else the
 * setting) and the world is built for it; choosing another stores it and loads the page anew.
 * To add one: a Scene (types.ts) with its ground in WGSL and its stones, listed here.
 */
import { ISLAND } from './island.ts';
import { BEACH } from './beach.ts';
import { LAGOON } from './lagoon.ts';
import type { Scene, SceneId } from './types.ts';

export const SCENES: readonly Scene[] = [ISLAND, BEACH, LAGOON];

export function sceneById(id: string | null | undefined): Scene {
  return SCENES.find((s) => s.id === id) ?? ISLAND;
}

export { BEACH, LAGOON };
export type { Scene, SceneId };
