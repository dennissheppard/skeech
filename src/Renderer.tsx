// Renderer.ts
import type { BoardModel } from './BoardModel';
import { IUser } from './IUser';
import { PresenceMeta } from './LobbyManager';
import { Vec, len, clamp, add, mul, applyFriction, estimateSpin } from './PhysicsEngine';
import { WorldSpace } from './WorldSpace';
export type BallView = { pos:{x:number;y:number}; r:number };


export type RendererHandlers = {
  showUserProfile?: (userId: string, userName: string) => void;
  resetGame?: () => void;
  requestRestart?: () => void;
  requestQuit?: () => void;
  returnToLobby?: () => void;
  nextBall?: () => void;
  forgetUserLocal?: () => void;
  update?: (n:number) => void;
  getUserPreferences?: (userId: string) => Promise<any>;
  updateUserPreferences?: (userId: string, prefs: any) => Promise<any>;
  getUserData?: (userId: string) => Promise<any>;
  updateUserData?: (userId: string, userData: Partial<IUser>) => Promise<any>;
  onUsernameChanged?: (newUsername: string) => void;
  setRollDeadline?: () => void;
  // timer lifecycle
  startTimer?: () => void;   // start countdown for the current ball
  pauseTimer?: () => void;   // pause during modals
  resumeTimer?: () => void;  // resume when modal closes
  // Lobby actions
  lobbyInvite?: (user: PresenceMeta) => void;  // when Invite clicked with a selected user
  lobbySolo?: () => void;                      // when Solo Game is chosen
  // End-game actions
  requestRematch?: () => void;                 // when Rematch button is clicked  
  // input is grouped so we don't clutter
  input?: {
    down?: (p: {x:number;y:number}, time: number) => void;
    move?: (p: {x:number;y:number}, time: number) => void;
    up?:   (p: {x:number;y:number}, time: number) => void;
  }
};

export class Renderer {
  currentUser: IUser | null;
  isMyTurn: boolean = false;
  players: number;
  canvas!: HTMLCanvasElement;
  overlay!: HTMLDivElement;
  ball: { pos:Vec; vel:Vec; r:number; spin:number; rolling:boolean };
  ballsLeft: number;
  baseBallR = 10; // starting ball size
  round: number = 1;
  raf = 0;
  world!: WorldSpace;
  private lastTime = 0;
  ctx!: CanvasRenderingContext2D;
  ballColor: string = '#9a9a9a'; // Default silver ball color
  boardBackgroundColor: string = '#5d432c'; // Default brown board background
  dpr = Math.max(1, (window as any).devicePixelRatio || 1);
  private lobbyRoot!: HTMLDivElement;
  private lobbyListEl!: HTMLDivElement;
  private lobbyInviteBtn!: HTMLButtonElement;
  private lobbySoloBtn!: HTMLButtonElement;
  private lobbySelected: PresenceMeta | null = null;
  private profileRoot!: HTMLDivElement;

  ovHTML: string = `<div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center"><div id="ovText" style="font-weight:700;font-size:22px;margin-bottom:8px;color:#fff"></div><div style="opacity:.85;margin-bottom:14px"></div><button id="ovBtn" class="skeech-btn" style="width:auto"></button></div>`;

  private handlers: RendererHandlers = {};
  setHandlers(h: RendererHandlers) { this.handlers = h; }

  setIsMyTurn(isMyTurn: boolean) { this.isMyTurn = isMyTurn; }
  
  private floaters: Array<{x:number;y:number;pts:number;born:number;dur:number}> = [];

  private generateBallGradient(baseColor: string): string[] {
    // Convert hex to RGB
    const hex = baseColor.replace('#', '');
    const r = parseInt(hex.substr(0, 2), 16);
    const g = parseInt(hex.substr(2, 2), 16);
    const b = parseInt(hex.substr(4, 2), 16);

    // Helper function to create color stops
    const createColor = (rMod: number, gMod: number, bMod: number): string => {
      const newR = Math.max(0, Math.min(255, r + rMod));
      const newG = Math.max(0, Math.min(255, g + gMod));
      const newB = Math.max(0, Math.min(255, b + bMod));
      return `rgb(${newR}, ${newG}, ${newB})`;
    };

    // Generate 5-stop metallic gradient for 3D effect
    return [
      createColor(120, 120, 120), // Bright highlight (stop 0.0)
      createColor(60, 60, 60),    // Light reflection (stop 0.2)
      baseColor,                  // Base color (stop 0.55)
      createColor(-40, -40, -40), // Shadow (stop 0.85)
      createColor(-80, -80, -80)  // Deep shadow (stop 1.0)
    ];
  }

  private addFloater(x:number, y:number, pts:number) {
    if (pts <= 0) return; // Don't show floaters for 0 or negative points
    this.floaters.push({ x, y, pts, born: performance.now(), dur: pts===5 ? 900 : 650 });
  }

  
  constructor(private board: BoardModel, world: WorldSpace, players: number, ballsLeft: number, user: IUser | null, ball: { pos:Vec; vel:Vec; r:number; spin:number; rolling:boolean }, round: number) {
    this.players = players;
    this.world = world;
    this.ballsLeft = ballsLeft;
    this.currentUser = user;
    this.ball = ball;
    this.round = round;
  }

  resize() {
    this.world.setAspect(this.board.aspect);
    this.world.framePad       = this.board.framePad;
    this.world.moatPad        = this.board.moatPad;
    this.world.playPad        = this.board.playPad;
    this.world.slabHeightRatio= this.board.slabHeightRatio;
    this.board.resize(this.canvas, this.ctx, this.dpr);
  }

  private drawFloaters(ctx: CanvasRenderingContext2D, now:number) {
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      const t = (now - f.born) / f.dur;
      if (t >= 1) { this.floaters.splice(i,1); continue; }
      const alpha = 1 - t;
      const dy = -40 * t;
      const scale = f.pts===5 ? (1 + 0.15*Math.sin(t*8*Math.PI)) : 1;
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
    ctx.fillStyle = this.boardBackgroundColor; ctx.fillRect(moat.x, moat.y, moat.w, moat.h);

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
      ctx.beginPath();
      ctx.arc(h.cx, h.cy, h.r + 3, 0, Math.PI * 2);
      ctx.fillStyle = '#140f0b'; ctx.fill();
      ctx.beginPath(); 
      ctx.arc(h.cx, h.cy, h.r, 0, Math.PI * 2);
      ctx.fillStyle = '#000';
      ctx.fill();
    }

    ctx.strokeStyle = '#f2ede5'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(play.x + play.w * 0.08, play.y + play.h - 18); ctx.lineTo(play.x + play.w * 0.92, play.y + play.h - 18); ctx.stroke();

    const { play:playW } = this.world.worldRects();
    const ballScreen = this.world.worldToScreen(ball.pos, play, playW);
    const ballScreenR = this.world.worldLenToPx(ball.r, play, playW);
    const g = ctx.createRadialGradient(ballScreen.x - 0.35 * ballScreenR, ballScreen.y - 0.35 * + ballScreenR, Math.max(0.1, 0.1 * ballScreenR), ballScreen.x, ballScreen.y, ballScreenR);
    const gradientColors = this.generateBallGradient(this.ballColor);
    g.addColorStop(0.0, gradientColors[0]);
    g.addColorStop(0.2, gradientColors[1]);
    g.addColorStop(0.55, gradientColors[2]);
    g.addColorStop(0.85, gradientColors[3]);
    g.addColorStop(1.0, gradientColors[4]);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(ballScreen.x, ballScreen.y, ballScreenR, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(ballScreen.x - 0.35 * ballScreenR, ballScreen.y - 0.35 * ballScreenR, Math.max(1, ballScreenR * 0.38), 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fill();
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

        #skeech-root {
          width:100vw;
          height:100dvh;
          display:grid;
          grid-template-rows: 
            minmax(28px, 4vh)   /* Top bar much thinner */
            1fr;                /* Main game area */
          grid-template-columns:
            minmax(120px, 180px)  /* Left player panel */
            1fr                   /* Center board */
            minmax(120px, 180px); /* Right player panel */
          gap:0;
          overflow:hidden;
        }
        
        #skeech-topbar {
          grid-column: 1 / -1;
          grid-row: 1;
          background: #1a1a1a;
          border-bottom: 1px solid #333;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 12px;
          z-index: 100;
        }
        
