import { v4 } from 'uuid';

import { createRepo, type RepoAsync, rememberUserLocal, forgetUserLocal, getRememberedName } from "./repoToggle";
import { IUser, IGame } from "./IUser";
import { LocalRepo } from "./LocalRepo";         
import { isSkeechTurn } from "./rulesManager";
import { recalcAverages } from "./statsManager";
import { BoardModel } from './BoardModel';
import { Renderer } from './Renderer';
import { PhysicsEngine, Vec, estimateSpin } from './PhysicsEngine';
import { LoginManager } from "./LoginManager";
import * as sw from "./serviceWorkerRegistration";
import { LobbyManager, PresenceMeta } from './LobbyManager';
import { ReadyForNext, RollInput, RollResult, StateSync } from './MultiPlayerModel';
import { WorldSpace } from './WorldSpace';
sw.register();

export {};

export function uuid() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

// Config toggles
const ROLL_TIMER_ENABLED = false; // Set to true to enable 10s roll timer, false to disable for testing

type Phase = 'normal' | 'over';

class Skeech {  
  // Repo & user
  repo: RepoAsync = createRepo();
  currentUser!: IUser;
 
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

  // Multiplayer turn management
  isMultiplayer = false;       // true when in a match
  isMyTurn = true;             // am I the active player?
  isHost = false;              // did I send the invite? (host = player 0, guest = player 1)
  player1: { userId: string, userName: string } | null = null;
  player2: { userId: string, userName: string } | null = null;
  opponent: { userId: string, userName: string } | null = null;
  
  // State sync
  lastSyncTime = 0;
  syncInterval = 200; // ms

  // Ready synchronization
  private opponentReady = false;
  private waitingForOpponentReady = false;

  // Turn acknowledgement state - REMOVED to simplify

  // Per-turn bookkeeping
  turnHits: number[] = [];
  rollsThisGame = 0;
  skeechOccurredThisGame = false;

  // Ball physics
  ball = { pos: { x: 0, y: 0 } as Vec, vel: { x: 0, y: 0 } as Vec, r: 10, spin: 0, rolling: false, targetPos: undefined as {x: number, y: number} | undefined };  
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
  world = new WorldSpace();
  renderer = new Renderer(this.board, this.world, this.players, this.ballsLeft, this.currentUser, this.ball, this.round);
  physics = new PhysicsEngine(this.board, this.ball, this.world);
  loginManager = new LoginManager(this.currentUser, this.repo);  
  lobbyManager = new LobbyManager(this.repo);

  myRollResult: RollResult = {
    ballIndex: 0,
    kind: 'roll_result',
    round: 0,
    result: 'timeout',
    gameState: {
        scores: [0,0],
        ballsLeft: 0,
        currentPlayer: 0,
        round: 0,
        turnHits: []
      }
  };
  opponentRollResult!: RollResult;

