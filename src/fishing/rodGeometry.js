// Tidewater MIT (c) 2026 DRG Software Solutions LLC.
// Fixed reference 4811ba48d795197de5621985f404e765c0b7c0ef.
// Original FishingRod.js geometry; Three/WebGPU module bridge only.
import { BufferGeometry, Float32BufferAttribute, Vector3, MathUtils } from 'three/webgpu';
import { prepare, mergePrepared, cylinder, torus, sphere, rod, mat4, lathe, roundedBox, tube } from '../marine/tidewater/boat/GeoKit.js';
export const PAT = {
	plain: 0, wood: 1, cloth: 2, skin: 3, cork: 4, rusty: 5, woodX: 6, woodZ: 7,
	carbon: 8, thread: 9, eva: 10, braid: 11, machined: 12, knurl: 13, rubber: 14,
};

export const ROD_L = 2.13; // 7 ft
const BLANK_START = 0.535; // front of the fore grip: the blank bends from here
const SEAT_Y = 0.405; // the hand holds the reel seat (reel foot between the fingers)
const REEL_Z = - 0.092; // reel axis below the blank
const BODY_Y = 0.327; // crank axis height along the rod
const PIVOT_Y = 0.403; // bail pivots at the rotor arm ends
const GEAR = 5.2; // rotor turns per crank turn
const LINE_PER_CRANK = 0.8; // m of line per crank turn
const LINE_SEGS = 48;
const GRAV = 9.81;

// guides: position along the rod, ring inner radius, ring centre height below the blank's axis
const GUIDES = [
	[ 0.86, 0.0125, 0.068 ], [ 1.1, 0.0085, 0.046 ], [ 1.31, 0.0058, 0.031 ], [ 1.49, 0.0045, 0.023 ],
	[ 1.65, 0.004, 0.0195 ], [ 1.8, 0.0036, 0.0165 ], [ 1.93, 0.0034, 0.0145 ], [ 2.035, 0.0032, 0.0125 ],
];

const blankR = ( y ) => MathUtils.lerp( 0.0074, 0.0011, Math.pow( MathUtils.clamp( ( y - BLANK_START ) / ( ROD_L - BLANK_START ), 0, 1 ), 0.85 ) );

