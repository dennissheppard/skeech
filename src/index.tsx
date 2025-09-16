import { v4 } from 'uuid';
import { createRepo, type RepoAsync, rememberUserLocal, forgetUserLocal, getRememberedName } from "./repoToggle";
import { IUser, IGame, uuid } from "./IUser";
import { LocalRepo } from "./LocalRepo";         
import { isSkeechTurn, getSkeechWildcard } from "./rulesManager";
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

  // Per-turn bookkeeping
  turnHits: number[] = [];
  turnHasFailed = false; // If true, a skeech is impossible this turn
  isSkeechPossible = false; // True if skeech is possible this turn
  skeechSuccess = false; // True if a skeech was just achieved
  wildcardHit: number | null = null;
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
      requestRematch: () => this.requestRematch(),
      returnToLobby: () => this.returnToLobby(),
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
        
      },
      onOpponentRollResult: (rollResult: RollResult) => {
        // Store the opponent's result for comparison, but let local physics complete

        // Always check for game end in multiplayer regardless of whose turn it is
        const gameEnded = rollResult.gameState.skeechSuccess ||
                         rollResult.gameState.scores[0] >= this.target ||
                         rollResult.gameState.scores[1] >= this.target;

        if (gameEnded || !this.isMyTurn) {
          this.opponentRollResult = rollResult;          
          // Don't interrupt local physics - let it complete naturally
          // The local physics callbacks will check and sync with this result
          
          // Always sync state from authoritative result after each opponent roll
          this.scores = [rollResult.gameState.scores[0], rollResult.gameState.scores[1]];
          this.ballsLeft = rollResult.gameState.ballsLeft;
          this.currentPlayer = rollResult.gameState.currentPlayer;
          this.round = rollResult.gameState.round;
          this.turnHits = [...rollResult.gameState.turnHits];
          this.renderer.round = this.round;

          // Sync skeech-related state
          if (rollResult.gameState.isSkeechPossible !== undefined) {
            this.isSkeechPossible = rollResult.gameState.isSkeechPossible;
          }
          if (rollResult.gameState.skeechSuccess !== undefined) {
            this.skeechSuccess = rollResult.gameState.skeechSuccess;
          }
          if (rollResult.gameState.wildcardHit !== undefined) {
            this.wildcardHit = rollResult.gameState.wildcardHit;
          }
          
          // Update turn flags
          this.isMyTurn = (this.isHost && this.currentPlayer === 1) || (!this.isHost && this.currentPlayer === 0);
          
          // Check for game end conditions after state sync
          if (this.skeechSuccess || this.scores[0] >= this.target || this.scores[1] >= this.target) {
            this.phase = 'over';
            // Determine winner and loser
            const winner = this.skeechSuccess
              ? (this.currentPlayer === 0 ? this.player1 : this.player2)
              : (this.scores[0] >= this.target ? this.player1 : this.player2);
            const loser = winner === this.player1 ? this.player2 : this.player1;

            // Show end game dialog for both players
            setTimeout(() => {
              this.renderer.endGame(winner!, loser!, [this.scores[0], this.scores[1]], this.currentUser);
            }, this.skeechSuccess ? 1000 : 0);
            return;
          }

          // Update UI with current state
          this.renderer.ballsLeft = this.ballsLeft;
          this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1?.userName, this.player2?.userName, this.players);

          // Reset ball after every opponent roll (not just turn ends)
          this.resetBall();
          
          // If this is the end of the opponent's turn and it's now my turn, show notification and set up
          const isTurnEnd = this.opponentRollResult.gameState.ballsLeft === this.ballsPerTurn && this.isMyTurn;
          const shouldNotify = isTurnEnd;
          
          if (shouldNotify) {
            this.ballsLeft = this.ballsPerTurn; // Reset for new turn
            this.renderer.ballsLeft = this.ballsLeft;
            this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1?.userName, this.player2?.userName, this.players);
            this.resetBall(); // CRITICAL: Reset ball for new turn (size, position, etc.)
            
            const playerName = this.currentUser.userName;
            this.renderer.showModal({
              title: `Round ${this.round}`,
              body: `<strong>${playerName}</strong>, it's your turn! Roll 4 balls.`,
              button: "Got it",
              onClose: () => {
                this.setRollDeadline();
              }
            });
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
          const correctionThreshold = this.ball.r * 2.1; 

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

    this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.currentUser.userName, undefined, this.players);
  }
  
  matchControls: any = null;

  async matchStart(matchId: string, player1: { userId: string, userName: string }, player2: { userId: string, userName: string }) {
    this.renderer.hideLobby();

    // Reset game state for fresh start (important for rematches)
    this.resetGame();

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
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1.userName, this.player2.userName, this.players);
    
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
      onDitch: () => {
        this.turnHasFailed = true;
        this.isSkeechPossible = false;
        this.myRollResult.result = 'ditch';
        this.nextBall();
      },
      onStopped: () => {
        this.turnHasFailed = true;
        this.isSkeechPossible = false;
        this.myRollResult.result = 'stop';
        this.nextBall();
      },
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

    // Idle timer for starting a roll - ONLY for active player
    if (ROLL_TIMER_ENABLED && !b.rolling && this.phase === 'normal' && !this.isAiming && (!this.isMultiplayer || this.isMyTurn)) {
      if (this.rollDeadline > 0) {
        const now = performance.now();
        const remain = Math.max(0, this.rollDeadline - now);
        const sec = Math.ceil(remain / 1000);
        if (sec !== this.lastRemainSec) {
          this.lastRemainSec = sec;
          if (sec > 0) { 
            this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1?.userName, this.player2?.userName, this.players);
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
    if(pts > 0) { this.onScore(pts); } else { this.turnHasFailed = true; }
    this.ball.rolling = false;
    this.nextBall();
  }

  onScore(pts: number) {
    this.scores[this.currentPlayer] += pts;
    this.turnHits.push(pts);

    // Set skeech possible if this is the first ball and it scored and no balls have failed
    if (this.turnHits.length === 1 && pts > 0 && !this.turnHasFailed) {
      this.isSkeechPossible = true;
    }

    // Check for duplicate hits to light up wildcard during the turn
    this.updateWildcardDuringTurn();

    // Check for triple duplicate failure (e.g., 1,1,1)
    const counts = new Map<number, number>();
    for (const hit of this.turnHits) {
      counts.set(hit, (counts.get(hit) || 0) + 1);
    }
    const hasTripleDuplicate = Array.from(counts.values()).some(count => count >= 3);
    if (hasTripleDuplicate) {
      this.isSkeechPossible = false;
      this.wildcardHit = null;
    }

    if (isSkeechTurn(this.turnHits)) {
      if (!this.skeechOccurredThisGame) {
        this.skeechSuccess = true;
        this.wildcardHit = getSkeechWildcard(this.turnHits);
        this.skeechOccurredThisGame = true;            // only once per game
        this.scores[this.currentPlayer] = this.target; // auto-set to 21
        this.phase = 'over';

        // Send final roll result to notify passive player of game end
        if (this.isMultiplayer) {
          this.myRollResult.gameState = {
            scores: [this.scores[0], this.scores[1]],
            ballsLeft: this.ballsLeft,
            currentPlayer: this.currentPlayer,
            round: this.round,
            turnHits: [...this.turnHits],
            isSkeechPossible: this.isSkeechPossible,
            skeechSuccess: this.skeechSuccess,
            wildcardHit: this.wildcardHit
          };
          this.matchControls.sendRollResult(this.myRollResult);
        }

        this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1?.userName, this.player2?.userName, this.players);

        // Delay for skeech wins to let the animation play
        setTimeout(() => {
            this.finishGameSave();
            const winner = this.currentUser;
            const loser = this.players === 2 ? (this.currentUser.id === this.player1?.userId ? this.player2 : this.player1) : undefined;
            this.renderer.endGame(winner, loser, [this.scores[0], this.scores[1]], this.currentUser);
        }, 2000);
        return;
      }
    }

    if (this.scores[this.currentPlayer] > this.target) { 
      this.scores[this.currentPlayer] = this.bustTo;      
    }

    if (this.scores[this.currentPlayer] === this.target) {
      this.phase = 'over';

      // Send final roll result to notify passive player of game end
      if (this.isMultiplayer) {
        this.myRollResult.gameState = {
          scores: [this.scores[0], this.scores[1]],
          ballsLeft: this.ballsLeft,
          currentPlayer: this.currentPlayer,
          round: this.round,
          turnHits: [...this.turnHits],
          isSkeechPossible: this.isSkeechPossible,
          skeechSuccess: this.skeechSuccess,
          wildcardHit: this.wildcardHit
        };
        this.matchControls.sendRollResult(this.myRollResult);
      }

      this.finishGameSave();
      const winner = this.currentUser;
      const loser = this.players === 2 ? (this.currentUser.id === this.player1?.userId ? this.player2 : this.player1) : undefined;
      // No delay for regular wins - show dialog immediately
      this.renderer.endGame(winner, loser, [this.scores[0], this.scores[1]], this.currentUser);
    }

    this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1?.userName, this.player2?.userName, this.players);
  }

  private updateWildcardDuringTurn() {
    if (this.turnHits.length < 2) {
      this.wildcardHit = null;
      return;
    }

    const counts = new Map<number, number>();
    for (const hit of this.turnHits) {
      counts.set(hit, (counts.get(hit) || 0) + 1);
    }

    // Find the first duplicate
    for (const [value, count] of Array.from(counts.entries())) {
      if (count >= 2) {
        this.wildcardHit = value;
        return;
      }
    }

    // If no duplicates but we have a non-skeech hole (not 1, 3, or 5), that becomes the wildcard
    const required = new Set([1, 3, 5]);
    for (const hit of this.turnHits) {
      if (!required.has(hit)) {
        this.wildcardHit = hit;
        return;
      }
    }

    this.wildcardHit = null;
  }

  // End of ball / turn handling
  nextBall() {
    this.ballsLeft--;
    const left = this.ballsLeft;
    this.myRollResult.ballIndex = 4 - this.ballsLeft;
    this.myRollResult.kind = "roll_result";
    this.myRollResult.round = this.round;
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
      
      // Handle turn transition BEFORE sending roll result so state is correct
      this.handleTurnTransition();
      
      // Now create and send game state with updated turn info
      this.myRollResult.gameState = {
        scores: [this.scores[0], this.scores[1]],
        ballsLeft: this.ballsLeft,
        currentPlayer: this.currentPlayer,
        round: this.round,
        turnHits: [...this.turnHits],
        isSkeechPossible: this.isSkeechPossible,
        skeechSuccess: this.skeechSuccess,
        wildcardHit: this.wildcardHit
      };
      
      this.matchControls.sendRollResult(this.myRollResult);
      
      // Only show round summary in solo mode or when both players have completed the round
      if (!this.isMultiplayer) {
        this.renderer.showRoundSummary(ptsThisRound, this.round, remaining);
      } else {
        // In multiplayer, just show points scored this turn
        // TODO: Show round summary for multiplayer, too!!
        // *********************************************************
      }
    } else { 
      // Mid-turn: create and send game state as-is
      this.myRollResult.gameState = {
        scores: [this.scores[0], this.scores[1]],
        ballsLeft: this.ballsLeft,
        currentPlayer: this.currentPlayer,
        round: this.round,
        turnHits: [...this.turnHits],
        isSkeechPossible: this.isSkeechPossible,
        skeechSuccess: this.skeechSuccess,
        wildcardHit: this.wildcardHit
      };
      
      this.matchControls.sendRollResult(this.myRollResult);
      
      this.renderer.ballsLeft = this.ballsLeft;
      // Reset ball for next throw - both players need this
      this.resetBall();
      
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
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1?.userName, this.player2?.userName, this.players);
  }

  private handleTurnTransition() {
    this.turnHasFailed = false;
    this.isSkeechPossible = false;
    this.skeechSuccess = false;
    this.wildcardHit = null;
    this.turnHits = [];

    this.renderer.resetTrackers();
    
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
    
    
    // Update renderer's ball count before updating HUD
    this.renderer.ballsLeft = this.ballsLeft;
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1?.userName, this.player2?.userName, this.players);
    
    // Reset ball for new turn/round
    this.resetBall();
    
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
    
    // Use authoritative opponent result for game state
    const authResult = this.opponentRollResult;
    
    // NOTE: State synchronization is now handled entirely in onOpponentRollResult
    // This method only handles visual effects and ready signals
    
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
    
    // Send ready signal to let opponent know we're ready for next ball
    this.matchControls.sendReadyForNext({
      kind: 'ready_for_next',
      round: this.round,
      ballIndex: 4 - this.ballsLeft,
      userId: this.currentUser.id
    });
    
    // Ball reset is now handled by onOpponentRollResult state sync
    // Clear the opponent result for next ball
    this.opponentRollResult = null as any;
  }

  // Save game & update user stats (solo only for now)
  async finishGameSave() {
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
    if (vy >= -20 || this.ball.rolling) { return; }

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
      
    this.matchControls.sendRollInput(rollInput);
  }

  resetGame() {   

    this.scores = [0, 0]; this.round = 1; this.currentPlayer = 0;
    this.ballsLeft = this.ballsPerTurn;
    this.turnHits = [];
    this.turnHasFailed = false;
    this.isSkeechPossible = false;
    this.skeechSuccess = false;
    this.wildcardHit = null;
    this.phase = 'normal';
    this.rollsThisGame = 0;
    this.skeechOccurredThisGame = false;

    // Reset multiplayer state that might interfere with ball physics
    this.opponentRollResult = null as any;
    this.opponentReady = false;

    this.resetBall();
    this.physics.resetTilt();
    this.physics.jitterTilt();
    this.setRollDeadline();
    this.renderer.round = 1;
    this.renderer.ballsLeft = this.ballsLeft; // Ensure renderer shows correct balls left
    this.renderer.updateHUD(this.currentPlayer, this.scores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1?.userName, this.player2?.userName, this.players);
    this.renderer.resize();
  }

  requestRematch() {
    if (this.players === 1) {
      // For solo games, just reset the game
      this.resetGame();
    } else {
      // For multiplayer, reuse the invite logic to send a rematch request
      const opponent = this.currentUser.id === this.player1?.userId ? this.player2 : this.player1;
      if (!opponent) {
        console.error("Cannot request rematch, opponent not found.");
        return;
      }

      const from = { userId: this.currentUser?.id, userName: this.currentUser?.userName };
      const to = { userId: opponent.userId, userName: opponent.userName };

      if (!from.userId || !from.userName) {
        console.error("Cannot send rematch request, current user is not defined.");
        return;
      }

      // Send rematch invitation (reusing the invite system)
      this.lobbyManager.sendInvite({
        kind: 'invite',
        matchId: v4(),
        from: from,
        to: to
      });

      // Show waiting overlay with rematch-specific messaging
      this.renderer.showOverlay(`Requesting rematch with ${opponent.userName}...`, "Cancel", () => {
        // Send cancellation message
        this.lobbyManager.sendInvite({
          kind: 'invite_cancel',
          from: from,
          to: to
        });
        // Cancel and return to lobby
        this.renderer.hideOverlay();
        this.returnToLobby();
      });
    }
  }

  returnToLobby() {
    if (this.isMultiplayer) {
      this.lobbyManager.leaveLobby();      
    } 
    this.renderer.hideLobby();
    this.renderer.showLobby(this.lobbyManager.getList());
  }

  resetBall() {    
    // CRITICAL: Stop any active sink animation that would override ball size/position
    if (this.physics.sink.active) {
      this.physics.sink.active = false;
    }
    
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