  async init() {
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
      forgetUserLocal: () => {
        forgetUserLocal();
        this.lobbyManager.leaveLobby();
      },
        lobbySolo: () => {
        this.renderer.hideLobby();
        // ensure local game starts/resets as you want
      },
      lobbyInvite: (target) => {
        // send invite via lobby.broadcast
        const from = { userId: this.currentUser?.id, userName: this.currentUser?.userName };
        const to = { userId: target.userId, userName: target.userName };
        if (!from.userId || !from.userName) {
          console.error("Cannot send invite, current user is not defined.");
          return;
        }
        this.lobbyManager.sendInvite({ 
          kind:'invite',
          matchId: v4(),
          from:{ userId: this.currentUser?.id, userName: this.currentUser?.userName},
          to:{ userId: target.userId, userName: target.userName } 
        });
        
        this.renderer.showOverlay(`Waiting for ${target.userName}...`, "Cancel", () => {
          // Send cancellation message
          this.lobbyManager.sendInvite({
            kind: 'invite_cancel',
            from: from,
            to: to
          });
          // Cancel the invite and return to the lobby with the current user list
          this.renderer.hideOverlay();
          this.renderer.showLobby(this.lobbyManager.getList());
        });
      },
      update: (n: number) => this.update(n),
      setRollDeadline: () => this.setRollDeadline(),
      startTimer: () => { if (ROLL_TIMER_ENABLED) this.setRollDeadline(); },     // start on first touch
      pauseTimer: () => { if (ROLL_TIMER_ENABLED) this.rollDeadline = 0; },  // simplest pause: clear deadline
      resumeTimer: () => { if (ROLL_TIMER_ENABLED && !this.ball.rolling) this.setRollDeadline(); },
      input: {
        down: (p, t) => this.onDownFromRenderer(p, t),
        move: (p, t) => this.onMoveFromRenderer(p, t),
        up:   (p, t) => this.onUpFromRenderer(p, t),
      }
    });
    
    this.lobbyManager.setHandlers({
      showLobby: (users: PresenceMeta[]) => { this.renderer.showLobby(users);  },
      showInvite: (fromName: string, accept: ()=>void, decline: ()=>void) => this.renderer.showIncomingInvite(fromName,accept, decline),
      showInviteDeclined: (fromName: string) => this.renderer.showInviteDeclined(fromName),
      showInviteCancelled: (fromName: string) => this.renderer.showInviteCancelled(fromName),
      startMatch: (matchId: string, player1: { userId: string, userName: string }, player2: { userId: string, userName: string }) => {
        this.matchStart(matchId, player1, player2);
      },
      onOpponentRoll: (rollInput: RollInput) => {        
        // Receive world coordinates for deterministic physics
        this.round = rollInput.round;
        this.physics.tiltX = rollInput.tiltX;
        
        // Both position and velocity are in world coordinates
        this.ball.pos = { x: rollInput.start.x, y: rollInput.start.y };
        this.ball.vel = { x: rollInput.velFracPerSec.x, y: rollInput.velFracPerSec.y };
        this.ball.spin = rollInput.spin;
        this.ball.rolling = true;
        
        console.log('[Physics Sync] Opponent roll in world coords:', { 
          pos: this.ball.pos, 
          vel: this.ball.vel, 
          tiltX: this.physics.tiltX,
          round: this.round 
        });
      },
      onOpponentRollResult: (rollResult: RollResult) => {
        this.opponentRollResult = rollResult;
        
        // Store the opponent's result for comparison, but let local physics complete
        if (this.isMultiplayer && !this.isMyTurn) {
          console.log('[Sync] Received opponent RollResult - storing for verification:', rollResult);
          this.opponentRollResult = rollResult;          
          // Don't interrupt local physics - let it complete naturally
          // The local physics callbacks will check and sync with this result
          if(this.opponentRollResult.gameState.ballsLeft === 0) {
            this.handleTurnTransition();
          }
        }
      },
      onStateSync: (sync: StateSync) => {
        if (this.isMultiplayer && !this.isMyTurn) {
          const errorDistance = Math.sqrt(
            Math.pow(this.ball.pos.x - sync.pos.x, 2) +
            Math.pow(this.ball.pos.y - sync.pos.y, 2)
          );

          // Define a threshold. This will need tuning. 
          // Let's start with a fraction of the ball's radius.
          const correctionThreshold = this.ball.r * 10.1; 

          if (errorDistance > correctionThreshold) {
            // The error is significant, so apply a gentle nudge.
            // A smaller lerp factor will be smoother.
            const lerpFactor = 0.1;
            this.ball.pos.x = this.ball.pos.x * (1 - lerpFactor) + sync.pos.x * lerpFactor;
            this.ball.pos.y = this.ball.pos.y * (1 - lerpFactor) + sync.pos.y * lerpFactor;
            
            // Also nudge velocity and spin to match the authoritative state
            this.ball.vel.x = this.ball.vel.x * (1 - lerpFactor) + sync.vel.x * lerpFactor;
            this.ball.vel.y = this.ball.vel.y * (1 - lerpFactor) + sync.vel.y * lerpFactor;
            this.ball.spin = this.ball.spin * (1 - lerpFactor) + sync.spin * lerpFactor;
          }
        }
      },
      // Removed onTurnAck handler
      onReadyForNext: (ready: ReadyForNext) => {
        if (ready.userId !== this.currentUser.id) {
          console.log('[Ready] Opponent is ready for next ball');
          this.opponentReady = true;
          if (this.waitingForOpponentReady) {
            this.waitingForOpponentReady = false;
            this.setRollDeadline(); // Start the timer
          }
        }
      },
      onUserLeft: (userName: string) => {
        // Show dialog asking if they want to wait or leave
        this.renderer.showTwoButtonDialog(
          `${userName} has left the game. Do you want to wait for them to return or go back to the lobby?`,
          "Wait",
          () => {
            // User wants to wait - pause timer and hide dialog
            this.renderer.overlay.style.display = 'none';
            this.rollDeadline = 0; // pause timer
          },
          "Leave",
          async () => {
            // User wants to leave - go back to lobby
            this.renderer.overlay.style.display = 'none';
            if (this.matchControls) {
              await this.matchControls.close();
              this.matchControls = null;
            }
            await this.lobbyManager.updateMode('waiting');
            this.isMultiplayer = false;
            this.players = 1;
            this.player1 = null;
            this.player2 = null;
            this.opponent = null;
            this.isHost = false;
            this.renderer.showLobby(this.lobbyManager.getList());
          }
        );
      },
    });
    
    this.currentUser = await this.loginManager.initLoginFlow();
    if(!this.currentUser) return;
    this.lobbyManager.userJoin(this.currentUser);
    this.renderer.currentUser = this.currentUser;
    this.renderer.buildDOM();
    const ballRefFromRenderer = this.renderer['ball'];
    console.log('Renderer shares ball object?', ballRefFromRenderer === this.ball);

    this.renderer.updateHUD(this.currentPlayer, this.scores, this.currentUser.userName);
  }
  
  matchControls: any = null;

  async matchStart(matchId: string, player1: { userId: string, userName: string }, player2: { userId: string, userName: string }) {
    this.renderer.hideLobby();
    
    // Set user mode to 'in_match' for presence detection
    await this.lobbyManager.updateMode('in_match');
    
    // Initialize multiplayer state
    this.isMultiplayer = true;
    this.players = 2;
    this.player1 = player1;
    this.player2 = player2;
    this.opponent = this.currentUser.id === player1.userId ? player2 : player1;
    this.isHost = this.lobbyManager.isGameHost;
    
    // Guest (person who received invite) goes first - guest is player 0
    this.currentPlayer = 0;  // Always start with player 0 (guest)
    this.isMyTurn = !this.isHost;  // If I'm host, it's not my turn; if I'm guest, it is my turn
    
    this.world.setAspect(this.board.aspect);
    this.world.framePad       = this.board.framePad;
    this.world.moatPad        = this.board.moatPad;
    this.world.playPad        = this.board.playPad;
    this.world.slabHeightRatio= this.board.slabHeightRatio;
    this.physics.setupPhysicsEngineForDevice();
    this.resetBall();
    this.matchControls = await this.lobbyManager.startMatch(matchId);
    
    // Update HUD to show turn status
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1.userName, this.player2.userName);
    
    // Show initial turn notification modal
    const firstPlayerName = this.isMyTurn ? this.currentUser.userName : this.opponent?.userName;
    this.renderer.showModal({
      title: "Game Started!",
      body: this.isMyTurn 
        ? `You go first! Roll 4 balls.`
        : `<strong>${firstPlayerName}</strong> goes first. Wait for your turn.`,
      button: "Got it",
      onClose: () => {
        this.renderer.showBoard();
      }

    });
  }
  // Core physics + rules
  update(dt: number) {
    const now = performance.now();
    if (this.isMultiplayer && this.isMyTurn && this.ball.rolling && now - this.lastSyncTime > this.syncInterval) {
      this.matchControls.sendStateSync({
        kind: 'state_sync',
        pos: this.ball.pos,
        vel: this.ball.vel,
        spin: this.ball.spin
      });
      this.lastSyncTime = now;
    }

    const b = this.ball;
    // In multiplayer, only run physics callbacks for the active player's rolls
    // The waiting player just displays the opponent's ball movement but doesn't trigger game logic
    if (!this.isMultiplayer || this.isMyTurn) {
      // Active player or solo - run full physics with callbacks
      this.physics.step(dt, {      
      onDitch: () => { this.myRollResult.result = 'ditch'; this.nextBall(); },
      onStopped: () => { this.myRollResult.result = 'stop'; this.nextBall(); },
      onSink: (_cx,_cy,_r, pts) => { 
        this.myRollResult.result = "hole";
        if(this.myRollResult.result === "hole") {
          this.myRollResult.cx = _cx;
          this.myRollResult.cy = _cy;
          this.myRollResult.pts = pts;
        }       
        
        // Show floater at ball's current position, not hole center
        const { play: playPx } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
        const { play: playW } = this.world.worldRects();
        const screenPos = this.world.worldToScreen(this.ball.pos, playPx, playW);
        this.renderer.notifyScored(screenPos.x, screenPos.y, pts);
        
        this.startSinkHandledByPhysics(pts); }
      });
    } else {
      // Waiting player - run physics for visual display with callbacks that sync to authoritative result
      this.physics.step(dt, {
        onDitch: () => { this.syncWithOpponentResult('ditch'); },
        onStopped: () => { this.syncWithOpponentResult('stop'); },
        onSink: (_cx, _cy, _r, pts) => { this.syncWithOpponentResult('hole', pts, _cx, _cy); }
      });
    }

    // const playW_world = this.world.worldRects().play.w;
    // const playW_px    = this.board.rects(this.renderer.canvas, this.renderer.dpr).play.w;
    // console.debug('[spaces] world play.w=', playW_world, ' screen play.w=', playW_px);

    //console.debug('[spaces] ball.pos(world)=', this.ball.pos, ' playPx.w=', this.world.worldRects().play.w);

    // Idle timer for starting a roll - ONLY for active player
    if (ROLL_TIMER_ENABLED && !b.rolling && this.phase === 'normal' && !this.isAiming && (!this.isMultiplayer || this.isMyTurn)) {
      if (this.rollDeadline > 0) {
        const now = performance.now();
        const remain = Math.max(0, this.rollDeadline - now);
        const sec = Math.ceil(remain / 1000);
        if (sec !== this.lastRemainSec) {
          this.lastRemainSec = sec;
          if (sec > 0) { 
            this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName);
          }
        }
        if (remain <= 0) { 
          // Only active player can time out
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
    // Don't show floater here - it's handled in the physics callback
    this.scores[this.currentPlayer] += pts;
    this.turnHits.push(pts);
    if (isSkeechTurn(this.turnHits)) {
      console.warn('[Score] SKEECH detected this turn');
      if (!this.skeechOccurredThisGame) {
        this.skeechOccurredThisGame = true;            // only once per game
        this.scores[this.currentPlayer] = this.target; // auto-set to 21
        this.phase = 'over';
        this.finishGameSave();
        const winner = this.currentUser;
        this.renderer.endGame(winner);        
        return;
      }
    }

    if (this.scores[this.currentPlayer] > this.target) { 
      this.scores[this.currentPlayer] = this.bustTo;      
    }

    if (this.scores[this.currentPlayer] === this.target) { 
      this.phase = 'over';
      this.finishGameSave();
      const winner = this.currentUser;
      this.renderer.endGame(winner);
    }

    this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName);
  }
  
  // End of ball / turn handling
  nextBall() {
    this.ballsLeft--;
    const left = this.ballsLeft;
    console.log("balls left: " + left);
    this.myRollResult.ballIndex = 4 - this.ballsLeft;
    this.myRollResult.kind = "roll_result";
    this.myRollResult.round = this.round;
    
    // Add current game state to roll result for synchronization
    this.myRollResult.gameState = {
      scores: [this.scores[0], this.scores[1]],
      ballsLeft: this.ballsLeft, //TODO/NOTE: THIS WAS SUBTRACTING ONE FROM HERE, BUT I DON'T KNOW WHY
      currentPlayer: this.currentPlayer,
      round: this.round,
      turnHits: [...this.turnHits]
    };
    
    this.matchControls.sendRollResult(this.myRollResult);
    this.myRollResult = {
      ballIndex: 0,
      kind: 'roll_result',
      round: 0,
      result: 'timeout',
      gameState: {
        scores: [0,0],
        ballsLeft: 0,
        currentPlayer: 0,
        round: 0,
        turnHits: []
      }

    };
    if (this.phase === 'over') return;

    // Count a roll whenever a ball actually finished its motion or timed out
    this.rollsThisGame += 1;    

    if (left <= 0) {
      const ptsThisRound = this.turnHits.reduce((a,b)=>a+b,0);
      const remaining = Math.max(0, this.target - this.scores[this.currentPlayer]);
      
      // Only show round summary in solo mode or when both players have completed the round
      if (!this.isMultiplayer) {
        this.renderer.showRoundSummary(ptsThisRound, this.round, remaining);
      } else {
        // In multiplayer, just show points scored this turn
        // TODO: Show round summary for multiplayer, too!!
        // *********************************************************
      }      
      this.handleTurnTransition();
    } else { 
      this.renderer.ballsLeft = this.ballsLeft;
      // Reset ball for next throw - both players need this
      this.resetBall();
      console.log('[Ball Reset] Ball reset for next throw. isMyTurn:', this.isMyTurn, 'ballPos:', this.ball.pos, 'ballR:', this.ball.r);
      
      // Only the current player gets a roll deadline.
      // In multiplayer, wait for opponent ready signal before allowing next roll
      if (!this.isMultiplayer || this.isMyTurn) {
        if (this.isMultiplayer && this.isMyTurn) {
          // For active player in multiplayer, wait for opponent to be ready
          if (this.opponentReady) {
            this.opponentReady = false; // Reset for next ball
            this.setRollDeadline();
          } else {
            this.waitingForOpponentReady = true;            
          }
        } else {
          // Solo mode - start immediately
          this.setRollDeadline();
        }
      }
    }
  }

  private handleTurnTransition() {
    this.turnHits = [];
    
    if (this.isMultiplayer) {
      // In multiplayer: switch between player 0 and player 1
      const wasPlayer0Turn = this.currentPlayer === 0;
      
      if (wasPlayer0Turn) {
        // Player 0 (guest) finished, now Player 1 (host)'s turn
        this.currentPlayer = 1;
        // If I'm the host, I'm player 1, so when it's player 1's turn, it IS my turn
        // If I'm the guest, I'm player 0, so when it's player 1's turn, it's NOT my turn
        this.isMyTurn = this.isHost;
        this.ballsLeft = this.ballsPerTurn;
        const p1Name = this.isHost ? this.currentUser?.userName : this.opponent?.userName;          
      } else {
        // Player 1 (host) finished, round is complete - start new round with Player 0 (guest)
        this.currentPlayer = 0;
        this.round += 1;
        this.isMyTurn = !this.isHost;
        this.ballsLeft = this.ballsPerTurn;
        this.renderer.round = this.round;
        const p0Name = this.isHost ? this.opponent?.userName : this.currentUser?.userName;
        this.physics.jitterTilt();
      }
    } else {
      // Solo mode logic (unchanged)
      const isP1Turn = this.players === 2 && this.currentPlayer === 0;
      this.currentPlayer = isP1Turn ? 1 : 0;
      this.ballsLeft = this.ballsPerTurn;
      if (!isP1Turn) {          
        this.round += 1;
        this.renderer.round = this.round;          
        this.physics.jitterTilt();
      }
    }
    
    console.log(`[Turn Switch] currentPlayer: ${this.currentPlayer}, isMyTurn: ${this.isMyTurn}, round: ${this.round}`);
    
    // Update renderer's ball count before updating HUD
    this.renderer.ballsLeft = this.ballsLeft;
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName);
    
    // Reset ball for new turn/round
    this.resetBall();
    console.log('[Turn Switch] Ball reset for new turn. isMyTurn:', this.isMyTurn, 'ballPos:', this.ball.pos);
    
    // Show turn notification modal
    if (this.isMultiplayer) {
      const playerName = this.isMyTurn ? this.currentUser.userName : this.opponent?.userName;
      this.renderer.showModal({
        title: `Round ${this.round}`,
        body: this.isMyTurn 
          ? `<strong>${playerName}</strong>, it's your turn! Roll 4 balls.`
          : `<strong>${playerName}</strong>'s turn. Wait your turn.`,
        button: "Got it",
        onClose: () => {
          // After modal is dismissed, ensure active player can roll
          if (this.isMyTurn) {
            this.setRollDeadline();
          }
        }
      });
    }
  }

  // Sync passive player's physics result with authoritative opponent result
  private syncWithOpponentResult(localResult: string, localPts?: number, localCx?: number, localCy?: number) {
    if (!this.opponentRollResult) return; 
    // {
    //   console.log('[Physics Sync] No opponent result available yet - using local result as fallback:', localResult);
    //   // Use local result as fallback to keep game moving
    //   if (localResult === 'hole' && localPts) {
    //     this.scores[this.currentPlayer] += localPts;
    //     this.turnHits.push(localPts);
    //     this.renderer.status = this.prefix() + `Scored ${localPts}!`;
    //     // Show point floater at current ball location
    //     const { play: playPx } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
    //     const { play: playW } = this.world.worldRects();
    //     const screenPos = this.world.worldToScreen(this.ball.pos, playPx, playW);
    //     this.renderer.notifyScored(screenPos.x, screenPos.y, localPts);
    //   } else {
    //     this.turnHits.push(0);
    //     this.renderer.status = this.prefix() + (localResult === 'ditch' ? 'Into the ditch. 0' : 'Stopped. 0');
    //   }
      
    //   // Manually advance ball count and reset ball
    //   this.ballsLeft--;
    //   this.renderer.ballsLeft = this.ballsLeft;
    //   this.renderer.updateHUD(this.currentPlayer, this.scores);
      
    //   setTimeout(() => {
    //     this.matchControls.sendReadyForNext({
    //       kind: 'ready_for_next',
    //       round: this.round,
    //       ballIndex: 4 - this.ballsLeft,
    //       userId: this.currentUser.id
    //     });
    //     this.resetBall();
    //     console.log('[Ball Reset] After fallback sync - ballsLeft:', this.ballsLeft, 'ballPos:', this.ball.pos, 'ballR:', this.ball.r);
    //   }, 1000);
    //   return;
    // }
    
    // Use authoritative opponent result for game state
    const authResult = this.opponentRollResult;
    console.log('[Physics Sync] Using authoritative result over local:', {
      local: localResult,
      authoritative: authResult.result,
      localPts,
      authPts: authResult.result === 'hole' ? authResult.pts : 0
    });
    
    // Sync game state from authoritative result
    const prevPlayer = this.currentPlayer; // Store before sync
    const prevBallsLeft = this.ballsLeft;
    
    if (authResult.gameState) {
      this.scores = [authResult.gameState.scores[0], authResult.gameState.scores[1]];
      this.ballsLeft = authResult.gameState.ballsLeft;
      this.currentPlayer = authResult.gameState.currentPlayer;
      this.round = authResult.gameState.round;
      this.turnHits = [...authResult.gameState.turnHits];
      this.renderer.round = this.round;
      
      // Update turn flags based on new currentPlayer
      // If I'm host (player 1) and currentPlayer is 1, it's my turn
      // If I'm guest (player 0) and currentPlayer is 0, it's my turn  
      this.isMyTurn = (this.isHost && this.currentPlayer === 1) || (!this.isHost && this.currentPlayer === 0);
      
      // Check if a turn ended (ballsLeft reset to full and player switched)
      const turnEnded = prevBallsLeft === 0 && this.ballsLeft === this.ballsPerTurn && prevPlayer !== this.currentPlayer;
      
      if (turnEnded) {
        console.log('[Turn End] Passive player detected turn end, showing turn modal');
        // State is already synced from authoritative result, just need UI setup
        this.renderer.ballsLeft = this.ballsLeft; // Update renderer
        this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName);
        this.resetBall(); // Reset ball for new turn
        
        const playerName = this.isMyTurn ? this.currentUser.userName : this.opponent?.userName;
        this.renderer.showModal({
          title: `Round ${this.round}`,
          body: this.isMyTurn 
            ? `<strong>${playerName}</strong>, it's your turn! Roll 4 balls.`
            : `<strong>${playerName}</strong>'s turn. Wait your turn.`,
          button: "Got it",
          onClose: () => {
            if (this.isMyTurn) {
              this.setRollDeadline(); // Start countdown for new turn
            }
          }
        });
      }
    }
    
    // Update status with authoritative result and show point floaters
    if (authResult.result === "hole" && authResult.pts && authResult.cx && authResult.cy) {
      // Convert world coordinates to screen coordinates for floater
      const { play: playPx } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
      const { play: playW } = this.world.worldRects();
      const screenPos = this.world.worldToScreen({ x: authResult.cx, y: authResult.cy }, playPx, playW);
      this.renderer.notifyScored(screenPos.x, screenPos.y, authResult.pts);
    } else if (authResult.result === "ditch") {
      
    } else if (authResult.result === "stop") {
      
    } else if (authResult.result === "timeout") {
      
    }
    
    this.renderer.ballsLeft = this.ballsLeft; // Update renderer's ball count
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName);    
    // Send ready signal but DON'T call nextBall() - state already synced    
    this.matchControls.sendReadyForNext({
      kind: 'ready_for_next',
      round: this.round,
      ballIndex: 4 - this.ballsLeft,
      userId: this.currentUser.id
    });
    
    // Only reset ball if no turn switch occurred (turn switch handles it in modal setup)
    const turnEnded = prevBallsLeft === 0 && this.ballsLeft === this.ballsPerTurn && prevPlayer !== this.currentPlayer;
    if (!turnEnded) {
      this.resetBall();
      console.log('[Ball Reset] After auth sync (same turn) - ballsLeft:', this.ballsLeft, 'ballPos:', this.ball.pos, 'ballR:', this.ball.r);    
    }
    
    // Clear the opponent result for next ball
    this.opponentRollResult = null as any;
  }

  // Save game & update user stats (solo only for now)
  async finishGameSave() {
    console.log('[Game] save start');
    const isSoloGame = true; // current build is solo; multiplayer later
    const game: IGame = {
      id: uuid(), isSoloGame,
      p1UserId: this.currentUser.id,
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

  // Pointer input
  onDownFromRenderer(p:{x:number;y:number}, t:number) {
    if (this.ball.rolling || this.phase === 'over' || this.physics.sink.active) return;
    
    // In multiplayer, only allow input when it's your turn
    if (this.isMultiplayer && !this.isMyTurn) {
      const otherPlayerName = this.opponent?.userName;
      this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName);
      return;
    }
    
    // Convert screen touch to world coordinates
    const { play:playPx } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
    const { play:playW } = this.world.worldRects();
    const startW = this.world.screenToWorld(p, playPx, playW);
    
    this.ball.pos = startW;    
    this.isAiming = true;
    this.gesture = { points: [p], start: p, tStart: t };
    if (ROLL_TIMER_ENABLED) {
      this.rollDeadline = 0; // pause timer while aiming
    }
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName);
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
    if (vy >= -20 || this.ball.rolling) { this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName); return; }

    const spin = estimateSpin(pts);
    

    const vScaled = { x: vx * this.physics.speedScale, y: vy * this.physics.speedScale };

    // Normalize to play rect units
    
    const startW = { x: this.ball.pos.x, y: this.ball.pos.y };
    const { play:playPx } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
    const { play:playW  } = this.world.worldRects();

    const velW = {
      x: (vx * this.physics.speedScale) * (playW.w / playPx.w),
      y: (vy * this.physics.speedScale) * (playW.w / playPx.w), // use width scale consistently
    };
    this.ball.pos = startW;
    this.ball.vel = velW;
    this.ball.spin = spin;
    this.ball.rolling = true;
    this.rollDeadline = 0;

    // Send WORLD coordinates for deterministic physics
    const rollInput: RollInput = {
      kind: 'roll_input',      
      round: this.round,
      ballIndex: (this.ballsPerTurn - this.ballsLeft), // 0..3 this turn
      start: { x: this.ball.pos.x, y: this.ball.pos.y }, // World coordinates
      velFracPerSec: { x: velW.x, y: velW.y }, // World velocity (already converted above)
      spin,
      tiltX: this.physics.tiltX,
      t0: performance.now(),
    };    
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.player1?.userName, this.player2?.userName);
      
    this.matchControls.sendRollInput(rollInput);
  }

  resetGame() {   

    this.scores = [0, 0]; this.round = 1; this.currentPlayer = 0;
    this.ballsLeft = this.ballsPerTurn;
    this.turnHits = [];
    this.phase = 'normal';
    this.rollsThisGame = 0;
    this.skeechOccurredThisGame = false;    
    this.resetBall();
    this.physics.resetTilt();
    this.physics.jitterTilt();
    this.setRollDeadline();
    this.renderer.round = 1;
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.currentUser.userName);
    this.renderer.resize();
  }

  resetBall() {
    // RESTORE LOGICAL WORLD for multiplayer determinism
    const { play:WP } = this.world.worldRects();
    
    // Ball size as fraction of world play width for consistency
    this.ball.r = this.board.ballRadiusFrac * WP.w;
    
    // Position in world coordinates
    const launchMarginW = Math.max(this.ball.r * 1.25, 0.03 * WP.h);
    this.ball.pos = { x: WP.x + WP.w/2, y: WP.y + WP.h - launchMarginW };
    this.ball.vel = { x: 0, y: 0 };
    this.ball.spin = 0;
    this.ball.rolling = false;

    console.log('[resetBall] Restored logical world coordinates:', {
      worldPlay: WP,
      ballR: this.ball.r,
      ballPos: this.ball.pos
    });
  }


  setRollDeadline() { 
    if (!ROLL_TIMER_ENABLED) return;
    this.lastRemainSec = -1; 
    this.rollDeadline = performance.now() + this.rollTimeoutMs; 
  }

  prefix() { return `${this.currentUser ? this.currentUser.userName + ': ' : ''}`; }
  
}

const sk = new Skeech();
sk.init();