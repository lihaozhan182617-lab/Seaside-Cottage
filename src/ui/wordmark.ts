/** Seaside Cottage: a new local bilingual wordmark. The existing progress waterline
 * is kept at its established geometry so the loading animation works unchanged.
 */
import { fromMarkup } from './dom.ts';
import type { Language } from './locale.ts';

const WATERLINE = 'M-48.2 39C55.8 39 116 25 218 25C334 25 376.9 45 482.9 45C562.9 45 620.6 34 687.6 15';
const BOX = { x: -126, y: -188, width: 830, height: 246 };
export const LINE = { left: (-48.2 - BOX.x) / BOX.width, width: (690 + 48.2) / BOX.width };
const open = (className: string): string => '<svg class="' + className + '" viewBox="' + [BOX.x, BOX.y, BOX.width, BOX.height].join(' ') + '" aria-hidden="true" focusable="false">';
const water = '<path d="' + WATERLINE + '" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>';
export const wordmark = (language: Language): SVGSVGElement => {
  const title = language === 'en' ? 'Seaside Cottage' : '海边小屋';
  const fontSize = language === 'en' ? 90 : 112;
  return fromMarkup(open('sw-word') + '<text x="289" y="-46" font-size="' + fontSize + '" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="700" fill="currentColor" textLength="700" lengthAdjust="spacingAndGlyphs">' + title + '</text></svg>');
};
export const waterline = (): SVGSVGElement => fromMarkup(open('sw-water') + water + '</svg>');