export function buildRodGeometry() {

	const L = ROD_L;
	const parts = [];
	const M = ( x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx ) => mat4( x, y, z, rx, ry, rz, sx, sy, sz );
	const add = ( g, o ) => parts.push( prepare( g, o ) );
	const V = ( x, y, z ) => new Vector3( x, y, z );
	// materials ( colour, roughness, metalness, pattern )
	const BLANK = { color: 0x15191e, rough: 0.42, metal: 0.15, pattern: PAT.carbon };
	const WRAP = { color: 0x0c0d10, rough: 0.35, metal: 0, pattern: PAT.thread };
	const TRIM = { color: 0x8a6a2a, rough: 0.3, metal: 0.4, pattern: PAT.thread }; // gold metallic trim thread
	const EVA = { color: 0x2a2b2d, rough: 0.82, metal: 0, pattern: PAT.eva };
	const RUBBER = { color: 0x151515, rough: 0.8, metal: 0, pattern: PAT.rubber };
	const GUN = { color: 0x2d3034, rough: 0.32, metal: 0.85, pattern: PAT.machined }; // gunmetal
	const SEAT = { color: 0x1c1e21, rough: 0.45, metal: 0.2, pattern: PAT.plain }; // graphite reel seat
	const KNURL = { color: 0x3a3d42, rough: 0.35, metal: 0.9, pattern: PAT.knurl };
	const FRAME = { color: 0x2a2c2f, rough: 0.25, metal: 1, pattern: PAT.machined }; // guide frames
	const INSERT = { color: 0x55595e, rough: 0.12, metal: 0.3, pattern: PAT.plain }; // SiC insert
	const STAINLESS = { color: 0xb7bcc0, rough: 0.16, metal: 1, pattern: PAT.machined };
	const CHAMP = { color: 0xa88d5a, rough: 0.24, metal: 1, pattern: PAT.machined }; // champagne anodised
	const BLACK = { color: 0x111214, rough: 0.4, metal: 0.3, pattern: PAT.plain };
	const BRAID = { color: 0x7f9a5a, rough: 0.7, metal: 0, pattern: PAT.braid }; // moss-green braid

	// ---------------------------------------------------------------- rod
	// butt cap
	add( lathe( [ [ 0, 0 ], [ 0.012, 0.001 ], [ 0.0152, 0.006 ], [ 0.0156, 0.016 ], [ 0.0149, 0.022 ] ], 24 ), RUBBER );
	// rear grip (EVA), swelling a little in the middle
	add( lathe( [ [ 0.0147, 0.022 ], [ 0.0151, 0.07 ], [ 0.0152, 0.13 ], [ 0.0144, 0.2 ], [ 0.0131, 0.248 ] ], 24 ), EVA );
	// winding check, a short bare blank (split grip) with a trim ring
	add( lathe( [ [ 0.0128, 0.248 ], [ 0.0128, 0.252 ], [ 0.0098, 0.256 ] ], 20 ), CHAMP );
	add( cylinder( 0.0086, 0.009, 0.074, 16 ), { ...BLANK, matrix: M( 0, 0.293, 0 ) } );
	add( cylinder( 0.0093, 0.0093, 0.006, 16 ), { ...TRIM, matrix: M( 0, 0.305, 0 ) } );
	// reel seat: knurled lock nut, threads, rear hood, barrel (foot on the -Z side), front hood
	add( cylinder( 0.0128, 0.0128, 0.024, 24 ), { ...KNURL, matrix: M( 0, 0.342, 0 ) } );
	add( lathe( [ [ 0.0105, 0.354 ], [ 0.0118, 0.358 ], [ 0.0121, 0.372 ], [ 0.0112, 0.38 ] ], 20 ), GUN );
	add( cylinder( 0.0104, 0.0104, 0.056, 20 ), { ...SEAT, matrix: M( 0, 0.405, 0 ) } );
	add( lathe( [ [ 0.0112, 0.43 ], [ 0.0121, 0.438 ], [ 0.0118, 0.448 ], [ 0.0102, 0.452 ] ], 20 ), GUN );
	// fore grip (EVA) and winding check
	add( lathe( [ [ 0.0112, 0.452 ], [ 0.0118, 0.462 ], [ 0.0112, 0.5 ], [ 0.0095, 0.53 ] ], 20 ), EVA );
	add( lathe( [ [ 0.0095, 0.53 ], [ 0.0095, 0.533 ], [ 0.0078, 0.536 ] ], 16 ), CHAMP );
	// the blank: tapered, many rings so it bends smoothly
	{
		const prof = [];
		const n = 70;
		for ( let i = 0; i <= n; i ++ ) {

			const y = MathUtils.lerp( BLANK_START, L - 0.004, i / n );
			prof.push( [ blankR( y ), y ] );

		}

		add( lathe( prof, 12 ), BLANK );

	}

	// decal band and trim ahead of the fore grip
	add( cylinder( blankR( 0.6 ) + 0.0004, blankR( 0.56 ) + 0.0004, 0.05, 12 ), { ...WRAP, matrix: M( 0, 0.585, 0 ) } );
	add( cylinder( blankR( 0.61 ) + 0.0006, blankR( 0.61 ) + 0.0006, 0.003, 12 ), { ...TRIM, matrix: M( 0, 0.612, 0 ) } );
	// hook keeper: a small wire loop under the blank
	add( torus( 0.0035, 0.0006, 5, 14, Math.PI ), { ...STAINLESS, matrix: M( 0, 0.572, - blankR( 0.572 ) - 0.0005, 0, Math.PI / 2, Math.PI / 2 ) } );
	add( cylinder( blankR( 0.572 ) + 0.0005, blankR( 0.572 ) + 0.0005, 0.012, 10 ), { ...WRAP, matrix: M( 0, 0.572, 0 ) } );

	// guides: frame ring with a ceramic insert, two legs to a foot on the blank, thread wraps
	for ( let i = 0; i < GUIDES.length; i ++ ) {

		const [ y, r, hgt ] = GUIDES[ i ];
		const br = blankR( y );
		const zc = - hgt;
		const fr = r + Math.max( 0.0011, r * 0.16 ); // frame ring radius
		const t = Math.max( 0.0006, r * 0.07 );
		add( torus( fr, t * 1.3, 6, 22 ), { ...FRAME, matrix: M( 0, y, zc, Math.PI / 2, 0, 0 ) } );
		add( torus( r + t * 0.6, t * 0.9, 6, 22 ), { ...INSERT, matrix: M( 0, y, zc, Math.PI / 2, 0, 0 ) } );
		// legs splay from the foot to either side of the ring
		const footL = Math.max( 0.012, hgt * 0.55 );
		const yf = y - footL * 0.7;
		for ( const sx of [ - 1, 1 ] ) {

			const top = V( sx * fr * 0.72, y - 0.0005, zc + fr * 0.69 );
			add( rod( V( 0, yf, - br - 0.0008 ), top, Math.max( 0.0007, r * 0.09 ), 5, Math.max( 0.0005, r * 0.07 ) ), FRAME );

		}

		// the foot on the blank and its wrap
		add( roundedBox( 0.0035, footL, 0.0012, 0.0005, 1 ), { ...FRAME, matrix: M( 0, yf, - br - 0.0006 ) } );
		add( cylinder( blankR( yf + footL * 0.6 ) + 0.0007, blankR( yf - footL * 0.6 ) + 0.0007, footL * 1.25, 10 ), { ...WRAP, matrix: M( 0, yf, 0 ) } );
		add( cylinder( blankR( yf + footL * 0.64 ) + 0.00085, blankR( yf + footL * 0.64 ) + 0.00085, 0.0016, 10 ), { ...TRIM, matrix: M( 0, yf + footL * 0.64, 0 ) } );

	}

	// tip-top: tube over the blank end and a small ring
	add( cylinder( 0.0014, 0.0016, 0.012, 8 ), { ...FRAME, matrix: M( 0, L - 0.006, 0 ) } );
	add( torus( 0.0029, 0.0007, 6, 16 ), { ...FRAME, matrix: M( 0, L, - 0.004, Math.PI / 2, 0, 0 ) } );
	add( torus( 0.0023, 0.0005, 6, 16 ), { ...INSERT, matrix: M( 0, L, - 0.004, Math.PI / 2, 0, 0 ) } );

	// the line from the spool through every guide to the tip (bends with the blank)
	{
		const pts = [ V( 0, 0.425, REEL_Z + 0.022 ) ];
		for ( const [ y, , hgt ] of GUIDES ) pts.push( V( 0, y, - hgt + 0.0005 ) );
		pts.push( V( 0, L, - 0.004 ) );
		const LINE = { color: 0x9fb07e, rough: 0.6, metal: 0 };
		for ( let i = 0; i < pts.length - 1; i ++ ) add( rod( pts[ i ], pts[ i + 1 ], 0.00028, 3 ), LINE );

	}

	// ---------------------------------------------------------------- reel (axis along +Y at z = REEL_Z)
	const RZ = REEL_Z;
	// foot in the seat and the stem down to the body
	add( roundedBox( 0.011, 0.062, 0.004, 0.0015, 2 ), { ...GUN, matrix: M( 0, 0.405, - 0.0118 ) } );
	// the stem: one flat blade, wide along the rod, raked forward from the body to the foot
	add( roundedBox( 0.0072, 0.02, 0.08, 0.0032, 3 ), { ...GUN, matrix: M( 0, 0.377, - 0.045, - 0.675, 0, 0 ) } );
	add( roundedBox( 0.0082, 0.03, 0.012, 0.004, 3 ), { ...GUN, matrix: M( 0, 0.352, RZ + 0.02, - 0.35, 0, 0 ) } );
	// gearbox body: one smooth teardrop shell from the rotor neck back to the tail, flattened at
	// the sides where the side plates sit
	add( lathe( [ [ 0, 0.279 ], [ 0.006, 0.28 ], [ 0.0125, 0.286 ], [ 0.0185, 0.298 ], [ 0.0225, 0.314 ], [ 0.0238, 0.33 ], [ 0.0228, 0.342 ], [ 0.0198, 0.35 ], [ 0.018, 0.352 ] ], 32 ), { ...GUN, matrix: M( 0, 0, RZ, 0, 0, 0, 0.82, 1, 1 ) } );
	// side plates: slim inset discs with a machined trim ring (the handle side carries the crank boss)
	for ( const sx of [ - 1, 1 ] ) {

		add( cylinder( 0.0142, 0.0148, 0.0022, 28 ), { ...BLACK, matrix: M( sx * 0.0188, BODY_Y, RZ, 0, 0, Math.PI / 2 ) } );
		add( torus( 0.0145, 0.0007, 6, 32 ), { ...CHAMP, matrix: M( sx * 0.0197, BODY_Y, RZ, 0, Math.PI / 2, 0 ) } );

	}

	add( cylinder( 0.0068, 0.0085, 0.011, 18 ), { ...GUN, matrix: M( - 0.025, BODY_Y, RZ, 0, 0, Math.PI / 2 ) } );
	add( cylinder( 0.0045, 0.0045, 0.004, 12 ), { ...CHAMP, matrix: M( 0.021, BODY_Y, RZ, 0, 0, Math.PI / 2 ) } ); // screw cap
	// neck and trim ring between body and rotor
	add( lathe( [ [ 0.018, 0.348 ], [ 0.0205, 0.353 ], [ 0.0208, 0.357 ] ], 28 ), { ...CHAMP, matrix: M( 0, 0, RZ ) } );

	// rotor (anim 1): a cup open to the front, two arms carrying the bail
	const ROT = { ...BLACK, anim: 1 };
	add( lathe( [ [ 0.006, 0.356 ], [ 0.017, 0.358 ], [ 0.0235, 0.362 ], [ 0.0268, 0.37 ], [ 0.0275, 0.381 ], [ 0.0262, 0.386 ] ], 32 ), { ...ROT, matrix: M( 0, 0, RZ ) } );
	add( lathe( [ [ 0.0262, 0.386 ], [ 0.0248, 0.3865 ] ], 32 ), { ...CHAMP, anim: 1, matrix: M( 0, 0, RZ ) } );
	for ( const sx of [ - 1, 1 ] ) {

		add( roundedBox( 0.0065, 0.044, 0.013, 0.002, 2 ), { ...ROT, matrix: M( sx * 0.0285, 0.382, RZ ) } );
		// bail arm plates at the pivots (anim 2: they flip with the bail)
		add( roundedBox( 0.003, 0.012, 0.008, 0.001, 1 ), { ...STAINLESS, anim: 2, matrix: M( sx * 0.0322, PIVOT_Y, RZ ) } );

	}

	// bail wire (anim 2): around the spool from one arm to the other, and the line roller
	{
		const pts = [];
		for ( let i = 0; i <= 16; i ++ ) {

			const a = Math.PI * i / 16;
			pts.push( V( 0.0322 * Math.cos( a ), PIVOT_Y + 0.006 * Math.sin( a ), RZ - 0.0322 * Math.sin( a ) ) );

		}

		add( tube( pts, 0.0011, 40, 6 ), { ...STAINLESS, anim: 2 } );
		add( cylinder( 0.0032, 0.0032, 0.006, 12 ), { ...CHAMP, anim: 2, matrix: M( 0.0302, PIVOT_Y + 0.0015, RZ - 0.0035, Math.PI / 2, 0, 0 ) } );

	}

	// spool (anim 4) with braid (anim 5), front lip and drag knob
	const SP = ( o ) => ( { ...o, anim: 4, matrix: M( 0, 0, RZ ) } );
	add( lathe( [ [ 0.0282, 0.375 ], [ 0.0288, 0.381 ], [ 0.0285, 0.388 ], [ 0.0252, 0.392 ], [ 0.0238, 0.393 ] ], 36 ), SP( CHAMP ) );
	add( lathe( [ [ 0.0236, 0.3925 ], [ 0.0238, 0.395 ], [ 0.0238, 0.41 ], [ 0.0236, 0.4125 ] ], 36 ), { ...BRAID, anim: 5, matrix: M( 0, 0, RZ ) } );
	add( lathe( [ [ 0.0205, 0.3922 ], [ 0.0205, 0.4128 ] ], 24 ), SP( CHAMP ) ); // arbor under the braid
	add( lathe( [ [ 0.0236, 0.4125 ], [ 0.0262, 0.4135 ], [ 0.0266, 0.4155 ], [ 0.0235, 0.418 ], [ 0.016, 0.4195 ], [ 0.012, 0.42 ] ], 36 ), SP( CHAMP ) );
	add( lathe( [ [ 0.012, 0.42 ], [ 0.0125, 0.422 ], [ 0.0126, 0.431 ], [ 0.0118, 0.434 ], [ 0.009, 0.4355 ], [ 0, 0.436 ] ], 24 ), SP( { ...BLACK, pattern: PAT.knurl } ) );

	// crank handle (anim 3): shaft cap, arm, T-knob (on the left, cranked with the other hand)
	const CR = ( o, m ) => ( { ...o, anim: 3, matrix: m } );
	add( cylinder( 0.0052, 0.0052, 0.008, 12 ), CR( GUN, M( - 0.0315, BODY_Y, RZ, 0, 0, Math.PI / 2 ) ) );
	add( roundedBox( 0.0038, 0.058, 0.0075, 0.0018, 2 ), CR( CHAMP, M( - 0.036, BODY_Y - 0.026, RZ ) ) );
	add( cylinder( 0.0026, 0.0026, 0.01, 8 ), CR( STAINLESS, M( - 0.042, BODY_Y - 0.052, RZ, 0, 0, Math.PI / 2 ) ) );
	add( lathe( [ [ 0.003, 0 ], [ 0.0062, 0.0015 ], [ 0.0071, 0.007 ], [ 0.0068, 0.018 ], [ 0.0048, 0.0225 ], [ 0, 0.0235 ] ], 16 ), CR( { ...RUBBER, color: 0x1d1e20 }, M( - 0.046, BODY_Y - 0.052, RZ, 0, 0, Math.PI / 2 ) ) );

	return mergePrepared( parts );

}

