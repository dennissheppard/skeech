// BoardModel.ts
export type Rect = { x:number; y:number; w:number; h:number };
export type HoleAbs = { cx:number; cy:number; r:number; pts:1|3|5 };

export const baseWidth = 220;

export class BoardModel {
  // ---- Geometry knobs (moved from index.tsx) ----
  boardW = 240;
  boardH = 900;
  get aspect() { return this.boardH / this.boardW; }

  framePad = 14;
  moatPad  = 6;
  playPad  = 8;
  slabHeightRatio = 0.55;

  // Ball size as a fraction of play width (used by Skeech.resize)
  ballRadiusFrac = 0.03;

  // Chevrons + holes live here
  chevrons = {
    five:  { leftEdge: 0.15, rightEdge: 0.85, apexDepth: 0.12, gap: 0.04 },
    three: { leftEdge: 0.07, rightEdge: 0.93, apexDepth: 0.12, gap: 0.06 },
    one:   { leftEdge: 0.01, rightEdge: 0.99, apexDepth: 0.14, gap: 0.10 },
  } as const;

  holeSpec = [
    { x: 0.14, y: 0.48, rFrac: 0.08, pts: 1 as const },
    { x: 0.86, y: 0.48, rFrac: 0.08, pts: 1 as const },
    { x: 0.32, y: 0.28, rFrac: 0.06, pts: 3 as const },
    { x: 0.68, y: 0.28, rFrac: 0.06, pts: 3 as const },
    { x: 0.50, y: 0.08, rFrac: 0.04, pts: 5 as const },
  ];

  // ---- Helpers ----
  rects(canvas: HTMLCanvasElement, dpr: number) {
    const W = canvas.width / dpr;
    const H = canvas.height / dpr;
    const frame: Rect = { x: 0, y: 0, w: W, h: H };
    const moat:  Rect = { x: this.framePad, y: this.framePad, w: W - 2 * this.framePad, h: H - 2 * this.framePad };
    const play:  Rect = { x: moat.x + this.moatPad, y: moat.y + this.moatPad, w: moat.w - 2 * this.moatPad, h: moat.h - 2 * this.moatPad };
    const slab:  Rect = { x: play.x + this.playPad, y: play.y + this.playPad, w: play.w - 2 * this.playPad, h: Math.round(play.h * this.slabHeightRatio) };
    return { frame, moat, play, slab };
  }

  holesAbs(slab: Rect): HoleAbs[] {
    return this.holeSpec.map(h => ({
      cx: slab.x + h.x * slab.w,
      cy: slab.y + h.y * slab.h,
      r:  h.rFrac * slab.w,
      pts: h.pts,
    }));
  }

  holeGroups() {
    const ones   = this.holeSpec.filter(h => h.pts === 1);
    const threes = this.holeSpec.filter(h => h.pts === 3);
    const fives  = this.holeSpec.filter(h => h.pts === 5);
    const avg = (arr:number[]) => arr.reduce((a,b)=>a+b,0) / Math.max(arr.length,1);
    return { y1: avg(ones.map(h => h.y)), y3: avg(threes.map(h => h.y)), y5: avg(fives.map(h => h.y)) };
  }

  resize(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, dpr: number) {
    const aspect = this.aspect;

    // Let the parent decide available space; we’ll fill it
    const container = canvas.parentElement as HTMLElement;
    const availW = Math.max(260, container?.clientWidth  || window.innerWidth  - 24);
    const availH = Math.max(320, container?.clientHeight || window.innerHeight - 24);

    // Height-first: make it as tall as we can, then compute W by aspect
    let H = Math.floor(availH);
    let W = Math.floor(H / aspect);

    // If width would overflow, clamp to width and recompute height
    if (W > availW) { W = Math.floor(availW); H = Math.floor(W * aspect); }

    canvas.width  = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width  = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

}