        #skeech-left-panel, #skeech-right-panel {
          grid-row: 2;
          background: #0f0f0f;
          display: flex;
          flex-direction: column;
          padding: 8px;
          gap: 8px;
        }
        #skeech-left-panel { grid-column: 1; }
        #skeech-right-panel { grid-column: 3; }
        
        #skeech-center {
          grid-column: 2;
          grid-row: 2;
          display: flex;
          align-items: center;
          justify-content: center;
          background: transparent;
        }

        .topbar-section {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 11px;
        }
        
        .topbar-menu-btn {
          background: #333;
          border: 1px solid #555;
          color: #eee;
          padding: 3px 8px;
          border-radius: 4px;
          cursor: pointer;
          font-size: 11px;
        }
        
        .topbar-menu-btn:hover { background: #444; }
        
        .topbar-info {
          color: #ccc;
          font-weight: 500;
          font-size: 11px;
        }
        
        .topbar-balls {
          display: flex;
          align-items: center;
          gap: 4px;
        }
        
        .topbar-ball-dot {
          width: 8px; 
          height: 8px; 
          border-radius: 50%;
          background: radial-gradient(circle at 30% 30%, #fff 0%, #d0d0d0 30%, #8e8e8e 70%, #5a5a5a 100%);
          box-shadow: 0 0 0 1px rgba(255,255,255,0.15) inset;
        }
        
        .menu-dropdown {
          position: absolute;
          top: 100%;
          right: 0;
          background: #222;
          border: 1px solid #444;
          border-radius: 8px;
          box-shadow: 0 4px 12px rgba(0,0,0,0.5);
          z-index: 200;
          display: none;
          min-width: 120px;
        }
        
        .menu-dropdown.visible { display: block; }
        
        .menu-item {
          padding: 8px 12px;
          cursor: pointer;
          border: none;
          background: none;
          color: #eee;
          width: 100%;
          text-align: left;
          font-size: 13px;
        }
        
        .menu-item:hover { background: #333; }
        .menu-item:first-child { border-radius: 8px 8px 0 0; }
        .menu-item:last-child { border-radius: 0 0 8px 8px; }
        
        .player-card, .abacus-container, .skeech-tracker-card {
          background: rgba(255,255,255,0.06);
          border: 1px solid #333;
          border-radius: 8px;
          padding: 8px;
        }

        @keyframes rainbow-shimmer {
          0%, 100% { border-color: #ffadad; box-shadow: 0 0 7px #ffadad; }
          15% { border-color: #ffd6a5; box-shadow: 0 0 7px #ffd6a5; }
          30% { border-color: #fdffb6; box-shadow: 0 0 7px #fdffb6; }
          45% { border-color: #caffbf; box-shadow: 0 0 7px #caffbf; }
          60% { border-color: #9bf6ff; box-shadow: 0 0 7px #9bf6ff; }
          75% { border-color: #a0c4ff; box-shadow: 0 0 7px #a0c4ff; }
          90% { border-color: #bdb2ff; box-shadow: 0 0 7px #bdb2ff; }
        }

        .player-card.active-turn {
          border-width: 2px;
          padding: 7px; /* Adjust padding to keep size consistent */
          animation: rainbow-shimmer 3s linear infinite;
        }

        .player-card[style*="cursor: pointer"]:hover {
          background: rgba(255,255,255,0.12);
          transform: translateY(-1px);
          transition: all 0.2s ease;
        }

        .skeech-tracker-card {
            display: none; /* Hidden by default */
            flex-direction: column;
            gap: 4px;
        }
        .skeech-tracker-card.visible { display: flex; }
        .skeech-tracker-label {
            font-size: 10px;
            font-weight: bold;
            text-align: center;
            opacity: 0.7;
            text-transform: uppercase;
            letter-spacing: 0.5px;
        }
        @keyframes melt-out {
            from { opacity: 1; transform: scaleY(1); }
            to { opacity: 0; transform: scaleY(0); }
        }
        .skeech-tracker-card.hiding {
            display: flex; /* Make it visible for the animation */
            animation: melt-out 0.4s ease-out forwards;
            transform-origin: top;
        }

        @keyframes skeech-explode {
            0% { transform: scale(1); opacity: 1; }
            100% { transform: scale(2.5); opacity: 0; }
        }

        .skeech-tracker-card.success .skeech-tracker-hole.lit {
            animation: skeech-explode 0.6s ease-in-out forwards;
        }

        .skeech-tracker {
          display: flex;
          justify-content: space-around;
          align-items: center;
          background: rgba(0,0,0,0.2);
          border-radius: 6px;
          padding: 5px;
          margin-top: 4px;
          border: 1px solid rgba(255,255,255,0.1);
        }
        .skeech-tracker-hole {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: #333;
          color: #666;
          font-size: 11px;
          font-weight: bold;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.3s ease;
          border: 1px solid #222;
        }
        .skeech-tracker-hole.lit {
          color: #111;
          background: #fff;
          box-shadow: 0 0 10px #fff, 0 0 5px #fff inset;
        }

        /* Progressive brightness levels - slot machine vibes! */
        .skeech-tracker-hole.lit.dim {
          background: #888;
          color: #333;
          box-shadow: 0 0 5px #888, 0 0 2px #888 inset;
        }

        .skeech-tracker-hole.lit.bright {
          background: #fff;
          color: #111;
          box-shadow: 0 0 15px #fff, 0 0 8px #fff inset;
        }

        .skeech-tracker-hole.lit.blazing {
          background: #fff;
          color: #111;
          box-shadow: 0 0 25px #fff, 0 0 15px #fff inset, 0 0 35px rgba(255,255,255,0.8);
          animation: blazing-pulse 1.5s ease-in-out infinite;
        }

        @keyframes blazing-pulse {
          0%, 100% {
            box-shadow: 0 0 25px #fff, 0 0 15px #fff inset, 0 0 35px rgba(255,255,255,0.8);
            transform: scale(1);
          }
          50% {
            box-shadow: 0 0 35px #fff, 0 0 20px #fff inset, 0 0 50px rgba(255,255,255,1);
            transform: scale(1.05);
          }
        }

        /* Anticipation border for next hole */
        .skeech-tracker-hole.next-up {
          border: 2px solid #ffd700;
          animation: anticipation-spin 2s linear infinite;
          box-shadow: 0 0 8px rgba(255, 215, 0, 0.6);
        }

        @keyframes anticipation-spin {
          0% {
            border-color: #ffd700;
            box-shadow: 0 0 8px rgba(255, 215, 0, 0.6);
          }
          25% {
            border-color: #ff6b6b;
            box-shadow: 0 0 8px rgba(255, 107, 107, 0.6);
          }
          50% {
            border-color: #4ecdc4;
            box-shadow: 0 0 8px rgba(78, 205, 196, 0.6);
          }
          75% {
            border-color: #45b7d1;
            box-shadow: 0 0 8px rgba(69, 183, 209, 0.6);
          }
          100% {
            border-color: #ffd700;
            box-shadow: 0 0 8px rgba(255, 215, 0, 0.6);
          }
        }

        /* Jackpot ready state - all holes ready for final one */
        .skeech-tracker.jackpot-ready .skeech-tracker-hole:not(.lit) {
          animation: jackpot-anticipation 1s ease-in-out infinite;
        }

        @keyframes jackpot-anticipation {
          0%, 100% {
            border-color: #ffd700;
            box-shadow: 0 0 10px rgba(255, 215, 0, 0.5);
          }
          50% {
            border-color: #ff6b6b;
            box-shadow: 0 0 20px rgba(255, 107, 107, 0.8);
          }
        }

        @keyframes wildcard-fade {
          0% { opacity: 0; transform: scale(0.8); }
          50% { opacity: 0.5; transform: scale(1.1); }
          100% { opacity: 1; transform: scale(1); }
        }

        .skeech-tracker-hole.wildcard-animate {
          animation: wildcard-fade 0.6s ease-out;
        }
        
        .player-card-title {
          font-size: 11px;
          opacity: 0.8;
          margin-bottom: 4px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        
        .player-card-name {
          font-size: 14px;
          font-weight: bold;
          color: #fff;
        }
        
        .abacus-container {
          margin-bottom: 0;
        }
        
        .abacus-title {
          font-size: 11px;
          opacity: 0.8;
          margin-bottom: 4px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        
        .abacus-score {
          font-size: 18px;
          font-weight: bold;
          color: #fff;
          text-align: center;
        }
        #skeech-frame  {
          width:100%; height:100%;
          display:flex; align-items:center; justify-content:center;
          border:none; border-radius:0; box-shadow:none; overflow:hidden; padding:0; margin:0;
        }

        .skeech-btn {
          width:100%; padding:8px 10px; border-radius:12px;
          background:#222; border:1px solid #444; color:#eee; cursor:pointer;
          font-size:14px; line-height:1.1;
        }
        .skeech-btn:active { transform:translateY(1px); }

        .skeech-card { background:rgba(255,255,255,0.06); border:1px solid #333; border-radius:12px; padding:8px 10px; }

        #skeech-lobby {
          position: fixed; inset: 0; display: none;
          background: #0f0f0f; color: #eee;
          padding: 12px; box-sizing: border-box;
        }
        .skeech-lobby-wrap {
          height: 100%; max-width: 680px; margin: 0 auto;
          display: grid; grid-template-rows: auto 1fr auto; gap: 10px;
        }
        .skeech-lobby-header {
          display:flex; align-items:center; justify-content:space-between; gap:10px;
          position: relative;
        }
        .skeech-lobby-title {
          font-weight:700; font-size:18px;
          position: absolute;
          left: 50%;
          transform: translateX(-50%);
        }
        .skeech-lobby-list {
          border:1px solid #333; border-radius:12px; background:rgba(255,255,255,0.04);
          overflow:auto; padding:6px;
        }
        .skeech-lobby-row {
          display:flex; align-items:center; justify-content:space-between;
          gap:8px; padding:10px; border-radius:10px; cursor:pointer;
        }
        .skeech-lobby-row:hover { background: rgba(255,255,255,0.06); }
        .skeech-lobby-row.selected { outline: 2px solid #5aa3ff; background: rgba(90,163,255,0.12); }
        .skeech-lobby-name { font-size:14px; }
        .skeech-lobby-id { font-size:11px; opacity:.7; }
        .skeech-lobby-actions {
          display:grid; grid-template-columns: 1fr 1fr; gap:10px;
        }
        .skeech-btn-secondary {
          width:100%; padding:8px 10px; border-radius:12px;
          background:#1a1a1a; border:1px solid #444; color:#eee; cursor:pointer;
          font-size:14px; line-height:1.1;
        }
        .skeech-btn[disabled] { opacity:.5; cursor:not-allowed; }

        #skeech-profile {
          position: fixed; inset: 0; display: none;
          background: #0f0f0f; color: #eee;
          padding: 20px; box-sizing: border-box;
          z-index: 2000;
        }
        .skeech-profile-wrap {
          height: 100%; max-width: 800px; margin: 0 auto;
          display: grid; grid-template-rows: auto auto 1fr; gap: 20px;
        }
        .skeech-profile-header {
          display: flex; align-items: center; justify-content: space-between;
        }
        .skeech-profile-title {
          font-weight: 700; font-size: 24px;
        }
        .skeech-profile-section {
          background: rgba(255,255,255,0.06);
          border: 1px solid #333;
          border-radius: 12px;
          padding: 16px;
        }
        .skeech-profile-section h3 {
          margin: 0 0 12px 0;
          font-size: 18px;
          font-weight: 600;
          color: #fff;
        }
        .skeech-profile-content {
          overflow-y: auto;
        }

        .next-ball-btn {
          width:100%; padding:10px 12px; border-radius:12px;
          background:#1a4a72; border:1px solid #2d5aa0; color:#fff; cursor:pointer;
          font-size:14px; font-weight:600; line-height:1.1;
          margin-top: auto; /* Push to bottom of flex container */
          transition: background 0.2s ease;
        }
        .next-ball-btn:hover { background:#225585; }
        .next-ball-btn:active { transform:translateY(1px); background:#1a4a72; }

        @media (max-width: 500px) {
          #skeech-root {
            grid-template-columns: 90px 1fr 90px; /* Narrower side panels */
          }
          #skeech-topbar {
            padding: 0 8px; /* Reduce padding */
          }
          .topbar-info, .topbar-menu-btn {
            font-size: 10px; /* Smaller font in top bar */
          }
          .player-card-name {
            font-size: 13px; /* Smaller font in player cards */
          }
          .abacus-score {
            font-size: 16px;
          }
        }

      `;
      document.head.appendChild(style);
    }

    // Overlay (unchanged)
    this.overlay = document.createElement("div");
    this.overlay.style.cssText = "position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,0.6);z-index:1000";
    this.overlay.innerHTML = this.ovHTML;
    document.body.appendChild(this.overlay);
    //   this.handlers.resetGame?.();

    // --- Lobby Overlay (board is hidden when this is shown) ---
    this.lobbyRoot = document.createElement('div');
    this.lobbyRoot.id = 'skeech-lobby';
    this.lobbyRoot.innerHTML = `
      <div class="skeech-lobby-wrap">
        <div class="skeech-lobby-header">
          <button id="lobbyProfile" class="skeech-btn-secondary" style="width:auto">Profile</button>
          <div class="skeech-lobby-title">Skeech Lobby</div>
          <button id="lobbyLogout" class="skeech-btn-secondary" style="width:auto">Logout</button>
        </div>

        <div class="skeech-lobby-list" id="lobbyList" role="listbox" aria-label="Players"></div>

        <div class="skeech-lobby-actions">
          <button id="lobbySolo" class="skeech-btn">Solo Game</button>
          <button id="lobbyInvite" class="skeech-btn" disabled>Invite</button>
        </div>
      </div>`;
    document.body.appendChild(this.lobbyRoot);

    // --- Profile Modal ---
    this.createProfileModal();

    this.lobbyListEl = this.lobbyRoot.querySelector<HTMLDivElement>('#lobbyList')!;
    this.lobbyInviteBtn = this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbyInvite')!;
    this.lobbySoloBtn = this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbySolo')!;

    this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbyProfile')!.onclick = () => this.showProfileModal();
    this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbyLogout')!.onclick = () => {
      this.handlers.forgetUserLocal?.();
      window.location.reload();
    };
    this.lobbySoloBtn.onclick = () => this.handlers.lobbySolo?.();
    this.lobbyInviteBtn.onclick = () => {
      if (this.lobbySelected) this.handlers.lobbyInvite?.(this.lobbySelected);
    };    
  }

  private touchedThisBall = false;

  private createTopBar(): HTMLDivElement {
    const topBar = document.createElement("div");
    topBar.id = "skeech-topbar";

    // Left section (round info)
    const leftSection = document.createElement("div");
    leftSection.className = "topbar-section";
    
    const roundInfo = document.createElement("div");
    roundInfo.className = "topbar-info";
    roundInfo.id = "topbar-round";
    roundInfo.textContent = `Round ${this.round}`;
    leftSection.appendChild(roundInfo);

    // Center section (ball count with dots)  
    const centerSection = document.createElement("div");
    centerSection.className = "topbar-section";
    
    const ballsLabel = document.createElement("span");
    ballsLabel.className = "topbar-info";
    ballsLabel.textContent = "Balls:";
    
    const ballsContainer = document.createElement("div");
    ballsContainer.className = "topbar-balls";
    ballsContainer.id = "topbar-balls";
    this.updateBallDots(ballsContainer);
    
    centerSection.appendChild(ballsLabel);
    centerSection.appendChild(ballsContainer);

    // Right section (menu)
    const rightSection = document.createElement("div");
    rightSection.className = "topbar-section";
    rightSection.style.position = "relative";
    
    const menuBtn = document.createElement("button");
    menuBtn.className = "topbar-menu-btn";
    menuBtn.textContent = "Menu";
    menuBtn.onclick = () => this.toggleMenu();
    
    const menuDropdown = document.createElement("div");
    menuDropdown.className = "menu-dropdown";
    menuDropdown.id = "menu-dropdown";
    
    // Menu items
    const menuItems = [
      { label: "Restart Game", handler: () => { this.handlers.requestRestart?.(); this.hideMenu(); } },
      { label: "Quit Game", handler: () => { this.handlers.requestQuit?.(); this.hideMenu(); } },
      { label: "Logout", handler: () => { this.handlers.forgetUserLocal?.(); window.location.reload(); } }
    ];
    
    menuItems.forEach((item, index) => {
      const menuItem = document.createElement("button");
      menuItem.className = "menu-item";
      menuItem.textContent = item.label;
      menuItem.onclick = item.handler;
      menuDropdown.appendChild(menuItem);
    });
    
    rightSection.appendChild(menuBtn);
    rightSection.appendChild(menuDropdown);

    topBar.appendChild(leftSection);
    topBar.appendChild(centerSection);  
    topBar.appendChild(rightSection);

    return topBar;
  }

  private toggleMenu() {
    const dropdown = document.getElementById("menu-dropdown");
    if (dropdown) {
      dropdown.classList.toggle("visible");
    }
  }

  private hideMenu() {
    const dropdown = document.getElementById("menu-dropdown");
    if (dropdown) {
      dropdown.classList.remove("visible");
    }
  }

  private updateBallDots(container: HTMLElement) {
    container.innerHTML = "";
    for (let i = 0; i < this.ballsLeft; i++) {
      const dot = document.createElement("div");
      dot.className = "topbar-ball-dot";
      container.appendChild(dot);
    }
  }

  private createPlayerCard(title: string, playerName: string, playerIndex: number): HTMLDivElement {
    const card = document.createElement("div");
    card.className = "player-card";
    card.id = `player-card-${playerIndex}`;

    const cardTitle = document.createElement("div");
    cardTitle.className = "player-card-title";
    cardTitle.textContent = title;

    const cardName = document.createElement("div");
    cardName.className = "player-card-name";
    cardName.textContent = playerName || "Waiting...";

    card.appendChild(cardTitle);
    card.appendChild(cardName);

    return card;
  }

  private updatePlayerCardInteractivity(cardElement: HTMLElement, playerName?: string, playerId?: string) {
    if (playerName && playerName !== "Waiting..." && playerId) {
      cardElement.style.cursor = 'pointer';
      cardElement.style.opacity = '1';
      cardElement.onclick = () => {
        console.log('Player card clicked:', playerName, playerId);
        this.handlers.showUserProfile?.(playerId, playerName);
      };
      cardElement.title = `View ${playerName}'s profile`;
    } else {
      cardElement.style.cursor = 'default';
      cardElement.style.opacity = '0.7';
      cardElement.onclick = null;
      cardElement.title = '';
    }
  }

  public updatePlayerCards(p1Name?: string, p1UserId?: string, p2Name?: string, p2UserId?: string) {
    const leftCard = document.getElementById("player-card-0");
    const rightCard = document.getElementById("player-card-1");

    if (leftCard) {
      const nameEl = leftCard.querySelector('.player-card-name') as HTMLElement;
      if (nameEl && p1Name) {
        nameEl.textContent = p1Name;
      }
      this.updatePlayerCardInteractivity(leftCard, p1Name, p1UserId);
    }

    if (rightCard) {
      const nameEl = rightCard.querySelector('.player-card-name') as HTMLElement;
      if (nameEl && p2Name) {
        nameEl.textContent = p2Name;
      }
      this.updatePlayerCardInteractivity(rightCard, p2Name, p2UserId);
    }
  }

  private createSkeechTracker(playerIndex: number): HTMLDivElement {
    const trackerContainer = document.createElement("div");
    trackerContainer.id = `skeech-tracker-card-${playerIndex}`;
    trackerContainer.className = "skeech-tracker-card hidden"; // Initially hidden via CSS

    trackerContainer.innerHTML = `
      <div class="skeech-tracker-label">Skeech-Tracker</div>
      <div class="skeech-tracker">
        <div class="skeech-tracker-hole hole-1">1</div>
        <div class="skeech-tracker-hole hole-3">3</div>
        <div class="skeech-tracker-hole hole-5">5</div>
        <div class="skeech-tracker-hole hole-wild">?</div>
      </div>
    `;
    return trackerContainer;
  }

  private createAbacusSection(playerId: string): HTMLDivElement {
    const abacusContainer = document.createElement("div");
    abacusContainer.className = "abacus-container";
    abacusContainer.id = `abacus-${playerId.toLowerCase().replace(/\s/g, '')}`;
    
    const abacusTitle = document.createElement("div");
    abacusTitle.className = "abacus-title";
    abacusTitle.textContent = "Score";
    
    const abacusScore = document.createElement("div");
    abacusScore.className = "abacus-score";
    abacusScore.textContent = "0";
    
    abacusContainer.appendChild(abacusTitle);
    abacusContainer.appendChild(abacusScore);
    
    return abacusContainer;
  }

  private buildBoard() {
    const root = document.createElement("div");
    root.id = "skeech-root";

    // Top bar
    const topBar = this.createTopBar();
    root.appendChild(topBar);

    // Left panel (player 1)
    const leftPanel = document.createElement("div");
    leftPanel.id = "skeech-left-panel";

    // Center (board)
    const centerCol = document.createElement("div");
    centerCol.id = "skeech-center";

    // Right panel (player 2)  
    const rightPanel = document.createElement("div");
    rightPanel.id = "skeech-right-panel";

    // --- Board frame: absolutely no extra chrome; canvas sits inside ---
    const frame = document.createElement("div");
    frame.id = "skeech-frame";
    this.canvas = document.createElement("canvas");
    this.canvas.style.touchAction = "none";
    this.canvas.style.display = "block";
    frame.appendChild(this.canvas);
    centerCol.appendChild(frame);

    // --- Player cards for side panels ---
    const leftPlayerCard = this.createPlayerCard("Player 1", "", 0);
    leftPanel.appendChild(leftPlayerCard);
    
    const leftAbacus = this.createAbacusSection("Player 1");
    leftPanel.appendChild(leftAbacus);

    const leftSkeechTracker = this.createSkeechTracker(0);
    leftPanel.appendChild(leftSkeechTracker);
    
    const rightPlayerCard = this.createPlayerCard("Player 2", "", 1);
    rightPanel.appendChild(rightPlayerCard);
    
    const rightAbacus = this.createAbacusSection("Player 2");
    rightPanel.appendChild(rightAbacus);

    const rightSkeechTracker = this.createSkeechTracker(1);
    rightPanel.appendChild(rightSkeechTracker);

    // Next Ball button at bottom of right panel
    const nextBallButton = document.createElement("button");
    nextBallButton.textContent = "Next Ball";
    nextBallButton.className = "next-ball-btn";
    nextBallButton.onclick = () => this.handlers.nextBall?.();
    rightPanel.appendChild(nextBallButton);


    // Mount panels
    root.appendChild(leftPanel);
    root.appendChild(centerCol);
    root.appendChild(rightPanel);

    // Remove only the existing game root if it exists, preserve other elements like profile modal
    const existingRoot = document.getElementById('skeech-root');
    if (existingRoot) {
      existingRoot.remove();
    }
    document.body.appendChild(root);

    // Ensure profile modal still exists after board creation
    this.ensureProfileModalExists();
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

    this.lastTime = 0;
    const step = (now: number) => { 
      if (this.lastTime === 0) {
        this.lastTime = now;
        this.raf = requestAnimationFrame(step);
        return;
      }

      const dt = (now - this.lastTime) / 1000;
      this.lastTime = now;

      // Cap dt to prevent physics glitches on long frames
      const maxDt = 1 / 30;
      this.handlers.update?.(Math.min(dt, maxDt));

      this.draw(this.ctx, this.dpr, this.canvas, this.ball);
      this.raf = requestAnimationFrame(step); 
    };
    this.raf = requestAnimationFrame(step);

    // Close menu when clicking outside
    document.addEventListener('click', (e) => {
      const dropdown = document.getElementById("menu-dropdown");
      const menuBtn = e.target as HTMLElement;
      if (dropdown && !dropdown.contains(menuBtn) && !menuBtn.classList.contains('topbar-menu-btn')) {
        this.hideMenu();
      }
    });

    //this.selfTest();
  }

  private handleDown(e: PointerEvent) {
    if (!this.isMyTurn) return;
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (!this.touchedThisBall) {
      this.touchedThisBall = true;
      this.handlers.startTimer?.();  // start countdown now
    }
    this.handlers.input?.down?.(p, performance.now());
  }
  private handleMove(e: PointerEvent) {
    if (!this.isMyTurn) return;
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    this.handlers.input?.move?.(p, performance.now());
  }
  private handleUp(e: PointerEvent) {
    if (!this.isMyTurn) return;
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

  public resetTrackers() {
    for (let i = 0; i < this.players; i++) {
        const trackerCard = document.getElementById(`skeech-tracker-card-${i}`);
        if (!trackerCard) continue;

        trackerCard.classList.remove('visible', 'hiding', 'success');
        trackerCard.classList.add('hidden');

        // Reset lights
        trackerCard.querySelectorAll('.lit').forEach(el => el.classList.remove('lit'));
        const wildCardEl = trackerCard.querySelector('.hole-wild');
        if (wildCardEl) {
            wildCardEl.textContent = '?';
        }
    }
  }

  updateHUD(currentPlayer: number, scores: number[], turnHits: number[], isSkeechPossible: boolean, isSkeechSuccess: boolean, wildcardHit: number | null, p1Name?: string, p2Name?: string, playerCount?: number, p1UserId?: string, p2UserId?: string) {
    // Update top bar round info
    const roundInfo = document.getElementById("topbar-round");
    if (roundInfo) {
      roundInfo.textContent = `Round ${this.round}`;
    }

    // Update top bar ball dots
    const ballsContainer = document.getElementById("topbar-balls");
    if (ballsContainer) {
      this.updateBallDots(ballsContainer);
    }

    // Update player cards and apply active turn indicator
    const leftCard = document.getElementById("player-card-0");
    const rightCard = document.getElementById("player-card-1");

    if (leftCard) {
        const nameEl = leftCard.querySelector('.player-card-name') as HTMLElement;
        if (nameEl) {
          nameEl.textContent = p1Name || "Waiting...";
        }

        // Update card interactivity
        this.updatePlayerCardInteractivity(leftCard, p1Name, p1UserId);
        leftCard.classList.toggle('active-turn', currentPlayer === 0);
    }

    if (rightCard) {
        const nameEl = rightCard.querySelector('.player-card-name') as HTMLElement;
        if (nameEl) {
          nameEl.textContent = p2Name || "Waiting...";
        }

        // Update card interactivity
        this.updatePlayerCardInteractivity(rightCard, p2Name, p2UserId);
        rightCard.classList.toggle('active-turn', currentPlayer === 1);
    }

    // --- Update Skeech Trackers ---
    // Show the CURRENT PLAYER's tracker under BOTH player HUDs in multiplayer
    // This way both players can see the active player's skeech potential
    for (let i = 0; i < 2; i++) {
        const trackerCard = document.getElementById(`skeech-tracker-card-${i}`);
        if (!trackerCard) continue;

        const isCurrentPlayerTracker = (currentPlayer === i);
        // Show tracker when skeech is possible and there are hits
        // In solo: only show current player's tracker
        // In multiplayer: show both trackers (so both players can see the skeech potential)
        const players = playerCount ?? this.players; // Use passed playerCount or fallback to this.players
        const shouldBeVisible = isSkeechPossible && turnHits.length > 0 && (
            (players === 1 && isCurrentPlayerTracker) || // Solo: only current player's tracker
            (players === 2 && isCurrentPlayerTracker) // Multiplayer: only show current player's tracker (but on both screens)
        );


        const isCurrentlyVisible = trackerCard.classList.contains('visible');

        if (shouldBeVisible) {
            trackerCard.classList.remove('hidden', 'hiding');
            trackerCard.classList.add('visible');

            const hits = turnHits;
            const hole1 = trackerCard.querySelector('.hole-1');
            const hole3 = trackerCard.querySelector('.hole-3');
            const hole5 = trackerCard.querySelector('.hole-5');
            const tracker = trackerCard.querySelector('.skeech-tracker');

            // Count total lit holes (including wildcard if present)
            const requiredHits = [1, 3, 5].filter(val => hits.includes(val));
            const totalLit = requiredHits.length + (wildcardHit ? 1 : 0);

            // Clear all previous classes
            [hole1, hole3, hole5].forEach(hole => {
                hole?.classList.remove('lit', 'dim', 'bright', 'blazing', 'next-up');
            });
            tracker?.classList.remove('jackpot-ready');

            // Apply progressive lighting - all lit holes have same brightness based on total progress
            let brightnessLevel = 'dim';
            if (totalLit >= 2) brightnessLevel = 'bright';
            if (totalLit >= 3) brightnessLevel = 'blazing';

            // Light up all hit holes with current brightness level
            [1, 3, 5].forEach(val => {
                const hole = trackerCard.querySelector(`.hole-${val}`);
                if (hits.includes(val)) {
                    hole?.classList.add('lit', brightnessLevel);
                }
            });

            // Only show spinning borders when 3 holes are lit (waiting for the 4th)
            if (totalLit === 3) {
                // Add jackpot-ready state for anticipation
                tracker?.classList.add('jackpot-ready');

                // Find which holes are still unlit and give them the spinning border
                [1, 3, 5].forEach(val => {
                    if (!hits.includes(val)) {
                        const hole = trackerCard.querySelector(`.hole-${val}`);
                        hole?.classList.add('next-up');
                    }
                });

                // Add border to wildcard if no wildcard hit yet
                if (!wildcardHit) {
                    const wildCardEl = trackerCard.querySelector('.hole-wild');
                    wildCardEl?.classList.add('next-up');
                }
            }

            const wildCardEl = trackerCard.querySelector('.hole-wild');
            if (wildCardEl) {
                // Clear wildcard classes
                wildCardEl.classList.remove('lit', 'dim', 'bright', 'blazing', 'wildcard-animate');

                if (wildcardHit) {
                    const wasQuestion = wildCardEl.textContent === '?';
                    wildCardEl.textContent = wildcardHit.toString();

                    // Apply same brightness level as other lit holes
                    wildCardEl.classList.add('lit', brightnessLevel);

                    // Trigger animation if changing from ? to number
                    if (wasQuestion) {
                        wildCardEl.classList.remove('wildcard-animate');
                        // Force reflow to restart animation
                        void (wildCardEl as HTMLElement).offsetHeight;
                        wildCardEl.classList.add('wildcard-animate');
                        // Remove animation class after animation completes
                        setTimeout(() => {
                            wildCardEl.classList.remove('wildcard-animate');
                        }, 600);
                    }
                } else {
                    wildCardEl.textContent = '?';
                    // If we have 3 required holes, make the wildcard pulsate with anticipation
                    if (totalLit === 3) {
                        // This is handled by the jackpot-ready class on the tracker
                    }
                }
            }

            if (isSkeechSuccess) {
                trackerCard.classList.add('success');
            }

        } else if (isCurrentlyVisible) {
            trackerCard.classList.remove('visible');
            trackerCard.classList.add('hiding');
            trackerCard.addEventListener('animationend', () => {
                trackerCard.classList.add('hidden');
                trackerCard.classList.remove('hiding', 'success');
                trackerCard.querySelectorAll('.lit').forEach(el => el.classList.remove('lit'));
            }, { once: true });
        }
    }

    // Update abacus scores
    const player1Abacus = document.getElementById("abacus-player1");
    const player2Abacus = document.getElementById("abacus-player2");
    
    if (player1Abacus && scores.length > 0) {
      const scoreEl = player1Abacus.querySelector(".abacus-score");
      if (scoreEl) {
        scoreEl.textContent = scores[0]?.toString() || "0";
      }
    }
    
    if (player2Abacus && scores.length > 1) {
      const scoreEl = player2Abacus.querySelector(".abacus-score");
      if (scoreEl) {
        scoreEl.textContent = scores[1]?.toString() || "0";
      }
    }
  }

  private modalOpen = false;

  public showModal(opts: { title:string; body:string; button?:string; onClose?:()=>void }) {
    const { title, body, button="OK", onClose } = opts;
    
    
    // Ensure overlay exists and is attached to DOM
    if (!this.overlay || !document.body.contains(this.overlay)) {
      this.overlay = document.createElement("div");
      this.overlay.style.cssText = "position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,0.8);z-index:9999";
      document.body.appendChild(this.overlay);
    }
    
    const html = `
      <div style="background:#111;padding:18px 20px;border:1px solid #444;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6);min-width:260px;max-width:90vw;text-align:center">
        <div style="font-weight:700;font-size:20px;margin-bottom:8px;color:#fff">${title}</div>
        <div id="modalBody" style="opacity:.85;margin-bottom:14px">${body}</div>
        <button id="modalBtn" class="skeech-btn" style="width:auto">${button}</button>
      </div>`;
    
    this.overlay.innerHTML = html;
    this.overlay.style.display = "flex";
    this.modalOpen = true;
    this.handlers.pauseTimer?.();
    
    
    const btn = this.overlay.querySelector<HTMLButtonElement>("#modalBtn");
    if (btn) {
      btn.onclick = () => {
        this.overlay.style.display = "none";
        this.modalOpen = false;
        this.handlers.resumeTimer?.();
        onClose?.();
      };
    } else {
      console.error("[showModal] Button not found in modal!");
    }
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

  public showTurnNotification(isMyTurn: boolean, playerName: string, round: number, onClose: () => void) {
    const title = `Round ${round}`;
    const body = isMyTurn
      ? `Your turn, <strong>${playerName}</strong>!`
      : `It's <strong>${playerName}</strong>'s turn.`;
    const button = "Continue";

    this.showModal({ title, body, button, onClose });
  }

  public updateModalBody(newBody: string) {
    if (!this.modalOpen) return;
    const bodyEl = this.overlay.querySelector<HTMLDivElement>('#modalBody');
    if (bodyEl) {
      bodyEl.innerHTML = newBody;
    }
  }

  public endGame(winner: IUser | { userId: string; userName: string }, loser?: IUser | { userId: string; userName: string } | null, scores?: [number, number], currentUser?: IUser) {
    this.ensureWinOverlay(winner, loser, scores, currentUser);
    this.showOverlay();
  }

  private ensureWinOverlay(winner: IUser | { userId: string; userName: string }, loser?: IUser | { userId: string; userName: string } | null, scores?: [number, number], currentUser?: IUser) {
    const winnerId = 'userId' in winner ? winner.userId : winner.id;
    const isWinner = currentUser?.id === winnerId;
    const isMultiplayer = loser !== undefined && loser !== null;

    // Map scores correctly - scores array is [player0Score, player1Score]
    // We need to figure out which player won and map scores accordingly
    const winnerScore = 21; // Winner always has 21 (hit target)
    const loserScore = isMultiplayer && scores ? (scores[0] === 21 ? scores[1] : scores[0]) : 0;

    const title = isWinner ? 'Victory!' : 'Game Over';
    const subtitle = isWinner
      ? (isMultiplayer ? `You beat ${loser?.userName}!` : 'You hit 21!')
      : `${winner.userName} wins!`;

    const scoreDisplay = isMultiplayer
      ? `<div style="margin:12px 0;color:#ccc;font-size:14px">
           ${winner.userName}: ${winnerScore} - ${loser!.userName}: ${loserScore}
         </div>`
      : '';

    this.overlay.innerHTML = `
      <div style="background:#111;padding:24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center">
        <div id="ovText" style="font-weight:700;font-size:24px;margin-bottom:8px;color:${isWinner ? '#4CAF50' : '#ff6b6b'}">${title}</div>
        <div id="ovSub" style="opacity:.85;margin-bottom:8px;font-size:16px">${subtitle}</div>
        ${scoreDisplay}
        <div style="display:flex;gap:12px;justify-content:center;margin-top:20px">
          ${isMultiplayer ? '<button id="rematchBtn" class="skeech-btn" style="width:auto">Rematch</button>' : ''}
          <button id="playAgainBtn" class="skeech-btn" style="width:auto">${isMultiplayer ? 'New Game' : 'Play Again'}</button>
          ${isMultiplayer ? '<button id="lobbyBtn" class="skeech-btn" style="width:auto;background:#666">Return to Lobby</button>' : ''}
        </div>
      </div>`;

    this.setupEndGameButtons(isMultiplayer);
  }

  private setupEndGameButtons(isMultiplayer: boolean) {
    const playAgainBtn = this.overlay.querySelector<HTMLButtonElement>('#playAgainBtn')!;
    playAgainBtn.onclick = () => {
      this.overlay.style.display = 'none';
      this.handlers.resetGame?.();
    };

    if (isMultiplayer) {
      playAgainBtn.style.display = 'none';
      const rematchBtn = this.overlay.querySelector<HTMLButtonElement>('#rematchBtn');
      const lobbyBtn = this.overlay.querySelector<HTMLButtonElement>('#lobbyBtn');

      if (rematchBtn) {
        rematchBtn.onclick = () => {
          this.overlay.style.display = 'none';
          this.handlers.requestRematch?.();
        };
      }

      if (lobbyBtn) {
        lobbyBtn.onclick = () => {
          this.overlay.style.display = 'none';
          this.handlers.returnToLobby?.();
        };
      }
    }
  }

  showOverlay(msg?: string, buttonText?: string, overlayButtonHandler?: ()=>void) {
    if (!document.body.contains(this.overlay)) document.body.appendChild(this.overlay);

    // If we're trying to show a custom overlay but the current HTML doesn't have the expected structure,
    // rebuild it with the standard overlay structure
    if (msg || buttonText) {
      const existingBtn = this.overlay.querySelector<HTMLButtonElement>('#ovBtn');
      if (!existingBtn) {
        // Rebuild the overlay with the standard structure
        this.overlay.innerHTML = `
          <div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center">
            <div id="ovText" style="font-weight:700;font-size:22px;margin-bottom:8px;color:#fff"></div>
            <div id="ovSub" style="opacity:.85;margin-bottom:14px"></div>
            <button id="ovBtn" class="skeech-btn" style="width:auto">OK</button>
          </div>`;
      }
    }

    if(msg) {
      const txt = this.overlay.querySelector<HTMLDivElement>('#ovText')!;
      txt.textContent = msg;
    }
    if(buttonText) {
      const btn = this.overlay.querySelector<HTMLButtonElement>('#ovBtn')!;
      btn.textContent = buttonText;
      if(overlayButtonHandler) {
        btn.onclick = overlayButtonHandler;
      }
    }

    this.overlay.style.display = 'flex';
  }

  hideOverlay() {
    if (this.overlay) this.overlay.style.display = 'none';
  }

  showTwoButtonDialog(msg: string, button1Text: string, button1Handler: () => void, button2Text: string, button2Handler: () => void) {
    // Create custom HTML with two buttons
    this.overlay.innerHTML = `
      <div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center">
        <div style="font-weight:700;font-size:18px;margin-bottom:16px;color:#fff;line-height:1.4">${msg}</div>
        <div style="display:flex;gap:12px;justify-content:center">
          <button id="btn1" class="skeech-btn" style="width:auto;background:#333">${button1Text}</button>
          <button id="btn2" class="skeech-btn" style="width:auto">${button2Text}</button>
        </div>
      </div>`;
    
    if (!document.body.contains(this.overlay)) document.body.appendChild(this.overlay);
    
    const btn1 = this.overlay.querySelector<HTMLButtonElement>('#btn1')!;
    const btn2 = this.overlay.querySelector<HTMLButtonElement>('#btn2')!;
    
    btn1.onclick = button1Handler;
    btn2.onclick = button2Handler;
    
    this.overlay.style.display = 'flex';
  }

  /** Show lobby and hide the board grid */
  public showLobby(users: PresenceMeta[]) {
    // Defensive guard: Ensure lobby and board are mutually exclusive
    const root = document.getElementById('skeech-root');
    if (root) root.style.display = 'none';

    if (!document.getElementById('skeech-lobby')) {
      this.buildDOM();
    }
    this.lobbyRoot.style.display = 'block';

    // Double-check board is hidden after showing lobby
    if (root && root.style.display !== 'none') {
      root.style.display = 'none';
    }
    this.renderLobbyList(users);
  }

  /** Hide lobby and show the board grid */
  public hideLobby() {
    // Defensive guard: Ensure lobby and board are mutually exclusive
    this.lobbyRoot.style.display = 'none';

    // Double-check lobby is hidden before showing board
    if (this.lobbyRoot.style.display !== 'none') {
      this.lobbyRoot.style.display = 'none';
    }
    this.buildBoard();

    // Ensure board is visible after hiding lobby
    const root = document.getElementById('skeech-root');
    if (root) {
      root.style.display = 'grid';
    }
    this.showBoard();
  }

  public async showProfileModal() {
    this.profileRoot.style.display = 'block';

    // Handle username section for current user
    const usernameSection = this.profileRoot.querySelector('#usernameSection') as HTMLElement;
    const editUsernameBtn = this.profileRoot.querySelector('#editUsernameBtn') as HTMLElement;
    if (usernameSection && this.currentUser) {
      usernameSection.style.display = 'block';
      this.updateUsernameDisplay(this.currentUser.userName);
      if (editUsernameBtn) editUsernameBtn.style.display = 'inline-block';
    }

    // Show preferences section for current user
    const prefsSection = this.profileRoot.querySelector('.skeech-profile-prefs') as HTMLElement;
    if (prefsSection) {
      prefsSection.style.display = 'block';
    }

    // Populate stats when modal opens
    this.updateProfileStats();
    // Load user preferences
    await this.loadUserPreferences();
  }

  public async showUserProfile(userId: string, userName: string) {
    // Show profile for any user (not just current user)
    this.profileRoot.style.display = 'block';

    // Update the profile header to show the user's name
    const profileHeader = this.profileRoot.querySelector('h2');
    if (profileHeader) {
      profileHeader.textContent = `${userName}'s Profile`;
    }

    // Handle username section visibility and content
    const usernameSection = this.profileRoot.querySelector('#usernameSection') as HTMLElement;
    const editUsernameBtn = this.profileRoot.querySelector('#editUsernameBtn') as HTMLElement;
    if (usernameSection) {
      if (userId === this.currentUser?.id) {
        // Show username section for current user with edit capability
        usernameSection.style.display = 'block';
        this.updateUsernameDisplay(userName);
        if (editUsernameBtn) editUsernameBtn.style.display = 'inline-block';
      } else {
        // Show username section for other users but without edit capability
        usernameSection.style.display = 'block';
        this.updateUsernameDisplay(userName);
        if (editUsernameBtn) editUsernameBtn.style.display = 'none';
      }
    }

    // Populate stats for the specified user
    await this.updateUserProfileStats(userId, userName);

    // Only show preferences section for current user
    const prefsSection = this.profileRoot.querySelector('.skeech-profile-prefs') as HTMLElement;
    if (prefsSection) {
      if (userId === this.currentUser?.id) {
        prefsSection.style.display = 'block';
        await this.loadUserPreferences();
      } else {
        prefsSection.style.display = 'none';
      }
    }
  }

  public hideProfileModal() {
    this.profileRoot.style.display = 'none';
  }

  private ensureProfileModalExists() {
    // Check if profile modal exists in DOM, if not, create it
    if (!document.getElementById('skeech-profile')) {
      this.createProfileModal();
    }
  }

  private createProfileModal() {
    // Create profile modal if it doesn't exist
    if (this.profileRoot && document.body.contains(this.profileRoot)) {
      return; // Already exists
    }

    this.profileRoot = document.createElement('div');
    this.profileRoot.id = 'skeech-profile';
    this.profileRoot.innerHTML = `
      <div class="skeech-profile-wrap">
        <div class="skeech-profile-header">
          <div class="skeech-profile-title">Player Profile</div>
          <button id="profileClose" class="skeech-btn-secondary" style="width:auto">Close</button>
        </div>

        <div class="skeech-profile-section" id="usernameSection">
          <h3>Username</h3>
          <div id="usernameDisplay" style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
            <span id="currentUsername" style="font-size: 16px; font-weight: 500; color: #fff; min-width: 120px;">Loading...</span>
            <button id="editUsernameBtn" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px; display: none;">Edit</button>
          </div>
          <div id="usernameEdit" style="display: none; gap: 12px; margin-bottom: 16px;">
            <input type="text" id="usernameInput" style="flex: 1; padding: 8px; border: 1px solid #444; border-radius: 4px; background: #2a2a2a; color: #fff; font-size: 14px;" maxlength="20" placeholder="Enter username">
            <button id="saveUsernameBtn" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Save</button>
            <button id="cancelUsernameBtn" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Cancel</button>
          </div>
        </div>
        <div class="skeech-profile-section skeech-profile-prefs">
          <h3>Preferences</h3>
          <div id="profilePreferences">
            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
              <label for="backgroundColorPicker" style="min-width: 140px;">Change background color:</label>
              <input type="color" id="backgroundColorPicker" value="#1a1a1a" style="width: 50px; height: 30px; border: 1px solid #444; border-radius: 4px; background: transparent; cursor: pointer;">
              <button id="saveBackgroundColor" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Save</button>
            </div>
            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
              <label for="ballColorPicker" style="min-width: 140px;">Change ball color:</label>
              <input type="color" id="ballColorPicker" value="#1a1a1a" style="width: 50px; height: 30px; border: 1px solid #444; border-radius: 4px; background: transparent; cursor: pointer;">
              <button id="saveBallColor" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Save</button>
            </div>
            <p style="opacity: 0.7; font-style: italic; margin-top: 12px;">More preferences coming soon...</p>
          </div>
        </div>

        <div class="skeech-profile-section skeech-profile-content">
          <h3>Statistics</h3>
          <div id="profileStats">
            <!-- Stats will be populated here -->
          </div>
        </div>
      </div>`;
    document.body.appendChild(this.profileRoot);

    // Attach event handlers
    this.profileRoot.querySelector<HTMLButtonElement>('#profileClose')!.onclick = () => this.hideProfileModal();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveBackgroundColor')!.onclick = () => this.saveBackgroundColor();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveBallColor')!.onclick = () => this.saveBallColor();
    this.profileRoot.querySelector<HTMLButtonElement>('#editUsernameBtn')!.onclick = () => this.editUsername();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveUsernameBtn')!.onclick = () => this.saveUsername();
    this.profileRoot.querySelector<HTMLButtonElement>('#cancelUsernameBtn')!.onclick = () => this.cancelUsernameEdit();
  }

  private editUsername() {
    const displayDiv = this.profileRoot.querySelector('#usernameDisplay') as HTMLElement;
    const editDiv = this.profileRoot.querySelector('#usernameEdit') as HTMLElement;
    const usernameInput = this.profileRoot.querySelector('#usernameInput') as HTMLInputElement;
    const currentUsernameSpan = this.profileRoot.querySelector('#currentUsername') as HTMLElement;

    if (displayDiv && editDiv && usernameInput && currentUsernameSpan) {
      displayDiv.style.display = 'none';
      editDiv.style.display = 'flex';
      usernameInput.value = currentUsernameSpan.textContent || '';
      usernameInput.focus();
    }
  }

  private async saveUsername() {
    const usernameInput = this.profileRoot.querySelector('#usernameInput') as HTMLInputElement;
    const newUsername = usernameInput.value.trim();

    if (!newUsername || newUsername.length < 1) {
      alert('Please enter a valid username');
      return;
    }

    if (!this.currentUser) {
      alert('No current user to update');
      return;
    }

    try {
      // Update the username via handler
      if (this.handlers.updateUserData) {
        await this.handlers.updateUserData(this.currentUser.id, { userName: newUsername });
        // Update local user object
        this.currentUser.userName = newUsername;
        // Update the display
        this.updateUsernameDisplay(newUsername);
        // Notify the main app that username changed
        this.handlers.onUsernameChanged?.(newUsername);
        this.cancelUsernameEdit();
      } else {
        alert('Username update is not available');
      }
    } catch (error) {
      console.error('Failed to update username:', error);
      alert('Failed to update username. Please try again.');
    }
  }

  private cancelUsernameEdit() {
    const displayDiv = this.profileRoot.querySelector('#usernameDisplay') as HTMLElement;
    const editDiv = this.profileRoot.querySelector('#usernameEdit') as HTMLElement;

    if (displayDiv && editDiv) {
      displayDiv.style.display = 'flex';
      editDiv.style.display = 'none';
    }
  }

  private updateUsernameDisplay(username: string) {
    const currentUsernameSpan = this.profileRoot.querySelector('#currentUsername') as HTMLElement;
    if (currentUsernameSpan) {
      currentUsernameSpan.textContent = username;
    }
  }

  private updateProfileStats() {
    const statsContainer = this.profileRoot.querySelector('#profileStats');
    if (!statsContainer || !this.currentUser) return;

    // Create stats display using correct IUser properties
    statsContainer.innerHTML = `
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; font-size: 14px;">
        <div>
          <div style="font-weight: 600; margin-bottom: 8px;">Game Statistics</div>
          <div style="margin-bottom: 4px;">Games Played: <span style="float: right;">${this.currentUser.gamesPlayed || 0}</span></div>
          <div style="margin-bottom: 4px;">Wins: <span style="float: right;">${this.currentUser.wins || 0}</span></div>
          <div style="margin-bottom: 4px;">Losses: <span style="float: right;">${this.currentUser.losses || 0}</span></div>
          <div style="margin-bottom: 4px;">Win Rate: <span style="float: right;">${this.currentUser.gamesPlayed ? Math.round((this.currentUser.wins || 0) / this.currentUser.gamesPlayed * 100) : 0}%</span></div>
        </div>
        <div>
          <div style="font-weight: 600; margin-bottom: 8px;">Scoring Statistics</div>
          <div style="margin-bottom: 4px;">Total Points: <span style="float: right;">${this.currentUser.pointsTotal || 0}</span></div>
          <div style="margin-bottom: 4px;">Avg Points/Game: <span style="float: right;">${this.currentUser.avgPPG ? this.currentUser.avgPPG.toFixed(1) : '0.0'}</span></div>
          <div style="margin-bottom: 4px;">Avg Points/Roll: <span style="float: right;">${this.currentUser.avgPPR ? this.currentUser.avgPPR.toFixed(1) : '0.0'}</span></div>
          <div style="margin-bottom: 4px;">Skeeches: <span style="float: right;">${this.currentUser.numOfSkeeches || 0}</span></div>
        </div>
      </div>
    `;
  }

  private async updateUserProfileStats(userId: string, userName: string) {
    const statsContainer = this.profileRoot.querySelector('#profileStats');
    if (!statsContainer) return;

    // Always fetch fresh data from the database to ensure stats are up-to-date
    try {
      const userData = await this.handlers.getUserData?.(userId);

      // If this is the current user, update our cached data as well
      if (userId === this.currentUser?.id && userData) {
        this.currentUser = userData;
      }
      if (!userData) {
        statsContainer.innerHTML = `
          <div style="text-align: center; color: #888; padding: 20px;">
            Unable to load profile data for ${userName}
          </div>
        `;
        return;
      }

      // Display the user's stats
      statsContainer.innerHTML = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; font-size: 14px;">
          <div>
            <div style="font-weight: 600; margin-bottom: 8px;">Game Statistics</div>
            <div style="margin-bottom: 4px;">Games Played: <span style="float: right;">${userData.gamesPlayed || 0}</span></div>
            <div style="margin-bottom: 4px;">Wins: <span style="float: right;">${userData.wins || 0}</span></div>
            <div style="margin-bottom: 4px;">Losses: <span style="float: right;">${userData.losses || 0}</span></div>
            <div style="margin-bottom: 4px;">Win Rate: <span style="float: right;">${userData.gamesPlayed ? Math.round((userData.wins || 0) / userData.gamesPlayed * 100) : 0}%</span></div>
          </div>
          <div>
            <div style="font-weight: 600; margin-bottom: 8px;">Scoring Statistics</div>
            <div style="margin-bottom: 4px;">Total Points: <span style="float: right;">${userData.pointsTotal || 0}</span></div>
            <div style="margin-bottom: 4px;">Avg Points/Game: <span style="float: right;">${userData.avgPPG ? userData.avgPPG.toFixed(1) : '0.0'}</span></div>
            <div style="margin-bottom: 4px;">Avg Points/Roll: <span style="float: right;">${userData.avgPPR ? userData.avgPPR.toFixed(1) : '0.0'}</span></div>
            <div style="margin-bottom: 4px;">Skeeches: <span style="float: right;">${userData.numOfSkeeches || 0}</span></div>
          </div>
        </div>
      `;
    } catch (error) {
      statsContainer.innerHTML = `
        <div style="text-align: center; color: #888; padding: 20px;">
          Error loading profile data for ${userName}
        </div>
      `;
    }
  }

  private async loadUserPreferences() {
    if (!this.currentUser || !this.handlers.getUserPreferences) return;

    try {
      const prefs = await this.handlers.getUserPreferences(this.currentUser.id);
      const bgColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#backgroundColorPicker');
      const ballColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#ballColorPicker');

      if (bgColorPicker) {
        const savedBgColor = prefs?.board_background_color || '#5d432c'; // Default to brown
        bgColorPicker.value = savedBgColor;
        this.boardBackgroundColor = savedBgColor; // Update renderer's board background color
      }
      if (ballColorPicker) {
        const savedBallColor = prefs?.ball_color || '#9a9a9a'; // Default to silver
        ballColorPicker.value = savedBallColor;
        this.ballColor = savedBallColor; // Update renderer's ball color
      }
    } catch (error) {
      console.error('Failed to load user preferences:', error);
    }
  }

  async loadGamePreferences(hostUserId?: string) {
    if (!this.handlers.getUserPreferences) return;

    // In multiplayer, use host's preferences; in solo, use current user's preferences
    const userId = hostUserId || this.currentUser?.id;
    if (!userId) return;

    try {
      const prefs = await this.handlers.getUserPreferences(userId);

      // Load board background color
      const savedBgColor = prefs?.board_background_color || '#5d432c'; // Default to brown
      this.boardBackgroundColor = savedBgColor;

      // Load ball color
      const savedBallColor = prefs?.ball_color || '#9a9a9a'; // Default to silver
      this.ballColor = savedBallColor;
    } catch (error) {
      console.error('Failed to load game preferences:', error);
    }
  }

  private async saveColor(colorPicker: HTMLInputElement | null, saveButton: HTMLButtonElement | null, ballOrBackgroundColor: 'ball' | 'background') {
    if (!this.currentUser || !this.handlers.updateUserPreferences) return;
    const newColor = colorPicker?.value;
    if (!saveButton) {
      return;
    }

    try {
      // Disable button during save
      saveButton.disabled = true;
      saveButton.textContent = 'Saving...';

      const prefUpdate = ballOrBackgroundColor === 'ball' ?
        { ball_color: newColor } :
        { board_background_color: newColor };

      await this.handlers.updateUserPreferences(this.currentUser.id, prefUpdate);

      // Update the renderer's colors when saved
      if (ballOrBackgroundColor === 'ball' && newColor) {
        this.ballColor = newColor;
      } else if (ballOrBackgroundColor === 'background' && newColor) {
        this.boardBackgroundColor = newColor;
      }

      // Show success feedback
      saveButton.textContent = 'Saved!';
      setTimeout(() => {
        saveButton.textContent = 'Save';
        saveButton.disabled = false;
      }, 1000);

    } catch (error) {
      console.error('Failed to save background color:', error);
      saveButton.textContent = 'Error';
      setTimeout(() => {
        //saveButton.textContent = 'Save';
        saveButton.disabled = false;
      }, 2000);
    }

  }

  private async saveBallColor() {
    const colorPicker = this.profileRoot.querySelector<HTMLInputElement>('#ballColorPicker');
    const saveButton = this.profileRoot.querySelector<HTMLButtonElement>('#saveBallColor');
    this.saveColor(colorPicker, saveButton, 'ball');

  }

  private async saveBackgroundColor() {
    const colorPicker = this.profileRoot.querySelector<HTMLInputElement>('#backgroundColorPicker');
    const saveButton = this.profileRoot.querySelector<HTMLButtonElement>('#saveBackgroundColor');
    this.saveColor(colorPicker, saveButton, 'background');
  }

  public showBoard() {
    // Defensive guard: Ensure lobby and board are mutually exclusive
    this.lobbyRoot.style.display = 'none';

    const el = document.getElementById('skeech-root');
    if (el) {
      el.style.display = 'grid';
    } else {
      // Retry after a tick if not ready
      setTimeout(this.showBoard, 50);
    }
  }

  /** Re-render list (call whenever presence sync changes) */
  public updateLobby(users: PresenceMeta[]) {
    if (this.lobbyRoot.style.display !== 'block') return; // ignore if hidden
    this.renderLobbyList(users);
  }

  /** Build list UI from presence users */
  private renderLobbyList(users: PresenceMeta[]) {
    // preserve selection if possible
    const selectedId = this.lobbySelected?.userId ?? null;
    this.lobbySelected = null;

    this.lobbyListEl.innerHTML = '';
    if (!users.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'opacity:.75;padding:10px;font-size:13px';
      empty.textContent = 'No players online yet.';
      this.lobbyListEl.appendChild(empty);
      this.lobbyInviteBtn.disabled = true;
      return;
    }

    users.forEach(u => {
      const row = document.createElement('div');
      row.className = 'skeech-lobby-row';
      row.setAttribute('role', 'option');
      row.dataset.uid = u.userId;
      
      const isMe = u.userId === this.currentUser?.id;
      const inMatch = u.mode === 'in_match';
      const canInvite = !isMe && !inMatch;
      
      // Build the stats string
      if(!u.wins) u.wins = 0;
      if(!u.losses) u.losses = 0;
      if(!u.avgPPR) u.avgPPR = 0;
      
      const statsText = `W-L: ${u.wins}-${u.losses} | PPR: ${u.avgPPR.toFixed(2)}`;
      
      // Build status indicators
      let statusText = '';
      if (isMe) {
        statusText = '<span style="opacity:0.7; font-weight:normal;">(me)</span>';
      } else if (inMatch) {
        statusText = '<span style="opacity:0.6; font-weight:normal; color:#888;">(in a match)</span>';
      }
      
      // Build the row's inner HTML
      row.innerHTML = `
        <div class="skeech-lobby-name">${u.userName} ${statusText}</div>
        <div class="skeech-lobby-id">${statsText}</div>
      `;
      
      // Handle selection logic
      if (!canInvite) {
        row.style.cursor = 'default';
        row.style.opacity = isMe ? '1' : '0.6'; // Dim players in matches
        row.classList.add('disabled');
      } else {
        row.onclick = () => this.selectLobbyRow(row, u);
      }
      
      this.lobbyListEl.appendChild(row);
      if (selectedId && u.userId === selectedId) {
        this.selectLobbyRow(row, u, /*scroll*/ false);
      }
    });

    // if nothing auto-selected, keep Invite disabled
    if (!this.lobbySelected) this.lobbyInviteBtn.disabled = true;
  }

  private selectLobbyRow(row: HTMLDivElement, user: PresenceMeta, scroll: boolean = true) {
    // clear other selections
    Array.from(this.lobbyListEl.querySelectorAll('.skeech-lobby-row.selected'))
      .forEach(el => el.classList.remove('selected'));

    row.classList.add('selected');
    if (scroll) row.scrollIntoView({ block: 'nearest' });

    this.lobbySelected = user;
    // Only enable invite button if the user can actually be invited
    const canInvite = user.userId !== this.currentUser?.id && user.mode !== 'in_match';
    this.lobbyInviteBtn.disabled = !canInvite;
  }


  public showIncomingInvite(fromUserName: string, onAccept: () => void, onDecline: () => void) {
  const html = `
    <div style="background:#111;padding:18px 20px;border:1px solid #444;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6);min-width:280px;max-width:90vw;text-align:center">
      <div style="font-weight:700;font-size:20px;margin-bottom:8px;color:#fff">Match Request</div>
      <div style="opacity:.85;margin-bottom:14px"><strong>${fromUserName}</strong> wants a Skeech showdown. Accept?</div>
      <div style="display:flex;gap:8px;justify-content:center">
        <button id="invDecline" class="skeech-btn-secondary" style="width:auto">Decline</button>
        <button id="invAccept"  class="skeech-btn"            style="width:auto">Accept</button>
      </div>
    </div>`;
    this.overlay.innerHTML = html;
    this.overlay.style.display = 'flex';
    this.handlers.pauseTimer?.();

    this.overlay.querySelector<HTMLButtonElement>('#invAccept')!.onclick = () => {
      this.overlay.style.display = 'none';
      this.hideLobby();
      onAccept();
    };
    this.overlay.querySelector<HTMLButtonElement>('#invDecline')!.onclick = () => {
      this.overlay.style.display = 'none';
      this.handlers.resumeTimer?.();
      onDecline();
    };
  }

  public showInviteCancelled(fromUserName: string) {
    this.showModal({
      title: "Invite Canceled",
      body: `Your match invite from <strong>${fromUserName}</strong> was canceled.`,
      button: "OK"
    });
  }

  public showInviteDeclined(fromUserName: string) {
    this.hideOverlay();
    this.showModal({
      title: "Invite Declined",
      body: `<strong>${fromUserName}</strong> declined your match invite, wtf`,
      button: "OK"
    });
  }

  public showRestartRequest(fromUserName: string, accept: () => void, decline: () => void) {
    // Create a custom modal with two buttons for restart request
    this.overlay.style.display = 'flex';
    this.overlay.innerHTML = `
      <div style="background:#111;padding:18px 20px;border:1px solid #444;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6);min-width:260px;max-width:90vw;text-align:center">
        <div style="font-weight:700;font-size:18px;margin-bottom:8px;color:#fff">Restart Game?</div>
        <div style="opacity:.85;margin-bottom:16px;line-height:1.4">
          <strong>${fromUserName}</strong> wants to restart the current game. Do you accept?
        </div>
        <div style="display:flex;gap:8px;justify-content:center">
          <button id="acceptRestart" class="skeech-btn" style="width:auto;padding:8px 16px;background:#28a745;border-color:#28a745">Accept</button>
          <button id="declineRestart" class="skeech-btn" style="width:auto;padding:8px 16px;background:#dc3545;border-color:#dc3545">Decline</button>
        </div>
      </div>`;

    const acceptBtn = this.overlay.querySelector<HTMLButtonElement>('#acceptRestart')!;
    const declineBtn = this.overlay.querySelector<HTMLButtonElement>('#declineRestart')!;

    acceptBtn.onclick = () => {
      this.overlay.style.display = 'none';
      accept();
    };

    declineBtn.onclick = () => {
      this.overlay.style.display = 'none';
      decline();
    };
  }

  public showRestartAccepted(fromUserName: string) {
    this.showModal({
      title: "Restart Accepted!",
      body: `<strong>${fromUserName}</strong> accepted your restart request. Restarting game...`,
      button: "OK",
      onClose: () => {
        // Restart the game
        this.handlers.resetGame?.();
      }
    });
  }

  public showRestartDeclined(fromUserName: string) {
    this.showModal({
      title: "Restart Declined",
      body: `<strong>${fromUserName}</strong> demands the game be fought to the last breath!`,
      button: "OK"
    });
  }

  public showQuitGameConfirmation(confirmQuit: () => void) {
    // Create a custom modal with two buttons for quit confirmation
    this.overlay.style.display = 'flex';
    this.overlay.innerHTML = `
      <div style="background:#111;padding:18px 20px;border:1px solid #444;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6);min-width:300px;max-width:90vw;text-align:center">
        <div style="font-weight:700;font-size:18px;margin-bottom:8px;color:#fff">⚠️ Quit Game?</div>
        <div style="opacity:.85;margin-bottom:16px;line-height:1.4">
          You will forfeit this game and your opponent will be declared the winner. Are you sure you want to quit?
        </div>
        <div style="display:flex;gap:8px;justify-content:center">
          <button id="cancelQuit" class="skeech-btn" style="width:auto;padding:8px 16px;background:#6c757d;border-color:#6c757d">Cancel</button>
          <button id="confirmQuit" class="skeech-btn" style="width:auto;padding:8px 16px;background:#dc3545;border-color:#dc3545">Quit Game</button>
        </div>
      </div>`;

    const cancelBtn = this.overlay.querySelector<HTMLButtonElement>('#cancelQuit')!;
    const confirmBtn = this.overlay.querySelector<HTMLButtonElement>('#confirmQuit')!;

    cancelBtn.onclick = () => {
      this.overlay.style.display = 'none';
    };

    confirmBtn.onclick = () => {
      this.overlay.style.display = 'none';
      confirmQuit();
    };
  }

  public showOpponentQuit(opponentName: string) {
    this.showModal({
      title: "🎉 Victory!",
      body: `<strong>${opponentName}</strong> has forfeited the game. You win!`,
      button: "Back to Lobby",
      onClose: () => {
        // Return to lobby
        this.handlers.returnToLobby?.();
      }
    });
  }



}
