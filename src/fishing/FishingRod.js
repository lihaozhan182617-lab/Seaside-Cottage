import { Matrix4, Vector3, MathUtils } from 'three/webgpu';
import { createRodVisual } from './rodVisual.js';

// The fishing rod in the player's hands, its line and the bobber.
//
// A 7 ft medium saltwater spinning combo at real scale: a tapered carbon blank under clear coat,
// split EVA grip, screw-down reel seat with hoods, eight graduated guides with ceramic inserts and
// thread wraps, a hook keeper and tip-top; and a 3000-size spinning reel hanging under the seat
// (gearbox body, rotor with a bail arm and line roller, spool wound with braid, front drag knob,
// crank handle with a T-knob).
//
// Rod frame: +Y along the blank (butt at 0, tip at ROD_L), the reel hangs toward -Z, +X to the
// right. Held in first person by the reel seat (SEAT_Y), relative to the camera: a pose (elevation
// of the rod above the view direction, sideways swing, hand position) is eased between idle /
// wind-up / flick / fighting.
//
// Everything is one merged mesh; the moving parts are tagged in aux.w and animated in the vertex
// shader: 1 rotor, 2 bail (opens about its pivots, turns with the rotor), 3 crank handle, 4 spool
// and drag knob (oscillates in and out as you crank, turns backwards when the drag slips), 5 braid
// on the spool (as 4, its radius follows the line left on the spool). The blank bends toward the
// line with a fast action: under a light load only the tip section bends, under a heavy one the
// bend works down into the butt. The same curve is evaluated here for the tip the line leaves from.
//
// States: 'stowed' -> 'idle' -> ( hold ) 'windup' -> ( release ) 'flick' -> 'flying' (bobber in the
// air) -> 'floating' (on the water; bites come here) -> 'fighting' (fish on) -> back to 'idle';
// 'retrieving' reels an empty line in.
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

// bend of the blank at rod height y (same curve in the vertex shader): lateral deflection along the
// bend direction and the drop along the rod that keeps its length about constant
const BEND_P = ( load ) => MathUtils.lerp( 3.4, 1.7, MathUtils.clamp( load, 0, 1 ) );
function bendAt( y, bend, p, out ) {

	const s = MathUtils.clamp( ( y - BLANK_START ) / ( ROD_L - BLANK_START ), 0, 1 );
	const lat = bend * ROD_L * Math.pow( s, p );
	out.lat = lat;
	out.drop = 0.5 * lat * lat / ( y - BLANK_START + 0.06 );
	return out;

}

const _b = { lat: 0, drop: 0 };
const _m = new Matrix4(), _v = new Vector3(), _w = new Vector3(), _x = new Vector3(), _y = new Vector3(), _z = new Vector3();
const _tipOld = new Vector3(); // last frame's tip: its own vector (the scratch vectors are reused during update)
const _up = new Vector3( 0, 1, 0 );
const _h = new Vector3();

export const POSES = {
	stowed: { elev: - 0.9, side: 0.35, hand: [ 0.3, - 0.62, - 0.25 ] },
	idle: { elev: 0.46, side: 0.22, hand: [ 0.15, - 0.05, - 0.45 ] },
	windup: { elev: 2.0, side: 0.12, hand: [ 0.22, - 0.08, - 0.2 ] },
	flick: { elev: 0.16, side: 0.14, hand: [ 0.18, - 0.12, - 0.55 ] },
	follow: { elev: 0.24, side: 0.02, hand: [ 0.17, - 0.1, - 0.56 ] }, // follow-through: the rod points along the cast
	floating: { elev: 0.4, side: 0.18, hand: [ 0.15, - 0.06, - 0.46 ] },
	fighting: { elev: 0.9, side: 0.12, hand: [ 0.14, - 0.03, - 0.43 ] },
	landing: { elev: 0.85, side: 0.3, hand: [ 0.16, - 0.08, - 0.46 ] }, // rod up, the fish swinging in view
};

export class FishingRod {

