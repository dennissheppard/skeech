import { createRepo, type RepoAsync, rememberUserLocal, forgetUserLocal, getRememberedName } from "./repoToggle";
import { IUser, IGame, newUser } from "./IUser";
import { LocalRepo } from "./LocalRepo";         
import { isSkeechTurn } from "./rulesManager";
import { recalcAverages } from "./statsManager";
import { BoardModel } from './BoardModel';
import { Renderer } from './Renderer';
import { PhysicsEngine, Vec, len, clamp, add, mul, applyFriction, estimateSpin } from './PhysicsEngine';
import { LoginManager } from "./LoginManager";
import * as sw from "./serviceWorkerRegistration";
sw.register();

export {};

export function uuid() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

type Phase = 'normal' | 'over';

class Skeech {
  
  // Repo & user
  repo: RepoAsync = createRepo();

  currentUser: IUser | null = null; // null when Guest
 
  // ---------------------------
  // Game state
  // ---------------------------
  players = 1;                 // 1 or 2 (future)
  currentPlayer = 0;           // 0 or 1
  scores: number[] = [0, 0];   // main scores
  target = 21;                 // win target
  bustTo = 15;                 // overshoot penalty
  ballsPerTurn = 4;            // balls per player's turn
  ballsLeft = this.ballsPerTurn;
  round = 1;                   // UI only
  
  phase: Phase = 'normal';

  // Per-turn bookkeeping
  turnHits: number[] = [];

  // Per-game bookkeeping (for stats)
  rollsThisGame = 0;
  skeechOccurredThisGame = false;

  // Ball physics
  ball = { pos: { x: 0, y: 0 } as Vec, vel: { x: 0, y: 0 } as Vec, r: 10, spin: 0, rolling: false };  
  baseBallR = 10; //ball size base
  
  // Input
  isAiming = false;
  gesture: { points: Vec[]; start?: Vec; end?: Vec; tStart?: number; tEnd?: number } = { points: [] };

  raf = 0;

  // Roll timer (10s to initiate a roll)
  rollTimeoutMs = 10000;
  rollDeadline = 0;
  lastRemainSec = -1;

  board = new BoardModel();
  physics = new PhysicsEngine(this.board, this.ball);
  renderer = new Renderer(this.board, this.players, this.ballsLeft, this.currentUser, this.ball, this.physics, this.round);  
  loginManager = new LoginManager(this.currentUser, this.repo);

  constructor() {    
  }  

  async init() {
    this.currentUser = await this.loginManager.initLoginFlow();

    this.renderer.setHandlers({
      requestStats: async () => {
        const u = this.currentUser;
        if (!u) {
          this.renderer.renderStats({ user: null, games: [] });
          return;
        }
        const games = await this.repo.listGamesByUser(u.id);
        this.renderer.renderStats({
          user: {
            userName: u.userName,
            wins: u.wins, losses: u.losses, numOfSkeeches: u.numOfSkeeches,
            avgPPG: u.avgPPG, avgPPR: u.avgPPR, avgRPG: u.avgRPG, gamesPlayed: u.gamesPlayed
          },
          games: games.map(g => ({
            isSoloGame: g.isSoloGame,
            p1Score: g.p1Score,
            p2Score: g.p2Score,
            skeechOccurred: g.skeechOccurred,
            timeStamp: g.timeStamp
          }))
        });
      },
      resetGame: () => this.resetGame(),
      nextBall: () => this.nextBall(),
      forgetUserLocal: () => forgetUserLocal(),
      update: (n: number) => this.update(n),
      setRollDeadline: () => this.setRollDeadline(),
      startTimer: () => this.setRollDeadline(),     // start on first touch
      pauseTimer: () => { this.rollDeadline = 0; },  // simplest pause: clear deadline
      resumeTimer: () => { if (!this.ball.rolling) this.setRollDeadline(); },
      input: {
        down: (p, t) => this.onDownFromRenderer(p, t),
        move: (p, t) => this.onMoveFromRenderer(p, t),
        up:   (p, t) => this.onUpFromRenderer(p, t),
      }
    });
    
    this.renderer.currentUser = this.currentUser;
    this.renderer.buildDOM();       
    this.renderer.updateHUD(this.currentPlayer, this.scores);
  } 

