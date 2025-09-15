// Renderer.ts
import type { BoardModel } from './BoardModel';
import { IUser } from './IUser';
import { PhysicsEngine, Vec, len, clamp, add, mul, applyFriction, estimateSpin } from './PhysicsEngine';
export type BallView = { pos:{x:number;y:number}; r:number };

export const test = 5;
export type StatsSnapshot = {
  user: { userName: string; wins: number; losses: number; numOfSkeeches: number;
          avgPPG: number; avgPPR: number; avgRPG: number; gamesPlayed: number } | null;
  games: Array<{ isSoloGame: boolean; p1Score: number; p2Score: number|null;
                 skeechOccurred: boolean; timeStamp: number }>;
};

export type RendererHandlers = {
  requestStats?: () => void;
  resetGame?: () => void;
  nextBall?: () => void;
  forgetUserLocal?: () => void;
  update?: (n:number) => void;
  setRollDeadline?: () => void;
  // timer lifecycle
  startTimer?: () => void;   // start countdown for the current ball
  pauseTimer?: () => void;   // pause during modals
  resumeTimer?: () => void;  // resume when modal closes
  // input is grouped so we don’t clutter
  input?: {
    down?: (p: {x:number;y:number}, time: number) => void;
    move?: (p: {x:number;y:number}, time: number) => void;
    up?:   (p: {x:number;y:number}, time: number) => void;
  }
};

export class Renderer {
  currentUser: IUser | null;
  players: number;
  canvas!: HTMLCanvasElement;
  // hud!: HTMLDivElement;      // scores under the board
  statusEl!: HTMLDivElement; // status line under the scores
  overlay!: HTMLDivElement;  // end-of-game modal
  status = "Flick to roll";
  ball: { pos:Vec; vel:Vec; r:number; spin:number; rolling:boolean };
  ballsLeft: number;
  ballRadiusFrac = 0.023; // ball radius as fraction of play width (scales on mobile)
  baseBallR = 10; // starting ball size
  round: number = 1;
  raf = 0;
  // ---------------------------
  // Canvas & UI
  // ---------------------------
  ctx!: CanvasRenderingContext2D;
  dpr = Math.max(1, (window as any).devicePixelRatio || 1);  
  
  logoutBtn!: HTMLButtonElement;
  statsBtn!: HTMLButtonElement;
  statsDrawer!: HTMLDivElement;
  statsOpen: boolean = false;
  physics: PhysicsEngine;

  endGameHTML: string = `<div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center"><div id="ovText" style="font-weight:700;font-size:22px;margin-bottom:8px;color:#fff">Congrats!</div><div style="opacity:.85;margin-bottom:14px">You hit 21. Game over.</div><button id="ovBtn" class="skeech-btn" style="width:auto">Play again</button></div>`;

  private handlers: RendererHandlers = {};
  setHandlers(h: RendererHandlers) { this.handlers = h; } 

  
  private floaters: Array<{x:number;y:number;pts:number;born:number;dur:number}> = [];
  private addFloater(x:number, y:number, pts:number) {
    this.floaters.push({ x, y, pts, born: performance.now(), dur: pts===5 ? 900 : 650 });
  }

  // call once, when you create HUD/controls in Renderer (or expose a setter)
  attachStatsDrawer(el: HTMLDivElement) { this.statsDrawer = el; }

  // Skeech will call this to toggle (Renderer decides whether to fetch)
  toggleStats() {
    if (!this.statsOpen) {
      this.statsOpen = true;
      // ask controller for data; controller will call renderStats()
      this.handlers.requestStats && this.handlers.requestStats();
      if (this.statsDrawer) this.statsDrawer.style.display = 'block';
    } else {
      this.statsOpen = false;
      if (this.statsDrawer) this.statsDrawer.style.display = 'none';
    }
  }
  
  constructor(private board: BoardModel, players: number, ballsLeft: number, user: IUser | null, ball: { pos:Vec; vel:Vec; r:number; spin:number; rolling:boolean }, physics:PhysicsEngine, round: number) {
    this.players = players;
    this.ballsLeft = ballsLeft;
    this.currentUser = user;
    this.ball = ball;
    this.physics = physics;
    this.round = round;
    alert(test);
  }