	constructor( { scene, camera, query, terrain, audio = null } ) {

		this.camera = camera;
		this.query = query;
		this.terrain = terrain;
		this.audio = audio;
		this.pendingFlight=null; this.waterFresh=false; this.sample=null;

		this.state = 'stowed';
		this.equipped = false;
		this.power = 0; // cast charge 0..1
		this.castM = 22;
		this.reelSpeed = 1.1;
		this.t = 0; // time in state
		this.pose = { elev: POSES.stowed.elev, side: POSES.stowed.side, hand: new Vector3( ...POSES.stowed.hand ) };
		this.bend = 0; // 0..~0.3 (tip deflection / length)
		this.bendDir = new Vector3( 0, 0, - 1 );

		this.bobber = new Vector3();
		this.bobberVel = new Vector3();
		this.dip = 0; // bobber pulled under (bite cues / fish on)
		this.waterY = 0;
		this.depth = 0; // water depth under the bobber (from the query's floor)
		this.lineOut = 0; // m of line out
		this.slack = 1;
		this.fishPos = new Vector3(); // where the hooked fish is (fighting)
		this._wander = 0;
		this.onLand = null; // callback( 'water' | 'ground' ) when the bobber lands
		this.tip = new Vector3();

		// reel / bend animation state
		this.bendVel = 0;
		this.load = 0; // 0..1: how deep the bend works into the blank
		this.rotor = 0; this.crank = 0; this.spoolAng = 0; this.spoolOsc = 0;
		this.bail = 0; // 0 closed .. 1 open
		this.bailTarget = 0;
		this.crankRate = 0; // crank turns / s (smoothed)
		this.lineFill = 1; // line left on the spool (1 = full)
		this._lastOut = 0;

        this.visual=createRodVisual(scene);
        Object.assign(this,{rodMesh:this.visual.rodMesh,bobberMesh:this.visual.bobberMesh,lineMesh:this.visual.lineMesh});

	}

	setGear( { castM, reelSpeed } ) {

		this.castM = castM;
		this.reelSpeed = reelSpeed;

	}

	equip( on ) {

		this.equipped = on;
		if ( on && this.state === 'stowed' ) this.setState( 'idle' );
		if ( on && this.audio && this.audio.rodReady ) this.audio.rodReady();
		if (!on) {this.setState('stowed');this.pendingFlight=null;this.query.setFloatProbe(null);this.waterFresh=false;this.sample=null;this.rodMesh.visible=this.bobberMesh.visible=this.lineMesh.visible=false;}

	}

	setState( s ) {

		this.state = s;
		this.t = 0;
        if(s!=='flying')this.pendingFlight=null;
        if(s==='idle'||s==='stowed'||s==='landing')this.query.setFloatProbe(null);

	}

	get lineInWater() {

		return this.state === 'floating' || this.state === 'fighting' || this.state === 'retrieving' || this.state === 'flying' || this.state === 'landing';

	}

	// ---- actions (from the game)
	startWindup() {

		if ( this.state !== 'idle' ) return false;
		this.setState( 'windup' );
		this.power = 0;
		return true;

	}

	release() {

		if ( this.state !== 'windup' ) return false;
		this.setState( 'flick' );
		return true;

	}

	retrieve() {

		if ( this.state === 'floating' || this.state === 'flying' ) this.setState( 'retrieving' );

	}

	hook() {

		if ( this.state !== 'floating' ) return false;
		this.setState( 'fighting' );
		this.fishPos.copy( this.bobber );
		return true;

	}

	// fish landed: swing it up out of the water on a short line (the game hangs the fish on the end)
	land() {

		this.setState( 'landing' );
		this._landFrom = this.bobber.clone();

	}

	// fish lost: line back to the rod
	endFight() {

		this.setState( this.lineOut > 3 ? 'retrieving' : 'idle' );

	}