  // Core physics + rules
  update(dt: number) {    
    const b = this.ball;
    this.physics.step(dt, {
      dpr: this.renderer.dpr,
      canvas: this.renderer.canvas,
      onDitch: () => { this.renderer.status = this.prefix() + "Into the ditch. 0"; this.nextBall(); },
      onStopped: () => { this.renderer.status = this.prefix() + "Stopped. 0"; this.nextBall(); },
      onSink: (_cx,_cy,_r, pts) => { this.startSinkHandledByPhysics(pts); },
    });

    // Idle timer for starting a roll
    if (!b.rolling && this.phase === 'normal' && !this.isAiming) {
      if (this.rollDeadline > 0) {
        const now = performance.now();
        const remain = Math.max(0, this.rollDeadline - now);
        const sec = Math.ceil(remain / 1000);
        if (sec !== this.lastRemainSec) {
          this.lastRemainSec = sec;
          if (sec > 0) { this.renderer.status = this.prefix() + `${sec}s to roll`; this.renderer.updateHUD(this.currentPlayer, this.scores); }
        }
        if (remain <= 0) { 
          this.renderer.showTimeoutLostRoll();
          this.nextBall();
          return;
        }
      }
    }     
  }

  startSinkHandledByPhysics(pts:number) {
    // mirrors afterSink flow
    if(pts) { this.onScore(pts); }
    this.ball.rolling = false;
    this.nextBall();
  }

  onScore(pts: number) {
    this.renderer.notifyScored(this.ball.pos.x, this.ball.pos.y, pts);
    this.scores[this.currentPlayer] += pts;
    this.turnHits.push(pts);
    if (isSkeechTurn(this.turnHits)) {
      console.warn('[Score] SKEECH detected this turn');
      if (!this.skeechOccurredThisGame) {
        this.skeechOccurredThisGame = true;            // only once per game
        this.scores[this.currentPlayer] = this.target; // auto-set to 21
        this.phase = 'over';
        this.finishGameSave();
        this.renderer.showOverlay(`SKEECH! ${this.currentUser ? this.currentUser.userName : 'Player'} wins`);
        return;
      }
    }

    if (this.scores[this.currentPlayer] > this.target) { console.warn('[Score] BUST > %o → %o', this.target, this.bustTo); this.scores[this.currentPlayer] = this.bustTo; this.renderer.status = this.prefix() + `Bust -> ${this.bustTo}`; }

    if (this.scores[this.currentPlayer] === this.target) { console.log('[Score] Reached %o. Game over.', this.target); this.phase = 'over'; this.finishGameSave(); this.renderer.showOverlay(`Congrats! ${this.currentUser ? this.currentUser.userName : 'Guest'} hit 21`); }

    this.renderer.updateHUD(this.currentPlayer, this.scores);
  }
  
  // End of ball / turn handling
  nextBall() {
    if (this.phase === 'over') return;
    const left = this.ballsLeft - 1;
    const { play } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
    // Count a roll whenever a ball actually finished its motion or timed out
    this.rollsThisGame += 1;    
    const endTurn = () => {
      this.turnHits = [];
      const isP1Turn = this.players === 2 && this.currentPlayer === 0;
      this.currentPlayer = isP1Turn ? 1 : 0;
      this.ballsLeft = this.ballsPerTurn;
      if (isP1Turn) {
        this.renderer.status = `P2's turn`;
      } else {
        this.round += 1;
        
        this.renderer.round = this.round;
        this.renderer.status = `Round ${this.round}`;
        this.physics.jitterTilt();
      }
      this.renderer.updateHUD(this.currentPlayer, this.scores);
    };

    if (left <= 0) {
      const ptsThisRound = this.turnHits.reduce((a,b)=>a+b,0);
      const remaining = Math.max(0, this.target - this.scores[this.currentPlayer]);
      this.renderer.showRoundSummary(ptsThisRound, this.round, remaining); 
      endTurn();
    } else { 
      this.ballsLeft = left; 
    }
    this.renderer.ballsLeft = this.ballsLeft;
    // Reset ball for next throw
    this.ball.pos = { x: play.x + play.w / 2, y: play.y + play.h - 30 };
    this.ball.vel = { x: 0, y: 0 };
    this.ball.spin = 0;
    this.ball.rolling = false;
    this.renderer.resize();
    this.setRollDeadline();
  }