  resize() {
    this.board.resize(this.canvas, this.ctx, this.dpr);
    
    // Scale ball by board width
    const { play } = this.board.rects(this.canvas, this.dpr);
    this.baseBallR = Math.max(6, play.w * this.ballRadiusFrac);
    console.debug('[Resize] play.w=%o, baseBallR=%o', play.w, this.baseBallR);
    if (!this.physics.sink.active && !this.ball.rolling) {
      this.ball.r = this.baseBallR;
    }

    if (!this.ball.rolling) {
      this.ball.pos = { x: play.x + play.w / 2, y: play.y + play.h - 30 };
    } else if (
      this.ball.pos.x < play.x ||
      this.ball.pos.x > play.x + play.w ||
      this.ball.pos.y < play.y ||
      this.ball.pos.y > play.y + play.h
    ) {
      this.ball.rolling = false;
      this.ball.pos = { x: play.x + play.w / 2, y: play.y + play.h - 30 };
    }

    //this.updateHUD();
  }

  private drawFloaters(ctx: CanvasRenderingContext2D, now:number) {
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      const t = (now - f.born) / f.dur;
      if (t >= 1) { this.floaters.splice(i,1); continue; }
      const alpha = 1 - t;
      const dy = -40 * t; // rise up
      const scale = f.pts===5 ? (1 + 0.15*Math.sin(t*8*Math.PI)) : 1; // subtle flair for +5
      ctx.save();
      ctx.globalAlpha = alpha*0.9;
      ctx.fillStyle = "#fff";
      ctx.font = `bold ${Math.round(18*scale)}px system-ui,Segoe UI,Roboto`;
      ctx.textAlign = "center";
      ctx.fillText("+"+f.pts, f.x, f.y + dy);
      ctx.restore();
    }
  }


  draw(ctx: CanvasRenderingContext2D, dpr: number, canvas: HTMLCanvasElement, ball: BallView) {
    const { frame, moat, play, slab } = this.board.rects(canvas, dpr);
    const W = frame.w, H = frame.h;

    ctx.clearRect(0, 0, W, H);

    const maple = ctx.createLinearGradient(0, 0, 0, H);
    maple.addColorStop(0, '#eadfcf'); maple.addColorStop(1, '#eadfcf');
    ctx.fillStyle = maple; ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
    ctx.fillStyle = '#5d432c'; ctx.fillRect(moat.x, moat.y, moat.w, moat.h);

    const yg = this.board.holeGroups();
    const drawChevron = (ny: number, leftEdge: number, rightEdge: number, apexDepth: number) => {
      const y = slab.y + ny * slab.h;
      ctx.beginPath();
      ctx.moveTo(slab.x + slab.w * leftEdge, y);
      ctx.lineTo(slab.x + slab.w * 0.50,      y + slab.h * apexDepth);
      ctx.lineTo(slab.x + slab.w * rightEdge, y);
      ctx.stroke();
    };

    ctx.lineWidth = 4; ctx.strokeStyle = '#111'; ctx.fillStyle = '#111';
    const ch = this.board.chevrons;
    drawChevron(yg.y1 + ch.one.gap,   ch.one.leftEdge,   ch.one.rightEdge,   ch.one.apexDepth);
    drawChevron(yg.y3 + ch.three.gap, ch.three.leftEdge, ch.three.rightEdge, ch.three.apexDepth);
    drawChevron(yg.y5 + ch.five.gap,  ch.five.leftEdge,  ch.five.rightEdge,  ch.five.apexDepth);

    ctx.font = 'bold 20px system-ui, -apple-system, Segoe UI, Roboto'; ctx.textAlign = 'center';
    ctx.fillText('1', slab.x + slab.w * 0.50, slab.y + yg.y1 * slab.h * 1.25);
    ctx.fillText('3', slab.x + slab.w * 0.50, slab.y + yg.y3 * slab.h * 1.22);
    ctx.fillText('5', slab.x + slab.w * 0.50, slab.y + yg.y5 * slab.h * 0.35);

    const holes = this.board.holesAbs(slab);
    for (const h of holes) {
      ctx.beginPath(); ctx.arc(h.cx, h.cy, h.r + 3, 0, Math.PI * 2); ctx.fillStyle = '#140f0b'; ctx.fill();
      ctx.beginPath(); ctx.arc(h.cx, h.cy, h.r,     0, Math.PI * 2); ctx.fillStyle = '#000';     ctx.fill();
    }

    ctx.strokeStyle = '#f2ede5'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(play.x + play.w * 0.08, play.y + play.h - 18); ctx.lineTo(play.x + play.w * 0.92, play.y + play.h - 18); ctx.stroke();

    // Ball (metallic)
    const b = ball;
    const g = ctx.createRadialGradient(b.pos.x - 0.35 * b.r, b.pos.y - 0.35 * b.r, Math.max(0.1, 0.1 * b.r), b.pos.x, b.pos.y, b.r);
    g.addColorStop(0.0, '#ffffff'); g.addColorStop(0.2, '#d9d9d9'); g.addColorStop(0.55, '#9a9a9a'); g.addColorStop(0.85, '#6f6f6f'); g.addColorStop(1.0, '#4a4a4a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.pos.x, b.pos.y, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(b.pos.x - 0.35 * b.r, b.pos.y - 0.35 * b.r, Math.max(1, b.r * 0.38), 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fill();
    // ...after drawing the ball
    this.drawFloaters(ctx, performance.now());
  }

  public notifyScored(cx:number, cy:number, pts:number) {
    this.addFloater(cx, cy, pts);
  }


  buildDOM() {
    // Inject global styles once
    if (!document.getElementById("skeech-mobile-style")) {
      const style = document.createElement("style");
      style.id = "skeech-mobile-style";
      style.textContent = `
        html, body { height:100%; margin:0; padding:0; background:#111; color:#eee; }

        /* Phone-first: rails 25/50/25, full viewport height, NO GAP */
        #skeech-root {
          width:100vw;
          height:100dvh;
          display:grid;
          grid-template-columns:
            minmax(25px, 25vw)
            minmax(130px, 50vw)
            minmax(25px, 25vw);
          gap:0;                 /* was 1px */
          overflow:hidden;
        }

        /* Vertical rails – skinny; trim padding so center gets more width */
        .skeech-rail {
          display:flex; flex-direction:column; align-items:stretch; gap:8px;
          width:100%; height:100%; overflow:auto;
          padding:4px;           /* was 6px */
          box-sizing:border-box;
          background:#0f0f0f;
        }

        /* Center column: NO background, NO extra chrome */
        #skeech-center {
          display:flex; align-items:center; justify-content:center;
          width:100%; height:100%; overflow:hidden; padding:0;
          background:transparent;        /* was orange */
        }
        #skeech-frame  {
          width:100%; height:100%;
          display:flex; align-items:center; justify-content:center;
          border:none; border-radius:0; box-shadow:none; overflow:hidden; padding:0; margin:0;
        }

        /* Narrow vertical buttons */
        .skeech-btn {
          width:100%; padding:8px 10px; border-radius:12px;
          background:#222; border:1px solid #444; color:#eee; cursor:pointer;
          font-size:14px; line-height:1.1;
        }
        .skeech-btn:active { transform:translateY(1px); }

        /* Cards */
        .skeech-card { background:rgba(255,255,255,0.06); border:1px solid #333; border-radius:12px; padding:8px 10px; }
        /* HUD cards */
        .skeech-hud-card { padding: 8px 10px; }
        .skeech-hud-title { font-size: 12px; opacity: .8; letter-spacing: .02em; margin-bottom: 4px; }
        .skeech-hud-body  { font-size: 14px; line-height: 1.2; }

        /* small dots row inside balls card */
        .skeech-ball-dots { display: flex; gap: 6px; align-items: center; }
        .skeech-ball-dot {
          width: 12px; height: 12px; border-radius: 50%;
          background: radial-gradient(circle at 30% 30%, #fff 0%, #d0d0d0 30%, #8e8e8e 70%, #5a5a5a 100%);
          box-shadow: 0 0 0 1px rgba(255,255,255,0.15) inset, 0 0 2px rgba(0,0,0,0.6);
        }

      `;

      document.head.appendChild(style);
    }

    // Root grid
    const root = document.createElement("div");
    root.id = "skeech-root";

    // Left rail (HUD)
    const leftCol = document.createElement("div");
    leftCol.className = "skeech-rail";

    // Center (board)
    const centerCol = document.createElement("div");
    centerCol.id = "skeech-center";

    // Right rail (controls)
    const rightCol = document.createElement("div");
    rightCol.className = "skeech-rail";

    // --- Board frame: absolutely no extra chrome; canvas sits inside ---
    const frame = document.createElement("div");
    frame.id = "skeech-frame";
    this.canvas = document.createElement("canvas");
    this.canvas.style.touchAction = "none";
    this.canvas.style.display = "block";
    frame.appendChild(this.canvas);
    centerCol.appendChild(frame);

    // --- HUD (vertical rail on the left) ---
    // helper to make a small titled card
    const mkHudCard = (id: string, title: string) => {
      const wrap = document.createElement("div");
      wrap.className = "skeech-card skeech-hud-card";
      wrap.id = id;

      const hdr = document.createElement("div");
      hdr.className = "skeech-hud-title";
      hdr.textContent = title;

      const body = document.createElement("div");
      body.className = "skeech-hud-body";

      wrap.appendChild(hdr);
      wrap.appendChild(body);
      return { wrap, body };
    };

    // Round
    const roundCard = mkHudCard("hudRound", "Round");
    leftCol.appendChild(roundCard.wrap);

    // Player / status (we’ll reuse statusEl to point at this body span)
    const playerCard = mkHudCard("hudPlayer", "Player");
    this.statusEl = playerCard.body;         // keep existing status text plumbing
    leftCol.appendChild(playerCard.wrap);

    // Score
    const scoreCard = mkHudCard("hudScore", "Score");
    leftCol.appendChild(scoreCard.wrap);

    // Balls left
    const ballsCard = mkHudCard("hudBalls", "Balls Left");
    leftCol.appendChild(ballsCard.wrap);

    // Stats drawer under HUD
    this.statsDrawer = document.createElement("div");
    this.statsDrawer.className = "skeech-card";
    this.statsDrawer.style.display = "none";
    leftCol.appendChild(this.statsDrawer);

    // --- Controls rail on the right ---
    const controls = document.createElement("div");
    controls.className = "skeech-card";
    controls.style.display = "flex";
    controls.style.flexDirection = "column";
    controls.style.gap = "8px";
    rightCol.appendChild(controls);

    const btn = (label: string, onClick: () => void) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = onClick;
      b.className = "skeech-btn";
      b.onpointerdown = e => e.preventDefault();
      return b;
    };
    controls.appendChild(btn("Reset",     () => this.handlers.resetGame?.()));
    controls.appendChild(btn("Next Ball", () => this.handlers.nextBall?.()));
    this.statsBtn = btn("Stats", () => this.toggleStats()); controls.appendChild(this.statsBtn);
    this.logoutBtn = btn("Logout", () => { this.handlers.forgetUserLocal?.(); window.location.reload(); }); controls.appendChild(this.logoutBtn);

    // Mount
    root.appendChild(leftCol);
    root.appendChild(centerCol);
    root.appendChild(rightCol);

    document.body.innerHTML = ""; // clear previous
    document.body.appendChild(root);

    // Overlay (unchanged)
    this.overlay = document.createElement("div");
    this.overlay.style.cssText = "position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,0.6);z-index:1000";
    this.overlay.innerHTML = this.endGameHTML;
    document.body.appendChild(this.overlay);
    this.overlay.querySelector<HTMLButtonElement>('#ovBtn')!.onclick = () => { this.overlay.style.display = 'none'; this.handlers.resetGame?.(); };

    // Context + loop
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D not supported or context unavailable");
    this.ctx = ctx;

    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.canvas.addEventListener("pointerdown", e => this.handleDown(e));
    this.canvas.addEventListener("pointermove", e => this.handleMove(e));
    this.canvas.addEventListener("pointerup", e => this.handleUp(e));
    this.canvas.addEventListener("pointercancel", e => this.handleUp(e));

    const step = () => { this.handlers.update?.(1/60); this.draw(this.ctx, this.dpr, this.canvas, this.ball); this.raf = requestAnimationFrame(step); };
    this.raf = requestAnimationFrame(step);    

    this.selfTest();
  }




  private touchedThisBall = false;

  private handleDown(e: PointerEvent) {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (!this.touchedThisBall) {
      this.touchedThisBall = true;
      this.handlers.startTimer?.();  // start countdown now
    }
    this.handlers.input?.down?.(p, performance.now());
  }
  private handleMove(e: PointerEvent) {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    this.handlers.input?.move?.(p, performance.now());
  }
  private handleUp(e: PointerEvent) {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    this.handlers.input?.up?.(p, performance.now());
  }

  // Runtime self-tests
  selfTest() {
    try {
      console.assert(this.canvas instanceof HTMLCanvasElement, 'Canvas element exists');
      console.assert(!!this.ctx, '2D context is available');
      
      console.assert(document.body.contains(this.canvas), 'Canvas attached');
      console.assert(document.body.contains(this.overlay), 'Overlay attached');
    } catch (e) { console.error('Self-test failed', e); throw e; }
  }

  updateHUD(currentPlayer: number, scores: number[]) {
    const who = this.currentUser ? this.currentUser.userName : "Guest";

    // Round card
    const roundBody = document.querySelector<HTMLDivElement>("#hudRound .skeech-hud-body");
    if (roundBody) roundBody.textContent = `${this.round}`;

    // Player card — also shows the countdown/status (we kept statusEl → this body)
    const playerBody = document.querySelector<HTMLDivElement>("#hudPlayer .skeech-hud-body");
    if (playerBody) {
      // Put name on first line, status/countdown on second
      const name = (this.players === 2) ? `P${currentPlayer + 1} — ${who}` : who;
      // keep whatever status text we already maintain
      playerBody.innerHTML = `<div>${name}</div><div style="opacity:.9">${this.status}</div>`;
      this.statusEl = playerBody.lastElementChild as HTMLDivElement; // keep existing reference
    }

    // Score card
    const scoreBody = document.querySelector<HTMLDivElement>("#hudScore .skeech-hud-body");
    if (scoreBody) {
      if (this.players === 2) {
        scoreBody.textContent = `P1: ${scores[0]}  |  P2: ${scores[1]}`;
      } else {
        scoreBody.textContent = `${scores[0]}`;
      }
    }

    // Balls Left card (icons)
    const ballsBody = document.querySelector<HTMLDivElement>("#hudBalls .skeech-hud-body");
    if (ballsBody) {
      const wrap = document.createElement("div");
      wrap.className = "skeech-ball-dots";
      for (let i = 0; i < this.ballsLeft; i++) {
        const d = document.createElement("span");
        d.className = "skeech-ball-dot";
        wrap.appendChild(d);
      }
      ballsBody.innerHTML = "";
      ballsBody.appendChild(wrap);
    }
  }


  // Skeech calls this after it has fetched data from repo
  renderStats(data: StatsSnapshot) {
    if (!this.statsDrawer) return;
    if (!data.user) {
      this.statsDrawer.innerHTML = `<div><strong>Guest</strong> — stats are not saved. Log in to track wins, SKEECHES, and averages.</div>`;
      return;
    }
    const u = data.user;
    const games = [...data.games].sort((a,b)=>b.timeStamp-a.timeStamp).slice(0,5);
    const fmtDate = (t:number)=> new Date(t).toLocaleString();
    const rows = games.map(g=>`<tr>
      <td>${g.isSoloGame? 'Solo':'Vs'}</td>
      <td>${g.p1Score}${g.p2Score!=null? '–'+g.p2Score:''}</td>
      <td>${g.skeechOccurred?'SKEECH':''}</td>
      <td>${fmtDate(g.timeStamp)}</td>
    </tr>`).join('');

    this.statsDrawer.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div><strong>${u.userName}</strong></div>
        <div>W-L: <strong>${u.wins}</strong> - <strong>${u.losses}</strong></div>
        <div>SKEECHES: <strong>${u.numOfSkeeches}</strong></div>
      </div>
      <div style="display:flex;gap:12px;margin-top:6px;flex-wrap:wrap">
        <div>avgPPG: <strong>${u.avgPPG}</strong></div>
        <div>avgPPR: <strong>${u.avgPPR}</strong></div>
        <div>avgRPG: <strong>${u.avgRPG}</strong></div>
        <div>Games: <strong>${u.gamesPlayed}</strong></div>
      </div>
      <div style="margin-top:10px">
        <div style="opacity:.85;margin-bottom:6px">Recent games</div>
        <table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead><tr style="text-align:left;opacity:.8"><th>Type</th><th>Score</th><th></th><th>Date</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4" style="opacity:.7">No games yet</td></tr>'}</tbody>
        </table>
      </div>`;
  }
  private modalOpen = false;

  private showModal(opts: { title:string; body:string; button?:string; onClose?:()=>void }) {
    const { title, body, button="OK", onClose } = opts;
    const html = `
      <div style="background:#111;padding:18px 20px;border:1px solid #444;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6);min-width:260px;max-width:90vw;text-align:center">
        <div style="font-weight:700;font-size:20px;margin-bottom:8px;color:#fff">${title}</div>
        <div style="opacity:.85;margin-bottom:14px">${body}</div>
        <button id="modalBtn" class="skeech-btn" style="width:auto">${button}</button>
      </div>`;
    this.overlay.innerHTML = html;
    this.overlay.style.display = "flex";
    this.modalOpen = true;
    this.handlers.pauseTimer?.();
    this.overlay.querySelector<HTMLButtonElement>("#modalBtn")!.onclick = () => {
      this.overlay.style.display = "none";
      this.modalOpen = false;
      this.handlers.resumeTimer?.();
      onClose?.();
      // restore overlay base content for win modal reuse if you like, not required
    };
  }

  public showTimeoutLostRoll() {
    this.showModal({
      title: "Time’s up",
      body: "You ran out of time. That roll counts as 0.",
      button: "Got it"
    });
  }

  public showRoundSummary(ptsThisRound:number, round:number, toGo:number) {
    const msg = ptsThisRound > 5
      ? `Great round! You scored <strong>${ptsThisRound}</strong> in round ${round}. Only <strong>${toGo}</strong> to go!`
      : `Nice try! You scored <strong>${ptsThisRound}</strong> in round ${round}. Only <strong>${toGo}</strong> to go!`;
    this.showModal({ title: "Round complete", body: msg, button: "Continue" });
  }




  private ensureWinOverlay() {
    // If another modal replaced the overlay content, rebuild the win template
    if (!this.overlay.querySelector('#ovText')) {
      this.overlay.innerHTML = `
        <div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center">
          <div id="ovText" style="font-weight:700;font-size:22px;margin-bottom:8px;color:#fff">Congrats!</div>
          <div id="ovSub" style="opacity:.85;margin-bottom:14px">You hit 21. Game over.</div>
          <button id="ovBtn" class="skeech-btn" style="width:auto">Play again</button>
        </div>`;
      const btn = this.overlay.querySelector<HTMLButtonElement>('#ovBtn')!;
      btn.onclick = () => { this.overlay.style.display = 'none'; this.handlers.resetGame?.(); };
    }
  }

  showOverlay(msg: string) {
    if (!document.body.contains(this.overlay)) document.body.appendChild(this.overlay);
    this.ensureWinOverlay();
    const txt = this.overlay.querySelector<HTMLDivElement>('#ovText')!;
    txt.textContent = msg;
    this.overlay.style.display = 'flex';
  }


}