	// ---- per frame. fight: { distance, tension, surge } while fighting
	update( dt, { visible, fight = null } ) {

		if(!this.equipped)return;
        this.t += dt;
		const cam = this.camera;
		const tipOld = _tipOld.copy( this.tip );

		// charge while winding up
		if ( this.state === 'windup' ) this.power = Math.min( 1, this.power + dt / 1.1 );

		// ---- rod pose
		let target = POSES[ this.state ] || POSES.idle;
		if ( this.state === 'flying' ) target = POSES.follow;
		if ( this.state === 'retrieving' ) target = POSES.floating;
		if ( this.state === 'flick' && this.t < 0.06 ) target = POSES.windup;
		const speed = this.state === 'flick' ? 28 : this.state === 'windup' ? 7 : 5;
		const k = 1 - Math.exp( - speed * dt );
		const p = this.pose;
		p.elev += ( target.elev - p.elev ) * k;
		p.side += ( target.side - p.side ) * k;
		p.hand.x += ( target.hand[ 0 ] - p.hand.x ) * k;
		p.hand.y += ( target.hand[ 1 ] - p.hand.y ) * k;
		p.hand.z += ( target.hand[ 2 ] - p.hand.z ) * k;
		// fighting: the rod dips and sways with the fish
		let elev = p.elev, side = p.side;
		if ( this.state === 'fighting' && fight ) {

			elev += - 0.35 * fight.surge + 0.12 * Math.sin( this.t * 2.3 );
			side += 0.12 * Math.sin( this.t * 1.1 + fight.surge * 2 );

		}

		// a live hand: breathing sway, and the tip twitching with each crank turn
		elev += Math.sin( this.t * 1.3 ) * 0.012 + Math.sin( this.crank ) * 0.006 * Math.min( 1, this.crankRate );
		side += Math.sin( this.t * 0.9 + 1.7 ) * 0.01;

		// rod basis in camera space: +Y along the rod, +Z roughly up (the reel hangs below the rod);
		// the hand holds the reel seat, the butt runs back under the forearm
		_y.set( 0, 0, - 1 ).applyAxisAngle( _x.set( 1, 0, 0 ), elev ).applyAxisAngle( _up, side ).normalize();
		_z.set( 0, 1, 0 ).addScaledVector( _y, - _y.y ).normalize();
		_x.crossVectors( _y, _z ).normalize();
		_m.makeBasis( _x, _y, _z ).setPosition( _h.copy( p.hand ).addScaledVector( _y, - SEAT_Y ) );
		cam.updateMatrixWorld();
		this.rodMesh.matrix.multiplyMatrices( cam.matrixWorld, _m );
		this.rodMesh.matrixWorldNeedsUpdate = true;
		this.rodMesh.visible = visible && ( this.equipped || p.elev > POSES.stowed.elev + 0.1 );

		// ---- bend: a damped spring toward the load (the flick loads the blank back, then it whips
		// through; bites nod the tip), direction toward the line when it is out
		let bendT = 0, loadT = 0.15;
		if ( this.state === 'fighting' && fight ) {

			bendT = 0.06 + 0.3 * Math.min( fight.tension, 1.1 ) + 0.05 * fight.surge;
			loadT = Math.min( 1, fight.tension * 1.1 );

		} else if ( this.state === 'retrieving' ) bendT = 0.035;
		else if ( this.state === 'windup' ) bendT = 0.02 + 0.03 * this.power;
		else if ( this.state === 'flick' ) {

			bendT = this.t < 0.09 ? - 0.2 * ( 0.4 + this.power ) : 0; // loaded back, then released
			loadT = 0.55;

		} else if ( this.state === 'floating' ) bendT = 0.012 + this.dip * 0.07;
		else if ( this.state === 'landing' ) {

			bendT = 0.14;
			loadT = 0.5;

		}

		const K = 250, C = 8; // ~2.5 Hz, lightly damped
		this.bendVel += ( ( bendT - this.bend ) * K - this.bendVel * C ) * dt;
		this.bend += this.bendVel * dt;
		this.load += ( loadT - this.load ) * ( 1 - Math.exp( - dt * 6 ) );
		// bend direction: toward the bobber (rod space, across the blank) when the line is out,
		// otherwise down toward the reel side (negative bend = loaded back up)
		if ( this.lineInWater && this.state !== 'flying' ) {

			_v.copy( this.bobber ).applyMatrix4( _m.copy( this.rodMesh.matrix ).invert() ).setY( 0 );
			if ( _v.lengthSq() > 1e-6 ) this.bendDir.lerp( _v.normalize(), 1 - Math.exp( - dt * 10 ) ).normalize();

		} else this.bendDir.lerp( _w.set( 0, 0, - 1 ), 1 - Math.exp( - dt * 10 ) ).normalize();
		const P = BEND_P( this.load );
		this.visual.applyBend(this.bendDir,this.bend,P);

		// tip in world space (same curve as the shader)
		bendAt( ROD_L, this.bend, P, _b );
		this.tip.set( this.bendDir.x * _b.lat, ROD_L - _b.drop, this.bendDir.z * _b.lat ).applyMatrix4( this.rodMesh.matrix );

		// ---- reel: the bail opens as you wind up (finger on the line) and snaps shut on the first
		// crank; the handle and rotor turn with the line coming in, the spool slips back when a fish
		// takes line against the drag
		this.bailTarget = this.state === 'windup' || this.state === 'flick' || this.state === 'flying' ? 1 : 0;
		if ( this.bailTarget !== this._bailSnd ) {

			if ( this._bailSnd !== undefined && this.audio && this.audio.bail ) this.audio.bail( this.bailTarget === 1 );
			this._bailSnd = this.bailTarget;

		}
		const bailRate = this.bailTarget > this.bail ? 6 : 16;
		this.bail += Math.sign( this.bailTarget - this.bail ) * Math.min( Math.abs( this.bailTarget - this.bail ), bailRate * dt );
		const outNow = this.state === 'fighting' && fight ? fight.distance : this.lineOut;
		const dOut = this.lineInWater && dt > 0 ? outNow - this._lastOut : 0;
		this._lastOut = outNow;
		let rateT = 0;
		if ( ( this.state === 'fighting' || this.state === 'retrieving' || this.state === 'landing' ) && dt > 0 ) {

			if ( dOut < 0 ) rateT = Math.min( 1.6, - dOut / dt / LINE_PER_CRANK );
			else if ( this.state === 'fighting' ) this.spoolAng -= Math.min( dOut, 0.5 ) / 0.023; // drag slipping
			if ( this.state === 'landing' ) rateT = this.t < 0.5 ? 1.2 : 0;

		}

		this.crankRate += ( rateT - this.crankRate ) * ( 1 - Math.exp( - dt * 10 ) );
		const dCrank = this.crankRate * Math.PI * 2 * dt;
		this.crank += dCrank;
		// the rotor turns GEAR times faster; shown at most ~3 turns a second (it would strobe)
		this.rotor += Math.min( dCrank * GEAR, 3.1 * Math.PI * 2 * dt );
		this.spoolOsc = Math.sin( this.crank * 0.5 ) * 0.0035;
		this.lineFill = 1 - Math.min( 1, this.lineOut / 220 ) * 0.5;
		if ( this.audio && this.audio.rodLoop ) this.audio.rodLoop( this.crankRate, this.state === 'fighting' && dOut > 0 && dt > 0 ? dOut / dt : 0, this.state === 'fighting' && fight ? fight.tension : 0 );
		this.visual.applyReel(this.rotor,this.bail,this.crank,this.spoolAng,this.spoolOsc,this.lineFill);

		// ---- flick: the bobber leaves the tip half way through
		if ( this.state === 'flick' && this.t > 0.09 ) {

			const v0 = 7 + 13 * this.power * ( this.castM / 22 ) ** 0.5;
			// toward where you aim: the heading runs from the tip (off to the side of the view) to the
			// point on the water straight ahead at the cast's reach, so the line leaves along the rod
			// toward the crosshair instead of parallel to the view from the tip
			const d = cam.getWorldDirection( _v );
			const hl = Math.max( Math.hypot( d.x, d.z ), 1e-3 );
			const reach = this.castM * ( 0.35 + 0.65 * this.power );
			const tx = cam.position.x + d.x / hl * reach - this.tip.x, tz = cam.position.z + d.z / hl * reach - this.tip.z;
			const tl = Math.max( Math.hypot( tx, tz ), 1e-3 );
			d.set( tx / tl * hl, Math.max( d.y, - 0.2 ) + 0.35, tz / tl * hl ).normalize();
			this.bobber.copy( this.tip );
			this.bobberVel.copy( d ).multiplyScalar( v0 );
			this.setState( 'flying' );
			if ( this.audio && this.audio.whoosh ) this.audio.whoosh( this.power );
			if ( this.audio && this.audio.lineOut ) this.audio.lineOut( this.power );

		}

        // Island adaptation: active float is the only extra point in the actual hull GPU batch.
        // Never use a sample from the camera or a previous, different landing point.
        const read=(x,z,tolerance=.35)=>{
          const p=this.query.floatSample;
          if(!p?.valid||!p.fresh||Math.hypot(p.x-x,p.z-z)>tolerance)return null;
          return p;
        };
        let ground=this.terrain.heightAt(this.bobber.x,this.bobber.z);
        this.waterFresh=false;
        if(this.lineInWater&&this.state!=='flying'&&this.state!=='landing'){
          this.query.setFloatProbe([MathUtils.clamp(this.bobber.x,-158.8,158.8),MathUtils.clamp(this.bobber.z,-158.8,158.8)]);
          const p=read(this.bobber.x,this.bobber.z);
          if(p){this.sample=p;this.waterFresh=true;this.waterY=p.macroSurfaceY;this.depth=p.depthM;ground=p.bedY;}
        }
        if(this.state==='flying'){
          // Original ballistic integration above the sea; in the possible collision zone
          // query the exact proposed position and wait for measured wet/bed/eta. The flight
          // is held at its last verified air position rather than tunnelling or inventing water.
          if(!this.pendingFlight){
            const vel=this.bobberVel.clone();
            vel.y-=GRAV*dt;vel.multiplyScalar(Math.exp(-dt*.25));
            const next=this.bobber.clone().addScaledVector(vel,dt);
            const range=Math.hypot(next.x-this.tip.x,next.z-this.tip.z);
            if(range>this.castM){vel.x*=.5;vel.z*=.5;}
            if(Math.max(Math.abs(next.x),Math.abs(next.z))>158.8){
              this.setState('retrieving');this.onLand?.('outside');
            }else{
              const bed=this.terrain.heightAt(next.x,next.z);
              // Gameplay sea level is near 0; use actual local bed where already available.
              // Only unambiguously high air segments advance without waiting for the probe.
              if(next.y>Math.max(4,Number.isFinite(bed)?bed+1.2:-Infinity)){
                this.bobber.copy(next);this.bobberVel.copy(vel);this.query.setFloatProbe([next.x,next.z]);
              }else{
                this.pendingFlight={next,vel};
              }
            }
          }
          const flight=this.pendingFlight;
          if(flight){
            const {next,vel}=flight;
            this.query.setFloatProbe([next.x,next.z]);
            const p=read(next.x,next.z,.00015);
            if(p){
              this.waterFresh=true;this.sample=p;this.waterY=p.macroSurfaceY;this.depth=p.depthM;
              this.bobber.copy(next);this.bobberVel.copy(vel);this.pendingFlight=null;
              const surf=Math.max(p.macroSurfaceY,p.bedY);
              if(this.bobber.y<=surf){
                this.bobber.y=surf;this.bobberVel.set(0,0,0);
                const onWater=p.wet&&p.depthM>.05;
                this.setState(onWater?'floating':'retrieving');
                if(onWater&&this.audio?.plop)this.audio.plop(this.bobber);
                this.onLand?.(onWater?'water':'ground');
              }
            }
          }
		} else if ( this.state === 'floating' ) {

			// riding the waves; dips with the bite cues
			const bob = Math.sin( this.t * 2.1 ) * 0.008;
			const yT = this.waterFresh ? this.waterY + 0.012 + bob - this.dip * 0.09 : this.bobber.y;
			this.bobber.y += ( yT - this.bobber.y ) * ( 1 - Math.exp( - dt * 12 ) );

		} else if ( this.state === 'fighting' && fight ) {

			// the fish runs about at the fight's distance, the bobber dragged under near it
			this._wander += dt * ( 0.4 + fight.surge * 1.5 );
			_v.copy( this.fishPos ).sub( this.tip ).setY( 0 );
			const d0 = _v.length() || 1;
			_v.multiplyScalar( 1 / d0 );
			const sideways = _x.set( - _v.z, 0, _v.x ).multiplyScalar( Math.sin( this._wander ) * 0.9 * dt * ( 1 + fight.surge ) );
			const dist = Math.max( 1, fight.distance );
			this.fishPos.set( this.tip.x + _v.x * dist, 0, this.tip.z + _v.z * dist ).add( sideways );
			this.bobber.x += ( this.fishPos.x - this.bobber.x ) * ( 1 - Math.exp( - dt * 6 ) );
			this.bobber.z += ( this.fishPos.z - this.bobber.z ) * ( 1 - Math.exp( - dt * 6 ) );
			if(this.waterFresh)this.bobber.y += ( this.waterY - 0.05 - 0.2 * fight.surge - this.bobber.y ) * ( 1 - Math.exp( - dt * 8 ) );

		} else if ( this.state === 'landing' ) {

			// lifted out and swung in to hang in front of you, a little right of centre and below eye level
			const k = Math.min( 1, this.t / 0.6 );
			const e = k * k * ( 3 - 2 * k );
			const fwd = cam.getWorldDirection( _x ).setY( 0 ).normalize();
			_v.copy( cam.position ).addScaledVector( fwd, 1.25 ).add( _h.set( - fwd.z, 0, fwd.x ).multiplyScalar( 0.15 ) );
			_v.y += 0.12;
			this.bobber.lerpVectors( this._landFrom || this.bobber, _v, e );
			this.bobber.y += Math.sin( e * Math.PI ) * 0.8;

		} else if ( this.state === 'retrieving' ) {

			// reel an empty line in: the bobber skims back to the rod
			_v.copy( this.tip ).sub( this.bobber ).setY( 0 );
			const d = _v.length();
			const step = Math.min( d, ( 3 + this.reelSpeed * 3 ) * dt );
			if ( d > 1e-3 ) this.bobber.addScaledVector( _v.multiplyScalar( 1 / d ), step );
			if(this.waterFresh)this.bobber.y += ( Math.max( this.waterY + 0.02, ground ) - this.bobber.y ) * ( 1 - Math.exp( - dt * 10 ) );
			if ( d < 2.2 ) this.setState( 'idle' );

		}

		// ---- line
		const out = this.lineInWater;
		this.lineOut = out ? this.tip.distanceTo( this.bobber ) : 0;

		const taut = this.state === 'fighting' ? Math.min( 1, ( fight ? fight.tension : 0 ) * 1.5 ) : this.state === 'retrieving' ? 0.6 : 0;
		const sag = this.lineOut * ( this.state === 'flying' ? 0.03 : 0.07 ) * ( 1 - taut ) + 0.02;
		const control=this.tip.clone().lerp(this.bobber,.5); control.y-=sag;
		// the line near the rod follows the rod's motion a little (whips on the flick)
		if ( this.state === 'flying' ) control.addScaledVector( _v.copy( this.tip ).sub( tipOld ), - 2 );
		if(out)this.visual.updateLine(this.tip,this.bobber,control);
		this.lineMesh.visible = visible && out;
		this.bobberMesh.visible = visible && out && this.state !== 'landing';
        if(!out||this.state==='landing')this.query.setFloatProbe(null);
		this.bobberMesh.position.copy( this.bobber );
		// a real float is a few pixels at casting range: grow it with distance so it stays readable
		const camD = this.bobber.distanceTo( cam.position );
		this.bobberMesh.scale.setScalar( Math.max( 1, camD / 7 ) );
		// bobber tilts toward the pull
		this.bobberMesh.rotation.set( this.dip * 0.4, 0, 0 );

	}

}