  // Save game & update user stats (solo only for now)
  async finishGameSave() {
    console.log('[Game] save start');
    const isSoloGame = true; // current build is solo; multiplayer later
    const game: IGame = {
      id: uuid(), isSoloGame,
      p1UserId: this.currentUser ? this.currentUser.id : null,
      p2UserId: null,
      p1Score: this.scores[0],
      p2Score: null,
      rounds: this.round,
      rolls: this.rollsThisGame,
      points: this.scores[0],
      skeechOccurred: this.skeechOccurredThisGame,
      timeStamp: Date.now(),
    };
    this.repo.addGame(game);
    console.log('[Game] saved', game);

    if (this.currentUser) {
      const u = { ...this.currentUser } as IUser;
      u.gamesPlayed += 1;
      u.pointsTotal += game.points;
      u.rollsTotal += game.rolls;
      u.roundsTotal += game.rounds;
      if (game.skeechOccurred) u.numOfSkeeches += 1;
      // wins/losses only make sense for vs games; leave unchanged for solo
      u.updatedAt = Date.now();
      recalcAverages(u);
      this.currentUser = await this.repo.upsertUser(u);
    }
  }
  
  // Drawing
  draw() {
    this.renderer.draw(this.renderer.ctx, this.renderer.dpr, this.renderer.canvas, this.ball);
  }

  // Pointer input
  onDownFromRenderer(p:{x:number;y:number}, t:number) {
    //console.debug('[Input] down id=%o', e.pointerId);
    if (this.ball.rolling || this.phase === 'over' || this.physics.sink.active) return;
    //(e.target as Element).setPointerCapture(e.pointerId);
    this.ball.pos.x = p.x;
    this.ball.pos.y = p.y;
    this.isAiming = true;
    this.gesture = { points: [p], start: p, tStart: t };
    this.renderer.status = this.prefix() + 'Aim... flick to roll';
    this.rollDeadline = 0; // pause timer while aiming
    this.renderer.updateHUD(this.currentPlayer, this.scores);
  }

  onMoveFromRenderer(p:{x:number;y:number}, _t:number) { 
    if (!this.isAiming) return;    
    this.gesture.points.push(p);
    if (this.gesture.points.length > 120) this.gesture.points.shift();
  }

  onUpFromRenderer(p:{x:number;y:number}, t:number) {
      if (!this.isAiming) return;
      this.isAiming = false;
      this.gesture.end = p; this.gesture.tEnd = t;

      const pts = this.gesture.points; if (!pts.length) return;
      const N = Math.min(12, pts.length - 1);
      const a = pts[pts.length - 1 - N], b = pts[pts.length - 1];
      const dt = Math.max(0.016, (t - (this.gesture.tStart! + (pts.length - 1 - N) * 8)) / 1000);
      const vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
      if (vy >= -20 || this.ball.rolling) { this.renderer.status = this.prefix() + 'Flick upward to roll'; this.renderer.updateHUD(this.currentPlayer, this.scores); return; }

      const spin = estimateSpin(pts);
      const speedScale = 0.65;
      this.ball.vel = { x: vx * speedScale, y: vy * speedScale };
      this.ball.spin = spin;
      this.ball.rolling = true;
      this.rollDeadline = 0;
      this.renderer.status = this.prefix() + (spin > 0 ? 'Rolling... curve left' : spin < 0 ? 'Rolling... curve right' : 'Rolling...');
      this.renderer.updateHUD(this.currentPlayer, this.scores);
  }

  resetGame() {   

    this.scores = [0, 0]; this.round = 1; this.currentPlayer = 0;
    this.ballsLeft = this.ballsPerTurn;
    this.turnHits = [];
    this.phase = 'normal';
    this.renderer.status = 'Flick to roll';
    this.rollsThisGame = 0;
    this.skeechOccurredThisGame = false;
    const { play } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
    this.ball.pos = { x: play.x + play.w / 2, y: play.y + play.h - 30 }; this.ball.vel = { x: 0, y: 0 }; this.ball.spin = 0; this.ball.rolling = false;
    this.physics.resetTilt(this.physics.baseTiltX);
    this.physics.jitterTilt();
    this.setRollDeadline();
    this.renderer.round = 1;
    this.renderer.updateHUD(this.currentPlayer, this.scores);
    this.renderer.resize();
  }

  setRollDeadline() { this.lastRemainSec = -1; this.rollDeadline = performance.now() + this.rollTimeoutMs; }

  prefix() { return `${this.currentUser ? this.currentUser.userName + ': ' : ''}`; }
  
}

const sk = new Skeech();
sk.init();