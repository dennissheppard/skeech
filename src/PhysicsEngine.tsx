// PhysicsEngine.ts
import { baseWidth, Rect, type BoardModel } from "./BoardModel";
import { WorldSpace } from "./WorldSpace";

export type Vec = { x:number; y:number };

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const len = (v: Vec) => Math.hypot(v.x, v.y);
export const add = (a: Vec, b: Vec) => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a: Vec, k: number) => ({ x: a.x * k, y: a.y * k });
export function applyFriction(v: Vec, k: number, dt: number): Vec {
  const speed = len(v);
  if (speed < 1e-3) return { x: 0, y: 0 };
  const decel = k * speed;
  const newSpeed = Math.max(0, speed - decel * dt);
  const f = newSpeed / speed;
  return { x: v.x * f, y: v.y * f };
}

export function estimateSpin(points: Vec[]): number {
  if (points.length < 6) return 0;
  let spin = 0;
  for (let i = 2; i < points.length; i++) {
    const a = points[i - 2];
    const b = points[i - 1];
    const c = points[i];
    const ab = { x: b.x - a.x, y: b.y - a.y };
    const bc = { x: c.x - b.x, y: c.y - b.y };
    const cross = ab.x * bc.y - ab.y * bc.x;
    const mag = (Math.hypot(ab.x, ab.y) * Math.hypot(bc.x, bc.y)) || 1;
    spin += cross / mag;
  }
  return clamp(spin * 0.02, -0.8, 0.8);
}

export const baseTiltX = -10;      // constant slight left tilt; jittered per round by controller

export class PhysicsEngine {
  // --- Baseline physics (reset to sane defaults) ---
  frictionK = 0.35;     // rolling resistance
  spinK     = 130;      // swipe spin → lateral drift strength
  
  tiltX     = baseTiltX;
  stopSpeed = 10;       // stop threshold (px/s)
  dropSpeed = 260;      // max speed to allow a drop
  speedScale = 1.25;
  amountOfRandomTilt = (Math.random() * 2.4 - 1.2);

  // --- Rim behavior (realistic, less fussy) ---
  rimInnerFrac       = 0.50;  // inner capture radius as fraction of holeR
  rimOuterFrac       = 1.05;  // outer annulus where rimming can happen
  rimRadialDamp      = 0.18;  // damp radial velocity along rim
  rimInwardPull      = 140;   // inward bias while rimming
  rimTangentialBoost = 26;    // keep it circling a bit
  rimOuterEject      = 60;    // gentle push away at very outer edge
  rimStraightCos     = 0.985; // treat near‑straight approaches as clean sinks

  // --- Lip / rim impact (fast skim) ---
  lipRestitution   = 0.25; // how bouncy the rim is (applied to radial component)
  lipSpinKick      = 80;   // spin → extra tangential kick on pop
  lipNudge         = 1.3;  // slight outward position nudge (px) to avoid re-triggering
  lipCooldownMs    = 20;  // min time between pops on any one hole
  private lastLipMs = 0;   // internal cooldown timer

  world!: WorldSpace;

  // sink animation state
  sink = { active:false, cx:0, cy:0, r:0, t:0, dur:0.35, pts:0 };

  constructor(private board: BoardModel,
              public ball: { pos:Vec; vel:Vec; r:number; spin:number; rolling:boolean },
              world: WorldSpace) {
    this.board = board;
    this.ball = ball;
    this.world = world;
  }

  public setupPhysicsEngineForDevice() {
    // This logic breaks deterministic physics across devices with different screen sizes.
    // The physics parameters should be constant in world space.
    /*
    const canvas = document.querySelector('canvas') as HTMLCanvasElement;
    const dpr = Math.max(1, (window as any).devicePixelRatio || 1);
    const { play } = { play: { w: canvas ? ((canvas.width / dpr) - 40) : 300 } };
    const screenWidthRatio = play.w / baseWidth;
    
    this.spinK     = 140 * screenWidthRatio;
    this.tiltX     = -8  * screenWidthRatio; 
    this.stopSpeed = 10  * screenWidthRatio;
    this.dropSpeed = 210 * screenWidthRatio;
    this.rimInwardPull= 140 * screenWidthRatio;
    this.rimTangentialBoost= 30 * screenWidthRatio;
    this.rimOuterEject = 60 * screenWidthRatio;
    */
  }
  
  resetTilt() { 
    //baseTiltX = base;
    this.tiltX = baseTiltX;
  }
  jitterTilt() { this.tiltX = baseTiltX + this.amountOfRandomTilt; }