export function buildBobberGeometry() {

	const parts = [];
	parts.push( prepare( sphere( 0.028, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2 ), { color: 0xc8261c, rough: 0.35 } ) );
	parts.push( prepare( sphere( 0.028, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2 ), { color: 0xeeeae0, rough: 0.35 } ) );
	parts.push( prepare( cylinder( 0.004, 0.004, 0.07, 6 ), { color: 0xd9d4c8, rough: 0.5, matrix: mat4( 0, 0.055, 0 ) } ) );
	parts.push( prepare( cylinder( 0.0035, 0.0045, 0.03, 6 ), { color: 0xffd400, rough: 0.4, matrix: mat4( 0, 0.1, 0 ) } ) );
	return mergePrepared( parts );

}

export function buildLineGeometry( n ) {

	const pos = new Float32Array( ( n + 1 ) * 2 * 3 );
	const line = new Float32Array( ( n + 1 ) * 2 * 2 );
	const idx = [];
	for ( let i = 0; i <= n; i ++ ) {

		for ( let s = 0; s < 2; s ++ ) {

			const j = i * 2 + s;
			line[ j * 2 ] = i / n;
			line[ j * 2 + 1 ] = s ? 1 : - 1;

		}

		if ( i < n ) {

			const a = i * 2;
			idx.push( a, a + 1, a + 2, a + 1, a + 3, a + 2 );

		}

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	g.setAttribute( 'aLine', new Float32BufferAttribute( line, 2 ) );
	g.setIndex( idx );
	return g;

}