  step(dt:number,
       ctx:{onDitch:()=>void; onStopped:()=>void; onSink:(cx:number,cy:number,r:number,pts:number)=>void;
  }) {
    const b = this.ball;
    this.world.setAspect(this.board.aspect);
    this.world.framePad = this.board.framePad;
    this.world.moatPad = this.board.moatPad;
    this.world.playPad = this.board.playPad;
    this.world.slabHeightRatio = this.board.slabHeightRatio;
    const { play, slab } = this.world.worldRects();

    // ---- sink animation ----
    if (this.sink.active) {
      this.sink.t += dt / this.sink.dur;
      const t = clamp(this.sink.t, 0, 1);
      const e = t * t; // ease-in
      b.pos.x = this.sink.cx; b.pos.y = this.sink.cy; b.r = Math.max(1, this.sink.r * (1 - e));
      if (t >= 1) { this.sink.active = false; ctx.onSink(this.sink.cx, this.sink.cy, this.sink.r, this.sink.pts); }
      return;
    }

    if (!b.rolling) return;

    // ---- integrate motion (spin drift + tilt + friction) ----
    const drift = b.spin * (len(b.vel) / 200) * this.spinK;
    b.vel.x += drift * dt;
    b.vel.x += this.tiltX * dt;
    //console.log('THE TILT: + '+ this.tiltX + ' and the vel.x ' + b.vel.x);
    b.vel = applyFriction(b.vel, this.frictionK, dt);
    b.pos = add(b.pos, mul(b.vel, dt));

    // ---- slab edge: fall into moat with sink animation (0 pts) ----  
    // Use moat boundaries since that's what the user sees visually as the boundary
    const { moat } = this.world.worldRects();
    const leftHit   = (b.pos.x - b.r) <= moat.x;
    const rightHit  = (b.pos.x + b.r) >= (moat.x + moat.w);
    const topHit    = (b.pos.y - b.r) <= moat.y;
    const bottomHit = (b.pos.y + b.r) >= (moat.y + moat.h);
    
    // Debug edge detection
    if (leftHit || rightHit || topHit || bottomHit) {
      console.log('[Physics] Edge hit detected:', {
        ballPos: b.pos,
        ballR: b.r,
        moatBounds: moat,
        leftHit, rightHit, topHit, bottomHit,
        leftTest: b.pos.x - b.r,
        rightTest: b.pos.x + b.r,
        topTest: b.pos.y - b.r,
        bottomTest: b.pos.y + b.r
      });
    }
    
    if (leftHit || rightHit || topHit || bottomHit) {
      let cx = b.pos.x, cy = b.pos.y;
      if (leftHit)   { cx = moat.x;                cy = clamp(b.pos.y, moat.y, moat.y + moat.h); }
      if (rightHit)  { cx = moat.x + moat.w;       cy = clamp(b.pos.y, moat.y, moat.y + moat.h); }
      if (topHit)    { cx = clamp(b.pos.x, moat.x, moat.x + moat.w); cy = moat.y; }
      if (bottomHit) { cx = clamp(b.pos.x, moat.x, moat.x + moat.w); cy = moat.y + moat.h; }
      this.sink = { active:true, cx, cy, r:b.r, t:0, dur:0.28, pts:0 };
      return; // controller will treat onSink(...,0) as 0 points and advance
    }

        // ---- hole interaction ----
    const holes = this.board.holesAbs(slab);
    const nowMs = performance.now();
    for (const h of holes) {
      const dx = b.pos.x - h.cx, dy = b.pos.y - h.cy;
      const d  = Math.hypot(dx, dy);
      const holeR = h.r;

      const speed = Math.max(1e-6, len(b.vel));
      const slow  = speed < this.dropSpeed;

      // Decision radii
      const inner = this.rimInnerFrac * holeR;             // classic inner capture
      const edge  = holeR + b.r * 0.20;                    // near the lip (forgiving, but we’ll weight by angle/speed)
      const outer = this.rimOuterFrac * holeR + b.r * 0.4; // rimming band

      // Local polar frame
      const invD = d > 0 ? 1 / d : 0;
      const urx = d > 0 ? dx * invD : 0; // radial outward
      const ury = d > 0 ? dy * invD : 0;
      const utx = -ury, uty = urx;       // tangent (CCW)
      const v_r = b.vel.x * urx + b.vel.y * ury; // outward(+)/inward(-)
      const v_t = b.vel.x * utx + b.vel.y * uty; // tangential
      const cosToCenter = clamp((-v_r) / speed, -1, 1);
      const straightIn  = cosToCenter >= this.rimStraightCos;

      // ----------------------------
      // A) Clean straight-in capture
      // ----------------------------
      // Make this a little less "magnetic" by requiring we're slightly inside the edge
      // and actually pretty slow.
      if (d <= edge * 0.92 && slow && straightIn) {
        this.sink = { active:true, cx:h.cx, cy:h.cy, r:b.r, t:0, dur:0.35, pts:h.pts }; 
        return;
      }

      // ----------------------------
      // B) Inner capture (slow inside inner radius)
      // ----------------------------
      if (d < inner && slow) {
        this.sink = { active:true, cx:h.cx, cy:h.cy, r:b.r, t:0, dur:0.35, pts:h.pts }; 
        return;
      }

      // ------------------------------------------------
      // C) Edge-based forgiving capture (angle-weighted)
      // ------------------------------------------------
      // Favor inward motion more strongly at higher speeds to avoid "magnet" feel.
      // Require inward to beat tangential by a factor that relaxes as we slow down.
      if (d <= edge) {
        const inwardDominates = (-v_r) > Math.abs(v_t) * (slow ? 0.55 : 0.85);
        if (inwardDominates && speed < this.dropSpeed * (straightIn ? 1.1 : 0.95)) {
          this.sink = { active:true, cx:h.cx, cy:h.cy, r:b.r, t:0, dur:0.35, pts:h.pts }; 
          return;
        }
      }

      // ----------------------------------------------------------
      // D) Lip "pop" (fast skim) — simulate clipping the rim edge
      // ----------------------------------------------------------
      // If we're near the edge and still too fast to sink, bounce the radial component
      // and give a small tangential kick influenced by spin. Also nudge position outwards
      // a bit and cooldown to prevent repeated instant pops.
      if (d <= edge && !slow && (-v_r) > 0 && (nowMs - this.lastLipMs) > this.lipCooldownMs) {
        // reflect a portion of radial velocity outward (bounce)
        const v_r_out = -v_r * this.lipRestitution; // becomes outward (+)
        let newVx = utx * v_t + urx * v_r_out;
        let newVy = uty * v_t + ury * v_r_out;

        // spin -> tangential kick
        if (Math.abs(this.ball.spin) > 0.02) {
          const kick = this.lipSpinKick * Math.sign(this.ball.spin);
          newVx += utx * kick;
          newVy += uty * kick;
        }

        // slight outward nudge in position so we don’t immediately re-trigger the same test
        b.pos.x += urx * this.lipNudge;
        b.pos.y += ury * this.lipNudge;

        b.vel.x = newVx;
        b.vel.y = newVy;
        this.lastLipMs = nowMs;
        // continue integrating (don’t return)
      }

      // ----------------------------
      // E) Rimming (angle-agnostic)
      // ----------------------------
      const tangentShare = Math.abs(v_t) / (Math.abs(v_r) + Math.abs(v_t) + 1e-6);
      const inAnnulus    = d < outer && d > inner * 0.9;
      if (inAnnulus && tangentShare >= 0.6 && !straightIn) {
        const dampVr = v_r * this.rimRadialDamp;
        let newVx = utx * v_t + urx * dampVr;
        let newVy = uty * v_t + ury * dampVr;

        const pull = this.rimInwardPull * dt; newVx -= urx * pull; newVy -= ury * pull;
        if (Math.abs(v_t) > 1) { const boost = this.rimTangentialBoost * dt * Math.sign(v_t); newVx += utx * boost; newVy += uty * boost; }
        if (d > outer * 0.98) { const eject = this.rimOuterEject * dt; newVx += urx * eject; newVy += ury * eject; }

        b.vel.x = newVx; b.vel.y = newVy;

        // Less "must hit center": once we've crossed just inside the edge and conditions are right → drop
        if ((slow || (-v_r) > Math.abs(v_t) * 0.6) && d <= edge * 0.95) {
          this.sink = { active:true, cx:h.cx, cy:h.cy, r:b.r, t:0, dur:0.35, pts:h.pts }; 
          return;
        }
      }
    }


    // ---- stopped in field ----
    if (len(b.vel) < this.stopSpeed) { b.vel = { x:0, y:0 }; b.rolling = false; ctx.onStopped(); return; }
  }
}
