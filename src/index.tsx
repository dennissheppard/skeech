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
import { ReadyForNext, RollInput, RollResult, StateSync, GameStateSync } from './MultiPlayerModel';
import { WorldSpace } from './WorldSpace';
import { GameStateManager } from './GameStateManager';
import { sb, SupabaseRepo } from './data';
import { SupabaseRepoAdapter } from './repoToggle';
import { LobbyController } from './LobbyController';
import { messageManager, GameState } from './messageManager';
import { AIPlayer } from './AIPlayer';
sw.register();

export {};

// Config toggles
const ROLL_TIMER_ENABLED = false; // Set to true to enable 10s roll timer, false to disable for testing

type Phase = 'normal' | 'over' | 'retribution' | 'sudden_death';

class Skeech {  
  // Repo & user
  repo: RepoAsync = createRepo();
  currentUser!: IUser;
  lastSeenTime: number = 0;
 
  // ---------------------------
  // Game state
  // ---------------------------
  players = 1;                 // 1 or 2 (future)
  currentPlayer = 0;           // 0 or 1
  scores: [number, number] = [0, 0];   // main scores
  target = 21;                 // win target
  bustTo = 15;                 // overshoot penalty
  ballsPerTurn = 4;            // balls per player's turn
  ballsLeft = this.ballsPerTurn;
  round = 1;                   // UI only
  phase: Phase = 'normal';

  // Sudden death state
  suddenDeathScores: [number, number] = [0, 0];  // sudden death round scores
  suddenDeathRound = 1;                  // sudden death round counter

  // Multiplayer turn management
  isMultiplayer = false;       // true when in a match
  isMyTurn = true;             // am I the active player?
  isHost = false;              // did I send the invite? (host = player 0, guest = player 1)
  lastForfeitTime: number = 0; // Timestamp of last forfeit event received
  private finishGamePromise: Promise<any> = Promise.resolve();
  player1: IUser | null = null;
  player2: IUser | null = null;
  opponent: IUser | null = null;
  aiPlayer: AIPlayer | null = null;  // AI opponent for solo games
  
  // State sync
  lastSyncTime = 0;
  syncInterval = 200; // ms

  // Ready synchronization
  private opponentReady = false;
  private waitingForOpponentReady = false;

  // Per-turn bookkeeping
  turnHits: number[] = [];
  turnHasFailed = false; // If true, a skroll is impossible this turn
  isSkeechPossible = false; // True if skroll is possible this turn
  skeechSuccess = false; // True if a skrol was just achieved
  wildcardHit: number | null = null;
  rollsThisGame = 0;
  skeechesThisGame = 0;
  consecutiveDitches = 0;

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
  lobbyController!: LobbyController;
  gameStateManager = new GameStateManager(sb);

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
  pendingBallReset = false;

  async init() {
    this.renderer.setHandlers({
      showUserProfile: async (userId: string, userName: string) => {
        // Show profile for any user (including current user or opponents)
        this.renderer.profileManager.showUserProfile(userId, userName);
      },
      resetGame: async () => await this.resetGame(),
      nextBall: () => this.nextBall('ditch'),
      forgetUserLocal: () => {
        forgetUserLocal();
        this.lobbyManager.leaveLobby();
      },
        lobbySolo: async () => {
        this.renderer.isAIGame = true;
        this.renderer.hideLobby();
        await this.startAIChallenge(); // Start an AI challenge game
      },
      lobbyFindMatch: async () => {
        await this.lobbyManager.startMatchSearch();
      },
      getUserPreferences: async (userId: string) => {
        return await this.repo.getUserPreferences(userId);
      },
      updateUserPreferences: async (userId: string, prefs: any) => {
        return await this.repo.upsertUserPreferences(userId, prefs);
      },
      getUserData: async (userId: string) => {
        return await this.repo.getUserById(userId);
      },
      updateUserData: async (userId: string, userData: Partial<IUser>) => {
        return await this.repo.updateUser(userId, userData);
      },
      uploadProfileImage: async (userId: string, file: File) => {
        const filePath = `public/avatars/${userId}/${file.name}`;
        const { data, error } = await sb.storage
          .from('skrollrollr_profiles')
          .upload(filePath, file, { 
            cacheControl: '3600',
            upsert: true
           });

        if (error) {
          console.error('Error uploading file:', error);
          return null;
        }

        const { data: signedUrlData, error: signedUrlError } = await sb.storage
          .from('skrollrollr_profiles')
          .createSignedUrl(filePath, 60 * 60 * 24 * 365 * 10); // 10 year expiry

        if (signedUrlError) {
          console.error('Error creating signed URL:', signedUrlError);
          return null;
        }

        return signedUrlData.signedUrl;
      },
      onUsernameChanged: (newUsername: string) => {
        // Update localStorage so the user stays logged in with the new name
        if (this.currentUser) {
          rememberUserLocal(this.currentUser.id, newUsername);
        }

        // Update lobby presence with new username
        if (this.lobbyManager) {
          this.lobbyManager.refreshPresence(); // This will refresh presence with current user data
        }

        // Update any player HUD elements if in a game
        if (this.isMultiplayer) {
          this.renderer.updatePlayerCards(this.player1, this.player2);
        } else {
          // Solo game - update player 1 card
          this.renderer.updatePlayerCards(this.currentUser);
        }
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
        
        this.renderer.showOverlay(`Waiting for ${target.userName}...`, "❌", () => {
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
      requestRematch: async () => await this.requestRematch(),
      requestRestart: async () => await this.requestRestart(),
      requestQuit: () => this.requestQuit(),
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
      showRestartRequest: (fromName: string, accept: () => void, decline: () => void) => {
        this.renderer.showRestartRequest(fromName, accept, decline);
      },
      onRestartAccepted: async () => {
        // This is called on the client that ACCEPTS the restart.
        await this.resetGame();
      },
      showRestartAccepted: async (fromName: string) => {
        // This is called on the client that SENT the restart request.
        this.renderer.hideOverlay();
        this.renderer.showRestartAccepted(fromName);
        await this.resetGame();
      },
      showRestartDeclined: (fromName: string) => {
        this.renderer.hideOverlay();
        this.renderer.showRestartDeclined(fromName);
      },
      showRestartCancelled: () => {
        this.renderer.hideOverlay();
      },
      showOpponentQuit: (opponentName: string) => {
        this.lastForfeitTime = performance.now();
        console.log('Forfeit received at time:', this.lastForfeitTime, 'from:', opponentName);
        this.renderer.showOpponentQuit(opponentName);
      },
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

        // Stop perimeter light chaser when opponent starts rolling
        if (this.renderer.isPinballShowActive()) {
          this.renderer.stopPinballLightShow();
        }

      },
      onOpponentRollResult: (rollResult: RollResult) => {
        
        // Always check for game end in multiplayer regardless of whose turn it is
        const gameEnded = rollResult.gameState.skeechSuccess ||
                         rollResult.gameState.scores[0] >= this.target ||
                         rollResult.gameState.scores[1] >= this.target;

        if (gameEnded || !this.isMyTurn) {
          console.log("received a roll result from passive player");
          this.opponentRollResult = rollResult;
          if (rollResult.rollerStats && this.opponent) {
            this.opponent.wins = rollResult.rollerStats.wins;
            this.opponent.losses = rollResult.rollerStats.losses;
            this.opponent.avgPPR = rollResult.rollerStats.avgPPR;
          }          
          // Don't interrupt local physics - let it complete naturally
          // The local physics callbacks will check and sync with this result
          
          // Always sync state from authoritative result after each opponent roll
          // But only if the scores are valid (not undefined/null)
          if (rollResult.gameState.scores && Array.isArray(rollResult.gameState.scores) && rollResult.gameState.scores.length >= 2) {
            this.scores = [rollResult.gameState.scores[0], rollResult.gameState.scores[1]];
          } else {
            console.warn('Received invalid scores from opponent:', rollResult.gameState.scores);
          }

          // Don't sync ballsLeft when entering retribution/sudden death or when it becomes my turn
          // as those phases reset ballsLeft to full turn count
          const willBeMyTurn = (this.isHost && rollResult.gameState.currentPlayer === 1) ||
                              (!this.isHost && rollResult.gameState.currentPlayer === 0);
          
          const previousPhase = this.phase;
          if (rollResult.gameState.phase) {
            this.phase = rollResult.gameState.phase;
          }
          const isEnteringSpecialPhase = previousPhase !== this.phase && (this.phase === 'retribution' || this.phase === 'sudden_death');

          // Show overlay for passive player when entering special phases
          if (previousPhase !== 'retribution' && this.phase === 'retribution') {
            this.renderer.showRetributionOverlay();
          } else if (previousPhase !== 'sudden_death' && this.phase === 'sudden_death') {
            this.renderer.hideRetributionOverlay();
            this.renderer.showSuddenDeathOverlay();
          }

          if (!willBeMyTurn && !isEnteringSpecialPhase && this.phase !== 'sudden_death') {
            this.ballsLeft = rollResult.gameState.ballsLeft;
          }

          this.currentPlayer = rollResult.gameState.currentPlayer;
          this.round = rollResult.gameState.round;
          this.turnHits = [...rollResult.gameState.turnHits];
          this.renderer.round = this.round;


          // Update turn flags
          // Calculate isMyTurn based on host status and current player
          this.isMyTurn = this.isHost ? (this.currentPlayer === 1) : (this.currentPlayer === 0);
          this.renderer.setIsMyTurn(this.isMyTurn);

          // Update turn indicators based on whose turn it is - always show with appropriate player name
          const passivePlayerName = this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
          const isPassivePlayerCurrentUser = this.isMyTurn;
          this.renderer.setTurnIndicator(true, passivePlayerName, isPassivePlayerCurrentUser);

          // Handle phase transitions for passive player
          if (previousPhase !== this.phase) {
            if (this.phase === 'retribution') {
              // Passive player entering retribution - set up UI and show modal if they're now active
              this.ballsLeft = this.ballsPerTurn; // Reset ball count for display
              this.renderer.ballsLeft = this.ballsLeft;
              this.resetBall();

              if (this.isMyTurn) {
                // Show retribution modal to the retribution player
                const retributionPlayerName = this.currentUser.userName;
                // Show retribution message on board instead of modal
                this.renderer.showRetributionOnBoard(retributionPlayerName, 4000);
                this.renderer.setTurnIndicator(true, this.currentUser.userName, true);

                // Set roll deadline after delay to allow retribution message to show
                setTimeout(() => {
                  this.setRollDeadline();
                }, 2000);
              }

              // Update UI for all players in retribution
              this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);
            }
          }
          if (rollResult.gameState.suddenDeathScores) {
            this.suddenDeathScores = [rollResult.gameState.suddenDeathScores[0], rollResult.gameState.suddenDeathScores[1]];
          }
          if (rollResult.gameState.suddenDeathRound) {
            const wasNewSuddenDeathRound = rollResult.gameState.suddenDeathRound > this.suddenDeathRound;
            this.suddenDeathRound = rollResult.gameState.suddenDeathRound;

            // Show sudden death continuation message if this is a new round
            if (wasNewSuddenDeathRound && this.phase === 'sudden_death') {
              const activePlayerName = this.isMyTurn ? this.currentUser.userName : this.opponent?.userName;
              this.renderer.showSuddenDeathOnBoard(this.suddenDeathRound, activePlayerName ?? '', 4000);
            }
          }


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
          
          // Check for game end conditions after state sync - determine phase transitions
          const hasWinCondition = this.skeechSuccess || this.scores[0] >= this.target || this.scores[1] >= this.target;

          if (hasWinCondition) {
            // Determine phase transition based on current phase and multiplayer status
            if (this.phase === 'normal') {
              // Normal game, someone just won -> enter retribution
              this.phase = 'retribution';
              this.ballsLeft = this.ballsPerTurn;
              // Don't call startRetributionPhase() here - let the active player handle the transition
              // The passive player will get the updated state via the active player's sendRollResult
            } else if (this.phase === 'retribution') {
              // Don't show retribution notification repeatedly - it should only show once
              // This is handled by the active player when retribution starts
              //console.log('Passive player: In retribution phase, but notification already handled');
            } else if (this.phase === 'sudden_death') {
              // Don't show sudden death notification repeatedly - it should only show once
              // This is handled by the active player when sudden death starts
              //console.log('Passive player: In sudden death phase, but notification already handled');
            }
            // Note: For retribution and sudden_death phases, the active player determines
            // the outcome and sends the final phase to passive player
          }

          // Only end the game immediately if phase is actually 'over'
          if (this.phase === 'over') {
            // Determine winner and loser based on game context
            let winner: IUser | null, loser: IUser | null;

            if (this.skeechSuccess) {
              // Skeech win
              winner = this.currentPlayer === 0 ? this.player1 : this.player2;
              loser = winner === this.player1 ? this.player2 : this.player1;
            } else if (previousPhase === 'sudden_death') {
              // Sudden death win - use sudden death scores
              winner = this.suddenDeathScores[0] > this.suddenDeathScores[1] ? this.player1 : this.player2;
              loser = winner === this.player1 ? this.player2 : this.player1;
            } else {
              // Normal game win - use regular scores
              winner = this.scores[0] >= this.target ? this.player1 : this.player2;
              loser = winner === this.player1 ? this.player2 : this.player1;
            }

            // Show end game dialog for both players
            setTimeout(() => {
              // Use sudden death scores if game ended from sudden death
              const finalScores = previousPhase === 'sudden_death'
                ? [this.suddenDeathScores[0], this.suddenDeathScores[1]]
                : [this.scores[0], this.scores[1]];
              let winnerScore, loserScore;
              if (winner === this.player1) {
                  winnerScore = finalScores[0];
                  loserScore = finalScores[1];
              } else {
                  winnerScore = finalScores[1];
                  loserScore = finalScores[0];
              }
              this.renderer.endGame(winner!, loser || null, winnerScore, loserScore, this.currentUser);
            }, this.skeechSuccess ? 1000 : 0);
            return;
          }

          // Handle phase transitions when receiving updated state from active player
          const receivedPhase = rollResult.gameState.phase;
          if (receivedPhase === 'sudden_death' && previousPhase !== 'sudden_death') {
            // Active player determined retribution was a tie -> enter sudden death
            console.log('Passive player: Received sudden death phase, starting sudden death');
            this.startSuddenDeath();
          } else if (receivedPhase === 'over' && this.phase === 'retribution') {
            // Active player determined retribution failed -> passive player wins
            console.log('Passive player: Received game over from retribution failure');

            const originalWinner = this.scores[0] === 21 ? 0 : 1;
            const winner = originalWinner === 0 ? this.player1 : this.player2;
            const loser = originalWinner === 0 ? this.player2 : this.player1;

            // Show retribution failed message on board
            this.triggerRetributionFailedMessage();

            // Show game over after short delay
            setTimeout(() => {
              const winnerScore = winner === this.player1 ? this.scores[0] : this.scores[1];
              const loserScore = loser === this.player1 ? this.scores[0] : this.scores[1];
              this.renderer.endGame(winner!, loser || null, winnerScore, loserScore, this.currentUser);
            }, 2000);
          } else if (receivedPhase === 'over' && this.phase === 'sudden_death') {
            // Active player determined sudden death winner
            console.log('Passive player: Received game over from sudden death');

            const winnerPlayer = this.suddenDeathScores[0] > this.suddenDeathScores[1] ? 0 : 1;
            const loserPlayer = this.suddenDeathScores[0] < this.suddenDeathScores[1] ? 0 : 1;
            const winner = winnerPlayer === 0 ? this.player1 : this.player2;
            const loser = winnerPlayer === 0 ? this.player2 : this.player1;

            // Show game over directly on board instead of modal using sudden death scores
            this.renderer.endGame(winner!, loser || null, this.suddenDeathScores[winnerPlayer], this.suddenDeathScores[loserPlayer], this.currentUser);
          }

          // Update UI with current state
          this.renderer.ballsLeft = this.ballsLeft;
          // Use appropriate scores based on game phase
          const displayScores = this.phase === 'sudden_death' ? this.suddenDeathScores : this.scores;
          this.renderer.updateHUD(this.currentPlayer, displayScores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

          // Update turn indicators based on whose turn it is - always show with appropriate player name
          const hostPlayerName = this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
          const isHostPlayerCurrentUser = this.isMyTurn;
          this.renderer.setTurnIndicator(true, hostPlayerName, isHostPlayerCurrentUser);

          // As the host, save the updated state received from the opponent
          this.saveGameStateToDb();

          // Reset ball after every opponent roll (not just turn ends)
          // BUT: If passive player's ball is still rolling, queue the reset until physics completes
          if (!this.isMyTurn && this.ball.rolling) {            
            this.pendingBallReset = true;
          } else {
            this.resetBall();
          }
          
          // If this is the end of the opponent's turn and it's now my turn, show notification and set up
          const isTurnEnd = this.opponentRollResult.gameState.ballsLeft === this.ballsPerTurn && this.isMyTurn;
          const shouldNotify = isTurnEnd && this.phase !== 'retribution' && this.phase !== 'sudden_death';
          
          if (shouldNotify) {
            this.ballsLeft = this.ballsPerTurn; // Reset for new turn
            this.renderer.ballsLeft = this.ballsLeft;
            this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);
            this.resetBall(); // CRITICAL: Reset ball for new turn (size, position, etc.)
            
            // Show turn indicator on board instead of modal - should always show current user since this is only called when it's their turn
            this.renderer.setTurnIndicator(true, this.currentUser.userName, true);
            this.setRollDeadline();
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
      showMatchSearching: (cancelSearch: () => void) => {
        this.renderer.showMatchSearching(cancelSearch);
      },
      showAIPrompt: () => {
        this.renderer.showAIPromptInSearchModal();
      },
      onMatchFound: (opponent: PresenceMeta, matchId: string) => {
        this.renderer.hideSearchingDialog();
        // Match found notification could go here if needed
      },
      showMatchIntroduction: (currentPlayer: PresenceMeta, opponent: PresenceMeta, isStarting: boolean, matchId: string, onStartMatch: () => void) => {
        this.renderer.showMatchIntroduction(currentPlayer, opponent, isStarting, onStartMatch);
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
        // don't care?
      }
    });
    
    this.currentUser = await this.loginManager.initLoginFlow();
    if(!this.currentUser) return;

    // Get last seen time before we do anything else
    this.lastSeenTime = new Date(localStorage.getItem('lastSeenTime') || 0).getTime();

    this.renderer.buildDOM();
    this.lobbyManager.userJoin(this.currentUser);
    this.renderer.setCurrentUser(this.currentUser);
    const ballRefFromRenderer = this.renderer['ball'];


    
    // Instantiate the new LobbyController
    const lobbyEl = document.getElementById('skeech-lobby')!;
    this.lobbyController = new LobbyController(this.repo, lobbyEl, {
        loadGame: (gameId) => this.loadGame(gameId),
        forfeitGame: (gameId, isMyTurn, updatedAt) => this.handleForfeitRequest(gameId, isMyTurn, updatedAt)        
    }, this.lastSeenTime);

    this.lobbyManager.userJoin(this.currentUser);
    await this.lobbyManager.initialSyncComplete;

    // Tell the lobby controller to fetch games and render its UI
    this.lobbyController.enterLobby(this.currentUser);
    this.updateLastSeenTime();
    

    
    // For solo games, update player cards immediately with current user data
    this.renderer.updatePlayerCards(this.currentUser);

    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.currentUser, undefined, this.players);
  }

  updateLastSeenTime() {
    localStorage.setItem('lastSeenTime', new Date().toISOString());
  }

  async handleForfeitRequest(gameId: string, isMyTurn: boolean, updatedAt: string) {
    const now = new Date().getTime();
    const lastMove = new Date(updatedAt).getTime();
    const hoursDiff = (now - lastMove) / (1000 * 60 * 60);

    // Force forfeit is only possible if it's the opponent's turn and it has been for > 48h
    const canForceForfeit = !isMyTurn && hoursDiff > 48;

    const title = canForceForfeit ? "Force Forfeit?" : "Forfeit Game?";
    const body = canForceForfeit
        ? "It has been your opponent's turn for over 48 hours. Force them to forfeit?"
        : "Are you sure you want to forfeit this game? This cannot be undone.";
    const confirmText = canForceForfeit ? "🏆" : "🏳️";

    this.renderer.showTwoButtonDialog(
        body,
        "❌",
        () => { this.renderer.hideOverlay() },
        confirmText,
        async () => {
            await this.repo.forfeitGame(gameId);
            this.renderer.hideOverlay();
            // Refresh the active games list
            await this.lobbyController.enterLobby(this.currentUser);
        }
    );
  }
  
  matchControls: any = null;

  async matchStart(matchId: string, player1Info: { userId: string, userName: string }, player2Info: { userId: string, userName: string }) {
    this.renderer.isAIGame = false;
    this.renderer.hideOverlay();
    this.renderer.hideLobby();

    // Reset game state for fresh start (important for rematches)
    await this.resetGame();

    // Set user mode to 'in_match' for presence detection
    await this.lobbyManager.updateMode('in_match');

    this.renderer.isAIGame = false;

    // Initialize multiplayer state
    this.isMultiplayer = true;
    this.players = 2;

    // Fetch full user objects
    const p1 = await this.repo.getUserById(player1Info.userId);
    const p2 = await this.repo.getUserById(player2Info.userId);

    if (!p1 || !p2) {
      console.error("Could not fetch player data for match start");
      this.returnToLobby();
      return;
    }

    this.player1 = p1;
    this.player2 = p2;
    this.opponent = this.currentUser.id === p1.id ? p2 : p1;
    this.isHost = this.lobbyManager.isGameHost;
    if (this.aiPlayer) {
        this.isHost = true;
    }

    // Guest (person who received invite) goes first - guest is player 0
    this.currentPlayer = 0;  // Always start with player 0 (guest or user in AI game)
    this.isMyTurn = this.aiPlayer ? true : !this.isHost;
    this.renderer.setIsMyTurn(this.isMyTurn);

    if (this.isHost) {
      const initialGame: IGame = {
        id: matchId,
        isSoloGame: false,
        p1UserId: this.player1.id,
        p2UserId: this.player2.id,
        p1Score: 0,
        p2Score: 0,
        rounds: 1,
        rolls: 0,
        points: 0,
        skeeches: 0,
        timeStamp: Date.now(),
        status: 'active',
        game_state_json: this.getCurrentGameState(),
      };
      await this.repo.addGame(initialGame);
    }
    
    this.world.setAspect(this.board.aspect);
    this.world.framePad       = this.board.framePad;
    this.world.moatPad        = this.board.moatPad;
    this.world.playPad        = this.board.playPad;
    this.world.slabHeightRatio= this.board.slabHeightRatio;
    this.resetBall();
    this.matchControls = await this.lobbyManager.startMatch(matchId);
    
    // Update player cards immediately with multiplayer data
    this.renderer.updatePlayerCards(this.player1, this.player2);

    // Update HUD to show turn status
    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

    // 🎯 SET INITIAL TURN INDICATORS - Show whose turn it is from the start
    const initialPlayerName = this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
    const isInitialPlayerCurrentUser = this.isMyTurn;
    this.renderer.setTurnIndicator(true, initialPlayerName, isInitialPlayerCurrentUser);

    // Start pinball light show (consistent with AI Challenge)
    this.renderer.startPinballLightShow();

    // 🌊 GAME START RIPPLE EFFECT - Animate all beads (consistent with AI Challenge)
    this.renderer.triggerGameStartRipple();

    // 🥊 SHOW MATCH INTRO ON BOARD instead of modal (consistent with AI Challenge)
    this.renderer.showMatchIntroOnBoard(this.player1.userName, this.player2.userName, 5000);

    // Show board immediately
    this.renderer.showBoard();
  }

  async loadGame(gameId: string) {
    this.renderer.isAIGame = false;
    this.renderer.hideLobby();

    const gameToLoad = await this.repo.getUnfinishedGameById(gameId);
    if (!gameToLoad) {
      this.renderer.showModal({ title: "Error", body: "Could not find the game to load." });
      return;
    }

    if (!gameToLoad.p1_user_id || !gameToLoad.p2_user_id) {
        this.renderer.showModal({ title: "Error", body: "This game cannot be loaded as a multiplayer match." });
        return;
    }

    const opponentId = gameToLoad.p1_user_id === this.currentUser.id ? gameToLoad.p2_user_id : gameToLoad.p1_user_id;
    const opponentData = await this.repo.getUserById(opponentId);
    if (!opponentData) {
        this.renderer.showModal({ title: "Error", body: "Could not load opponent data." });
        return;
    }
    const opponent = opponentData;

    this.isMultiplayer = true;
    this.players = 2;
    this.renderer.isAIGame = false;

    const p1 = await this.repo.getUserById(gameToLoad.p1_user_id);
    const p2 = await this.repo.getUserById(gameToLoad.p2_user_id);

    if (!p1 || !p2) {
      console.error("Could not fetch player data for match start");
      this.returnToLobby();
      return;
    }

    this.player1 = p1;
    this.player2 = p2;
    this.opponent = opponent;

    const gameState = gameToLoad.game_state_json;
    if (gameState) {
        this.scores = gameState.scores;
        this.round = gameState.round;
        this.currentPlayer = gameState.currentPlayer;
        this.ballsLeft = gameState.ballsLeft;
        this.turnHits = gameState.turnHits;
        this.phase = gameState.phase || 'normal';
        this.isSkeechPossible = gameState.isSkeechPossible || false;
        this.skeechSuccess = gameState.skeechSuccess || false;
        this.wildcardHit = gameState.wildcardHit || null;
        this.suddenDeathScores = gameState.suddenDeathScores || [0, 0];
        this.suddenDeathRound = gameState.suddenDeathRound || 1;
    }

    this.renderer.round = this.round;
    this.renderer.ballsLeft = this.ballsLeft;

    await this.lobbyManager.updateMode('in_match');

    // Calculate isMyTurn based on the logic from ActiveGamesDisplay.ts
    if (gameState) {
        const isPlayer1 = gameToLoad.p1_user_id === this.currentUser.id;
        const myPlayerIndex = isPlayer1 ? 0 : 1;
        this.isMyTurn = gameState.currentPlayer === myPlayerIndex;
    }
    this.renderer.setIsMyTurn(this.isMyTurn);

    this.world.setAspect(this.board.aspect);
    this.resetBall();
    this.matchControls = await this.lobbyManager.startMatch(gameToLoad.id);

    this.renderer.updatePlayerCards(this.player1, this.player2);
    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

    // 🎯 SET TURN INDICATORS for loaded game - Show whose turn it is
    const loadedGamePlayerName = this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
    const isLoadedGamePlayerCurrentUser = this.isMyTurn;
    this.renderer.setTurnIndicator(true, loadedGamePlayerName, isLoadedGamePlayerCurrentUser);

    // Show overlay if game is in special phase
    if (this.phase === 'retribution') {
        this.renderer.showRetributionOverlay();
    } else if (this.phase === 'sudden_death') {
        this.renderer.showSuddenDeathOverlay();
    }

    this.renderer.showModal({
        title: "Game Loaded",
        body: `Continuing your match vs <strong>${opponent.userName}</strong>. ${this.isMyTurn ? 'It is your turn.' : ''}`,
        button: "Let's Go!"
    });
  }

  private getDisplayScores(): number[] {
    return this.phase === 'sudden_death' ? this.suddenDeathScores : this.scores;
  }

  private getCurrentPlayerName(): string {
    // For multiplayer games, return the appropriate player name based on currentPlayer
    if (this.isMultiplayer) {
      return this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
    }
    // For solo games, always return current user name
    return this.currentUser?.userName || 'Player';
  }

  // Core physics + rules
  update(dt: number) {
    const now = performance.now();
    if (this.isMultiplayer && this.matchControls && this.isMyTurn && this.ball.rolling && now - this.lastSyncTime > this.syncInterval) {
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
    // Exception: AI games need physics callbacks for both players since AI is local
    if (!this.isMultiplayer || this.isMyTurn || this.aiPlayer) {
      if (this.currentUser) {
        this.renderer.setStats(this.currentUser);
      }
      this.renderer.setGameState({ consecutiveDitches: this.consecutiveDitches });
      // Active player or solo - run full physics with callbacks
      this.physics.step(dt, {      
      onDitch: () => {
        this.consecutiveDitches++;
        this.turnHasFailed = true;
        this.isSkeechPossible = false;
        this.nextBall('ditch');
      },
      onStopped: () => {
        this.turnHasFailed = true;
        this.isSkeechPossible = false;
        this.nextBall('stop');
      },
      onSink: (_cx,_cy,_r, pts) => { 
        this.consecutiveDitches = 0;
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

        // 🎯 SCORING FEEDBACK - Show pinball messages for different scores
        if (pts === 5) {
          this.triggerScoreMessage(pts);
          // 🌊 TRIGGER RIPPLE for big scores
          this.renderer.triggerScoringRipple();
        } else if (pts === 3) {
          this.triggerScoreMessage(pts);
        } else if (pts === 1) {
          this.triggerScoreMessage(pts);
        }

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
            this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);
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
    console.log('as this ball is about to sink, a reminder of the ballcount: ', this.ballsLeft);
    const previousPhase = this.phase;
    // mirrors afterSink flow
    if(pts > 0) { this.onScore(pts); } else { this.turnHasFailed = true; }
    this.ball.rolling = false;
    const phaseChanged = previousPhase !== this.phase;
    if (phaseChanged && (this.phase === 'retribution' || this.phase === 'over' || this.phase === 'sudden_death')) return;
    this.nextBall();
  }

  onScore(pts: number) {
    // Update appropriate scores based on game phase
    if (this.phase === 'sudden_death') {
      this.suddenDeathScores[this.currentPlayer] += pts;

      // Check for immediate walk-off win in sudden death (Player B only)
      if (this.currentPlayer === 1 && this.suddenDeathScores[1] > this.suddenDeathScores[0]) {
        console.log(`🚶‍♂️ WALK-OFF! Player B wins ${this.suddenDeathScores[1]} to ${this.suddenDeathScores[0]}`);
        // Trigger immediate game end via evaluation
        this.currentPlayer = 0; // Reset for evaluation
        this.evaluateSuddenDeathRound();
        return; // Skip remaining processing since game ended
      }
    } else {
      this.scores[this.currentPlayer] += pts;
    }
    this.turnHits.push(pts);

    // Immediately update HUD to show new scores
    const displayScores = this.getDisplayScores();
    this.renderer.updateHUD(this.currentPlayer, displayScores, this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

    // Update pointsTotal for the current player for live stats
    let playerToUpdate: IUser | null = null;
    if (this.isMultiplayer) {
        playerToUpdate = this.currentPlayer === 0 ? this.player1 : this.player2;
    } else {
        playerToUpdate = this.currentUser;
    }

    if (playerToUpdate && playerToUpdate.id !== 'ai_robo_roller') {
        playerToUpdate.pointsTotal += pts;
        recalcAverages(playerToUpdate);

        // In multiplayer, we need to update both cards.
        // In solo, player2 is null or AI. This function handles it.
        this.renderer.updatePlayerCards(this.player1, this.player2);
    }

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
        this.skeechSuccess = true;
        this.wildcardHit = getSkeechWildcard(this.turnHits);
        this.skeechesThisGame++;

        // Auto-set to 21 
        if (this.phase === 'sudden_death') {
          this.suddenDeathScores[this.currentPlayer] = this.target; // Skeech in sudden death = 21 points
        } else {
          this.scores[this.currentPlayer] = this.target; // Normal game
        }

        // 🎯 DETERMINE WHAT HAPPENS NEXT BASED ON CURRENT PHASE
        let skeechTrigger: string;
        let willEnterSuddenDeath = false;
        let gameEndsHere = false;

        if (this.phase === 'normal') {
          // Normal phase 
          const willEnterRetribution = this.isMultiplayer;
          if (willEnterRetribution) {
            this.phase = 'retribution';
            skeechTrigger = 'skeechLeadsToRetribution';
          } else {
            this.phase = 'over';
            skeechTrigger = 'skeechAchieved';
            gameEndsHere = true;
          }
        } else if (this.phase === 'retribution') {
          // Retribution phase skeech - ties the game
          this.phase = 'sudden_death';
          willEnterSuddenDeath = true;
          skeechTrigger = 'skeechTiesSuddenDeath';
        } else if (this.phase === 'sudden_death') {
          // Sudden death phase skeech - follow baseball rules
          if (this.currentPlayer === 0) {
            // Player A skeech - Player B still gets their turn to tie
            skeechTrigger = 'skeechEndsSuddenDeath';
            gameEndsHere = false; // Let Player B try to respond
            this.handleTurnTransition();
            return;
          } else {
            // Player B skeech - evaluate the round
            skeechTrigger = 'skeechEndsSuddenDeath';
            this.evaluateSuddenDeathRound();
            return;
          }
        } else {
          // Fallback for any other phase
          skeechTrigger = 'skeechAchieved';
        }

        // 🎯 TRIGGER APPROPRIATE SKEECH MESSAGE BASED ON SCENARIO
        const gameState: GameState = {
          consecutiveDitches: 0,
          skeechAchieved: skeechTrigger === 'skeechAchieved',
          skeechLeadsToRetribution: skeechTrigger === 'skeechLeadsToRetribution',
          skeechTiesSuddenDeath: skeechTrigger === 'skeechTiesSuddenDeath',
          skeechEndsSuddenDeath: skeechTrigger === 'skeechEndsSuddenDeath'
        };


        // 🧹 CLEAR ANY EXISTING MESSAGES before showing skeech transition message
        messageManager.clearCurrentMessage();
        this.renderer.clearPinballMessages();

        const messageData = messageManager.getMessageWithPriority(this.currentUser, gameState);
        if (messageData) {
          this.renderer.showPositionedMessage(messageData.text, messageData.message);
        }

        // Handle different phases FIRST
        if (this.phase === 'over') {
          // Solo game - end immediately with delay for skeech animation
          setTimeout(() => {
              this.finishGameSave();
              const winner = this.currentUser;
              const loser = this.players === 2 ? (this.currentUser.id === this.player1?.id ? this.player2 : this.player1) : null;
              this.renderer.endGame(winner, loser, this.scores[0], 0, this.currentUser);
          }, 0);
        } else if (this.phase === 'retribution') {
          // Multiplayer - start retribution phase with delay to allow skeech-to-retribution message to play
          setTimeout(() => {
            this.startRetributionPhase();

            // 🎯 SEND STATE SYNC AFTER RETRIBUTION SETUP (prevents ghost ball)
            if (this.isMultiplayer) {
              this.myRollResult.gameState = {
                scores: [this.scores[0], this.scores[1]],
                ballsLeft: this.ballsLeft,  // NOW contains correct value after startRetributionPhase
                currentPlayer: this.currentPlayer,
                round: this.round,
                turnHits: [...this.turnHits],
                isSkeechPossible: this.isSkeechPossible,
                skeechSuccess: this.skeechSuccess,
                wildcardHit: this.wildcardHit,
                phase: this.phase,
                suddenDeathScores: [this.suddenDeathScores[0], this.suddenDeathScores[1]],
                suddenDeathRound: this.suddenDeathRound
              };
              if (this.matchControls) {
                this.matchControls.sendRollResult(this.myRollResult);
              }
            }
          }, 0); // Allow time for transition message (longest is 3200ms + buffer)

          // 🚫 SKIP immediate state sync for retribution - will send after setup
          return;
        } else if (this.phase === 'sudden_death') {
          // Multiplayer - start sudden death phase with delay to allow skeech-ties-sudden-death message to play
          setTimeout(() => {
            this.renderer.hideRetributionOverlay();
            this.renderer.showSuddenDeathOverlay();
            // Start sudden death properly
            this.startSuddenDeath();

            // 🎯 SEND STATE SYNC AFTER SUDDEN DEATH SETUP
            if (this.isMultiplayer) {
              this.myRollResult.gameState = {
                scores: [this.scores[0], this.scores[1]],
                ballsLeft: this.ballsLeft,  // NOW contains correct value
                currentPlayer: this.currentPlayer,
                round: this.round,
                turnHits: [...this.turnHits],
                isSkeechPossible: this.isSkeechPossible,
                skeechSuccess: this.skeechSuccess,
                wildcardHit: this.wildcardHit,
                phase: this.phase,
                suddenDeathScores: [this.suddenDeathScores[0], this.suddenDeathScores[1]],
                suddenDeathRound: this.suddenDeathRound
              };
              if (this.matchControls) {
                this.matchControls.sendRollResult(this.myRollResult);
              }
            }
          }, 3500); // Allow time for transition message (longest is 3200ms + buffer)

          // 🚫 SKIP immediate state sync for sudden death - will send after setup
          return;
        }


        this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);
        return;
    }

    if (this.scores[this.currentPlayer] > this.target) {
      // Player busted! Show dramatic bust message
      const playerName = this.currentPlayer === 0 ?
        (this.player1?.userName || this.currentUser.userName) :
        (this.player2?.userName || this.opponent?.userName || 'Opponent');

      this.renderer.showBustOnBoard(playerName, this.bustTo, 3000);

      this.scores[this.currentPlayer] = this.bustTo;
    }

    if (this.phase === 'retribution' && this.scores[this.currentPlayer] === this.target) {
      this.endRetributionPhase();
      this.myRollResult.gameState = {
        scores: [this.scores[0], this.scores[1]],
        ballsLeft: this.ballsLeft,
        currentPlayer: this.currentPlayer,
        round: this.round,
        turnHits: [...this.turnHits],
        isSkeechPossible: this.isSkeechPossible,
        skeechSuccess: this.skeechSuccess,
        wildcardHit: this.wildcardHit,
        phase: this.phase,
        suddenDeathScores: [this.suddenDeathScores[0], this.suddenDeathScores[1]],
        suddenDeathRound: this.suddenDeathRound
      };
      if (this.matchControls) {
        this.matchControls.sendRollResult(this.myRollResult);
      }
      return;
    }

    if (this.phase === 'normal' && this.scores[this.currentPlayer] === this.target) {
      // Check if we should enter retribution phase (multiplayer only)
      if (this.isMultiplayer) {
        this.phase = 'retribution';
      } else {
        this.phase = 'over';
      }

      // Handle different phases FIRST
      if (this.phase === 'over') {
                  // Solo game - end immediately
                  this.finishGamePromise = this.finishGameSave();        const winner = this.currentUser;
        const loser = this.players === 2 ? (this.currentUser.id === this.player1?.id ? this.player2 : this.player1) : null;
        this.renderer.endGame(winner,
                              loser,
                              this.scores[0] > this.scores[1] ? this.scores[0] : this.scores[1],
                              this.scores[0] < this.scores[1] ? this.scores[0] : this.scores[1], 
                              this.currentUser);
      } else if (this.phase === 'retribution') {
        // Multiplayer - start retribution phase with delay to allow skeech-to-retribution message to play
        setTimeout(() => {
          this.startRetributionPhase();

          // Send correct state to passive player after retribution setup
          if (this.isMultiplayer) {
            this.myRollResult.gameState = {
              scores: [this.scores[0], this.scores[1]],
              ballsLeft: this.ballsLeft,
              currentPlayer: this.currentPlayer, // NOW correct after startRetributionPhase()
              round: this.round,
              turnHits: [...this.turnHits],
              isSkeechPossible: this.isSkeechPossible,
              skeechSuccess: this.skeechSuccess,
              wildcardHit: this.wildcardHit,
              phase: this.phase,
              suddenDeathScores: [this.suddenDeathScores[0], this.suddenDeathScores[1]],
              suddenDeathRound: this.suddenDeathRound
            };
            if (this.matchControls) {
              console.trace('🔍 SENDING ROLLRESULT - phase:', this.phase, 'currentPlayer:', this.myRollResult.gameState?.currentPlayer);
              this.matchControls.sendRollResult(this.myRollResult);
            }
          }
        }, 3500); // Allow time for transition message (longest is 3200ms + buffer)
      }

      // Send final roll result to notify passive player AFTER phase setup
      // Skip immediate state sync for retribution - will send after startRetributionPhase()
      if (this.isMultiplayer && this.phase !== 'retribution') {
        this.myRollResult.gameState = {
          scores: [this.scores[0], this.scores[1]],
          ballsLeft: this.ballsLeft,  // Now contains correct value after startRetributionPhase
          currentPlayer: this.currentPlayer,
          round: this.round,
          turnHits: [...this.turnHits],
          isSkeechPossible: this.isSkeechPossible,
          skeechSuccess: this.skeechSuccess,
          wildcardHit: this.wildcardHit,
          phase: this.phase,
          suddenDeathScores: [this.suddenDeathScores[0], this.suddenDeathScores[1]],
          suddenDeathRound: this.suddenDeathRound
        };
        if (this.matchControls) {
          console.trace('🔍 SENDING ROLLRESULT - phase:', this.phase, 'currentPlayer:', this.myRollResult.gameState?.currentPlayer);
          this.matchControls.sendRollResult(this.myRollResult);
        }
      }
    }

    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);
  }

  private startRetributionPhase() {
    // One player has reached 21, now give the opponent a chance to tie

    // Switch to the opponent
    this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;

    // Update turn flags for multiplayer BEFORE setting ballsLeft
    // Calculate isMyTurn based on host status and current player
    this.isMyTurn = this.isHost ? (this.currentPlayer === 1) : (this.currentPlayer === 0);
    this.renderer.setIsMyTurn(this.isMyTurn);

    // 🎯 UPDATE TURN INDICATOR LIGHTS to match new turn - use explicit retribution player logic
    // In retribution, we've already switched to the retribution player
    // currentPlayer now points to the retribution player (opponent of who reached 21)
    const retributionPlayerName = this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
    const isRetributionPlayerCurrentUser = this.isMyTurn; // isMyTurn is correctly calculated above
    this.renderer.setTurnIndicator(true, retributionPlayerName, isRetributionPlayerCurrentUser);

    this.ballsLeft = this.ballsPerTurn;
    this.turnHits = [];
    this.turnHasFailed = false;
    this.isSkeechPossible = false;
    this.skeechSuccess = false;
    this.wildcardHit = null;

    // Turn flags already updated above

    // Reset ball for retribution turn
    this.resetBall();

    // Update UI to show retribution phase
    this.renderer.ballsLeft = this.ballsLeft;
    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

    // Show dramatic retribution overlay
    this.renderer.showRetributionOverlay();

    // 🔥 SHOW RETRIBUTION ON BOARD instead of modal
    //const retributionPlayerName = this.isMyTurn ? this.currentUser.userName : this.opponent?.userName;
    this.renderer.showRetributionOnBoard(retributionPlayerName ?? '', 4000);

    // Start pinball light show for retribution phase
    this.renderer.startPinballLightShow();

    // Auto-start after message duration
    setTimeout(() => {
      if (this.isMyTurn) {
        this.setRollDeadline();
        // Turn indicator already set correctly above in startRetributionPhase - don't override it

        // Show turn start message through unified message system
        setTimeout(() => {
          this.triggerTurnStartMessage();
        }, 500);
      } else {
        // Trigger AI if it's their retribution turn
        this.triggerAITurnIfNeeded();
      }
    }, 4000);
    this.saveGameStateToDb();
  }

  private endRetributionPhase() {
    // If phase is no longer retribution, this has already been resolved
    if (this.phase !== 'retribution') {
      return;
    }

    // Hide retribution overlay
    this.renderer.hideRetributionOverlay();

    // Check the final scores after retribution
    const player0Score = this.scores[0];
    const player1Score = this.scores[1];

    // Determine original winner (who reached 21 first) and retribution player
    const originalWinner = player0Score === 21 ? 0 : 1;
    const retributionPlayer = originalWinner === 0 ? 1 : 0;
    const retributionScore = this.scores[retributionPlayer];

    console.log(`Original winner: Player ${originalWinner}, Retribution player: Player ${retributionPlayer} scored ${retributionScore}`);

    if (retributionScore === 21) {
      // Tie! Enter sudden death
      console.log('TIE! Both players at 21 - entering sudden death');
      this.phase = 'sudden_death';
      this.startSuddenDeath();
    } else {
      // Original winner wins!
      console.log(`Original winner (Player ${originalWinner}) wins! Retribution failed.`);
      this.phase = 'over';
      this.finishGamePromise = this.finishGameSave();

      const winner = originalWinner === 0 ? this.player1 : this.player2;
      const loser = originalWinner === 0 ? this.player2 : this.player1;

      // Show retribution failed message on board
      this.triggerRetributionFailedMessage();

      // Show game over after short delay
      setTimeout(() => {
        const winnerScore = 21;
        const loserScore = retributionScore;
        this.renderer.endGame(winner!, loser || null, winnerScore, loserScore, this.currentUser);
      }, 2000);
    }
    this.saveGameStateToDb();
  }

  private startSuddenDeath() {
    // Transition overlays: hide retribution, show sudden death
    this.renderer.hideRetributionOverlay();
    this.renderer.showSuddenDeathOverlay();

    // Reset sudden death scores for this round
    this.suddenDeathScores = [0, 0];

    // Start with player 0 (guest)
    this.currentPlayer = 0;

    // Update turn flags for multiplayer BEFORE setting ballsLeft
    // Player 0 is the guest. If I am not the host, it is my turn.
    this.isMyTurn = !this.isHost;
    this.renderer.setIsMyTurn(this.isMyTurn);

    // 🎯 UPDATE TURN INDICATOR LIGHTS for sudden death - use explicit player logic
    // In sudden death, we start with player 0 (guest)
    const suddenDeathPlayerName = this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
    const isSuddenDeathPlayerCurrentUser = this.isMyTurn; // isMyTurn is correctly calculated above
    this.renderer.setTurnIndicator(true, suddenDeathPlayerName, isSuddenDeathPlayerCurrentUser);

    this.ballsLeft = this.ballsPerTurn;
    this.turnHits = [];
    this.turnHasFailed = false;
    this.isSkeechPossible = false;
    this.skeechSuccess = false;
    this.wildcardHit = null;

    // Turn flags already updated above

    // Reset ball for sudden death
    this.resetBall();

    // Update UI to show sudden death
    this.renderer.ballsLeft = this.ballsLeft;
    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

    // ⚡ SHOW SUDDEN DEATH ON BOARD instead of modal
    const activePlayerName = this.isMyTurn ? this.currentUser.userName : this.opponent?.userName;
    this.renderer.showSuddenDeathOnBoard(this.suddenDeathRound, activePlayerName ?? '', 4000);

    // Start pinball light show for sudden death
    this.renderer.startPinballLightShow();

    // Auto-start after message duration
    setTimeout(() => {
      if (this.isMyTurn) {
        this.setRollDeadline();
        // Turn indicator already set correctly above in startSuddenDeath - don't override it

        // Show turn start message through unified message system
        setTimeout(() => {
          this.triggerTurnStartMessage();
        }, 500);
      } else {
        // Trigger AI if it's their sudden death turn
        this.triggerAITurnIfNeeded();
      }
    }, 4000);
    this.saveGameStateToDb();
  }

  private handleSuddenDeathTransition() {

    if (this.currentPlayer === 0) {
      // Player 0 just finished, switch to Player 1
      this.currentPlayer = 1;
      this.ballsLeft = this.ballsPerTurn;
      this.turnHits = [];
      this.turnHasFailed = false;
      this.isSkeechPossible = false;
      this.skeechSuccess = false;
      this.wildcardHit = null;

      // Update turn flags for multiplayer
      // Calculate isMyTurn based on host status and current player
    this.isMyTurn = this.isHost ? (this.currentPlayer === 1) : (this.currentPlayer === 0);
      this.renderer.setIsMyTurn(this.isMyTurn);

      // Reset ball for next player
      this.resetBall();

      // Update UI
      this.renderer.ballsLeft = this.ballsLeft;
      this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

      // Set turn indicators and handle turn transition without modal - use explicit sudden death logic
      // We've already updated currentPlayer and isMyTurn above, so use explicit player info
      const suddenDeathPlayerName = this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
      const isSuddenDeathPlayerCurrentUser = this.isMyTurn; // isMyTurn already calculated correctly above
      this.renderer.setTurnIndicator(true, suddenDeathPlayerName, isSuddenDeathPlayerCurrentUser);

      if (this.isMyTurn) {
        // It's my turn - show turn message and set deadline
        this.renderer.showPinballMessage(`SUDDEN DEATH ROUND ${this.suddenDeathRound}`, 0.5, 0.35, {
          color: 'red',
          effect: 'pulse',
          fontSize: 20,
          duration: 2500
        });
        setTimeout(() => {
          this.setRollDeadline();
        }, 1000);
      } else {
        // It's opponent's turn - trigger AI if needed
        this.triggerAITurnIfNeeded();
      }
    } else {
      // Player 1 (second player) is playing - check for walk-off win or completed turn
      const player0Score = this.suddenDeathScores[0];
      const player1Score = this.suddenDeathScores[1];

      if (player1Score > player0Score) {
        // Walk-off winner! Player 1 has exceeded Player 0's score
        console.log('Walk-off winner! Player 1 wins sudden death');
        this.currentPlayer = 0;
        this.evaluateSuddenDeathRound();
      } else if (this.ballsLeft === 0) {
        // Player 1 finished complete turn - evaluate tie/loss
        console.log('🔍 BALLSLEFT CHECK: ballsLeft =', this.ballsLeft, 'currentPlayer =', this.currentPlayer);
        console.log('Player 1 finished complete turn - evaluating sudden death round');
        this.currentPlayer = 0;
        this.evaluateSuddenDeathRound();
      } else {
        console.log('🔍 CONTINUING TURN: ballsLeft =', this.ballsLeft, 'currentPlayer =', this.currentPlayer);
      }
      // Otherwise, Player 1 continues their turn (don't reset or evaluate)
    }
  }

  private evaluateSuddenDeathRound() {

    const player0Score = this.suddenDeathScores[0];
    const player1Score = this.suddenDeathScores[1];

    if (player0Score === player1Score) {
      // Tie after Player B's complete turn - continue to next sudden death round
      console.log('Another tie in sudden death - continuing to next round');
      this.suddenDeathRound += 1;
      this.startSuddenDeath(); // This will reset scores and start with player 0 again
    } else if (player1Score > player0Score) {
      // Player B wins immediately (walk-off)
      const winner = this.player2;
      const loser = this.player1;
      console.log(`Sudden death winner: Player 1 (${winner?.userName}) with ${player1Score} points - WALK-OFF!`);

      // Hide sudden death overlay when game ends
      this.renderer.hideSuddenDeathOverlay();

      this.phase = 'over';
      this.finishGamePromise = this.finishGameSave();

      // Show game over directly on board instead of modal
      setTimeout(() => {
        this.renderer.endGame(winner!, loser || null, this.suddenDeathScores[1], this.suddenDeathScores[0], this.currentUser);
      }, 100);

      // Send game over state to opponent
      if (this.isMultiplayer && this.matchControls) {
        this.myRollResult.gameState = {
          currentPlayer: this.currentPlayer,
          scores: this.scores,
          ballsLeft: this.ballsLeft,
          round: this.round,
          turnHits: this.turnHits,
          phase: this.phase,
          suddenDeathScores: this.suddenDeathScores,
          suddenDeathRound: this.suddenDeathRound,
          isSkeechPossible: this.isSkeechPossible,
          skeechSuccess: this.skeechSuccess,
          wildcardHit: this.wildcardHit
        };
        this.matchControls.sendRollResult(this.myRollResult);
      }
    } else if (player0Score > player1Score && this.ballsLeft === 0) {
      // Player A wins (only after Player B finished all balls)
      const winner = this.player1;
      const loser = this.player2;
      console.log(`Sudden death winner: Player 0 (${winner?.userName}) with ${player0Score} points - Player B finished`);

      // Hide sudden death overlay when game ends
      this.renderer.hideSuddenDeathOverlay();
      this.phase = 'over';
      this.finishGamePromise = this.finishGameSave();
      // Show game over directly on board instead of modal
      setTimeout(() => {
        this.renderer.endGame(winner!, loser || null, this.suddenDeathScores[0], this.suddenDeathScores[1], this.currentUser);
      }, 100);

      // Send game over state to opponent
      if (this.isMultiplayer && this.matchControls) {
        this.myRollResult.gameState = {
          currentPlayer: this.currentPlayer,
          scores: this.scores,
          ballsLeft: this.ballsLeft,
          round: this.round,
          turnHits: this.turnHits,
          phase: this.phase,
          suddenDeathScores: this.suddenDeathScores,
          suddenDeathRound: this.suddenDeathRound,
          isSkeechPossible: this.isSkeechPossible,
          skeechSuccess: this.skeechSuccess,
          wildcardHit: this.wildcardHit
        };
        this.matchControls.sendRollResult(this.myRollResult);
      }
    } else {
      // Player A is ahead but Player B still has balls left - keep playing!
      console.log(`Player A ahead (${player0Score} vs ${player1Score}) but Player B still has ${this.ballsLeft} balls left - continuing...`);
      // Don't end the game, let Player B continue their turn
    }
    this.saveGameStateToDb();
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
  nextBall(result: RollResult['result'] = 'timeout') {

    if (result === 'ditch' || result === 'stop') {
      this.turnHasFailed = true;
      this.isSkeechPossible = false;
    }

    this.ballsLeft--;
    this.rollsThisGame += 1;

    // Update total rolls for the current player for live stats
    let playerToUpdate: IUser | null = null;
    if (this.isMultiplayer) {
        // In multiplayer (including AI games), currentPlayer determines the user
        playerToUpdate = this.currentPlayer === 0 ? this.player1 : this.player2;
    } else {
        // In solo mode, it's always the currentUser
        playerToUpdate = this.currentUser;
    }

    if (playerToUpdate && playerToUpdate.id !== 'ai_robo_roller') {
        playerToUpdate.rollsTotal += 1;
        recalcAverages(playerToUpdate);
        this.renderer.updatePlayerCards(this.player1, this.player2);
    }

    // Update balls left display (show actual count remaining)
    this.renderer.setBallsLeft(Math.max(0, this.ballsLeft));
    
    const left = this.ballsLeft;
    this.myRollResult.result = result;
    this.myRollResult.ballIndex = 4 - this.ballsLeft;
    this.myRollResult.kind = "roll_result";
    this.myRollResult.round = this.round;

    const currentPlayerObject = this.currentPlayer === 0 ? this.player1 : this.player2;
    if (currentPlayerObject) {
        this.myRollResult.rollerStats = {
            wins: currentPlayerObject.wins,
            losses: currentPlayerObject.losses,
            avgPPR: currentPlayerObject.avgPPR,
        };
    }

    if (this.phase === 'over') return;

    if (left <= 0) {
      const ptsThisRound = this.turnHits.reduce((a,b)=>a+b,0);
      const remaining = Math.max(0, this.target - this.scores[this.currentPlayer]);

      this.handleTurnTransition();

      // Skip immediate state sync for retribution - will send after startRetributionPhase()
      if (this.phase !== 'retribution') {
        this.myRollResult.gameState = this.getCurrentGameState();
        if (this.matchControls) {
          console.trace('🔍 SENDING ROLLRESULT - phase:', this.phase, 'currentPlayer:', this.myRollResult.gameState?.currentPlayer);
          this.matchControls.sendRollResult(this.myRollResult);
        }
      }
      
      if (!this.isMultiplayer) {
        this.renderer.showRoundSummary(ptsThisRound, this.round, remaining);
      }
    } else { 
      this.myRollResult.gameState = this.getCurrentGameState();
      if (this.matchControls) {
        this.matchControls.sendRollResult(this.myRollResult);
      }

      this.resetBall();
      
      if (!this.isMultiplayer || this.isMyTurn) {
        if (this.isMultiplayer && this.isMyTurn) {
          if (this.opponentReady) {
            this.opponentReady = false;
            this.setRollDeadline();
          } else {
            this.waitingForOpponentReady = true;
          }
        } else {
          this.setRollDeadline();
        }
      } else if (this.aiPlayer && !this.isMyTurn) {
        // AI games: trigger AI to roll next ball if it's still their turn
        this.triggerAITurnIfNeeded();
      }
    }

    // The host saves the state after every roll (their own, or the guest's via onOpponentRollResult)
    this.saveGameStateToDb();

    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);
  }

  private getCurrentGameState(): GameStateSync {
    const state = {
      scores: this.scores,
      ballsLeft: this.ballsLeft,
      currentPlayer: this.currentPlayer,
      round: this.round,
      turnHits: this.turnHits,
      isSkeechPossible: this.isSkeechPossible,
      skeechSuccess: this.skeechSuccess,
      wildcardHit: this.wildcardHit,
      phase: this.phase,
      suddenDeathScores: this.suddenDeathScores,
      suddenDeathRound: this.suddenDeathRound,
    };
    return state;
  }

  private async saveGameStateToDb() {
    if (!this.isMultiplayer || !this.matchControls?.matchId) {
      return;
    }
    // In multiplayer, only the host should save the game state to avoid conflicts.
    // However, if the host is offline, the guest should be able to save.
    // We can check if the opponent is online by checking the presence list.
    const opponentIsInMatch = this.lobbyManager.getUsersInMatch().some(p => p.userId === this.opponent?.id);    

    if (this.isHost || !opponentIsInMatch) {
        const gameState = this.getCurrentGameState();
        await this.repo.updateGame(this.matchControls.matchId, { game_state_json: gameState });        
    }
  }

  private handleTurnTransition() {
    this.consecutiveDitches = 0;
    // Check if this is the end of retribution phase
    // Only call endRetributionPhase if we're still in retribution and it hasn't been resolved yet
    if (this.phase === 'retribution') {
      const wasRetribution = true;
      this.endRetributionPhase();
      // Send final game state to passive player after retribution ends      
      this.myRollResult.gameState = {
        scores: [this.scores[0], this.scores[1]],
        ballsLeft: this.ballsLeft,
        currentPlayer: this.currentPlayer,
        round: this.round,
        turnHits: [...this.turnHits],
        isSkeechPossible: this.isSkeechPossible,
        skeechSuccess: this.skeechSuccess,
        wildcardHit: this.wildcardHit,
        phase: this.phase,
        suddenDeathScores: [this.suddenDeathScores[0], this.suddenDeathScores[1]],
        suddenDeathRound: this.suddenDeathRound
      };
      if (this.matchControls) {
        this.matchControls.sendRollResult(this.myRollResult);
      }
      this.saveGameStateToDb();
      return;
    }

    // Check if this is during sudden death
    if (this.phase === 'sudden_death') {
      this.handleSuddenDeathTransition();

      // Send updated game state to passive player during sudden death transitions
      if (this.isMultiplayer) {
        this.myRollResult.gameState = {
          scores: [this.scores[0], this.scores[1]],
          ballsLeft: this.ballsLeft,
          currentPlayer: this.currentPlayer,
          round: this.round,
          turnHits: [...this.turnHits],
          isSkeechPossible: this.isSkeechPossible,
          skeechSuccess: this.skeechSuccess,
          wildcardHit: this.wildcardHit,
          phase: this.phase,
          suddenDeathScores: [this.suddenDeathScores[0], this.suddenDeathScores[1]],
          suddenDeathRound: this.suddenDeathRound
        };
        if (this.matchControls) {
        this.matchControls.sendRollResult(this.myRollResult);
      }
      }
      this.saveGameStateToDb();
      return;
    }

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
        this.renderer.setIsMyTurn(this.isMyTurn);

        // 🎯 UPDATE TURN INDICATORS for Player 1's turn
        // Player 1 is either host (if I'm host) or opponent (if I'm guest)
        const player1Name = this.player2?.userName || 'Player 2'; // Player 1 is always player2 in our setup
        const isPlayer1CurrentUser = this.isHost; // Host is player 1
        this.renderer.setTurnIndicator(true, player1Name, isPlayer1CurrentUser);

        this.ballsLeft = this.ballsPerTurn;
        this.renderer.setBallsLeft(Math.max(0, this.ballsLeft));
        const p1Name = this.isHost ? this.currentUser?.userName : this.opponent?.userName;          
      } else {
        // Player 1 (host) finished, round is complete - start new round with Player 0 (guest)
        this.currentPlayer = 0;
        this.round += 1;
        this.isMyTurn = !this.isHost;
        this.renderer.setIsMyTurn(this.isMyTurn);

        // 🎯 UPDATE TURN INDICATORS for Player 0's turn (new round)
        // Player 0 is either guest (if I'm guest) or opponent (if I'm host)
        const player0Name = this.player1?.userName || 'Player 1'; // Player 0 is always player1 in our setup
        const isPlayer0CurrentUser = !this.isHost; // Guest is player 0
        this.renderer.setTurnIndicator(true, player0Name, isPlayer0CurrentUser);

        this.ballsLeft = this.ballsPerTurn;
        this.renderer.setBallsLeft(Math.max(0, this.ballsLeft));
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
    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);
    
    // Reset ball for new turn/round
    this.resetBall();
    
    // 🎪 NO MORE TURN MODALS - Use board lighting only
    if (this.isMultiplayer) {
      // Start pinball light show for new turn
      this.renderer.startPinballLightShow();

      // 🎯 SHOW TURN MESSAGE - Pinball-style turn notification (moved to avoid message conflicts)
      const playerName = this.isMyTurn ? "YOUR TURN" : `${this.opponent?.userName?.toUpperCase()}'S TURN`;
      this.renderer.showPinballMessage(playerName, 0.5, 0.70, {
        color: this.isMyTurn ? 'amber' : 'blue',
        effect: 'glow',
        fontSize: 16, // Smaller to be less intrusive
        duration: 2000 // Shorter duration
      });

      // 🎯 TURN INDICATOR LIGHTS - Already set correctly in handleTurnTransition above
      // No need to override the correct logic here


      // Ensure active player can roll
      if (this.isMyTurn) {
        this.setRollDeadline();

        // 🎯 SHOW TURN START MESSAGE when it's your turn
        setTimeout(() => {
          this.triggerTurnStartMessage();
        }, 1000); // Wait 1 second after turn message
      }
    }

    // For AI games, start light show immediately since there's no turn modal
    if (this.aiPlayer) {
      this.renderer.startPinballLightShow();
    }

    // Trigger AI move if it's the AI's turn
    this.triggerAITurnIfNeeded();
  }

  /**
   * Check if it's the AI's turn and trigger their move
   */
  private triggerAITurnIfNeeded() {
    if (!this.aiPlayer || !this.isMultiplayer) {
      return; // No AI player or not in AI game
    }

    // In AI games: currentPlayer 0 = human, currentPlayer 1 = AI
    // isMyTurn = true means it's the human's turn
    // isMyTurn = false means it's the AI's turn
    if (!this.isMyTurn && this.currentPlayer === 1) {
      // It's the AI's turn - get the ball start position and current tilt
      const { play: playW } = this.world.worldRects();
      const launchMarginW = Math.max(this.ball.r * 1.25, 0.03 * playW.h);
      const ballStartPos = {
        x: playW.x + playW.w / 2,
        y: playW.y + playW.h - launchMarginW
      };

      // Stop pinball light show when AI starts its turn
      if (this.renderer.isPinballShowActive()) {
        this.renderer.stopPinballLightShow();
      }

      // Trigger AI move with current game state
      this.aiPlayer.startTurn(
        this.round,
        this.ballsPerTurn - this.ballsLeft, // current ball index (0-3)
        ballStartPos,
        this.physics.tiltX
      );
    }
  }

  // Sync passive player's physics result with authoritative opponent result
  private syncWithOpponentResult(localResult: string, localPts?: number, localCx?: number, localCy?: number) {
    // Show floater immediately with local data, don't wait for opponent result
    // The opponent result is mainly used for game state sync which happens elsewhere
    if (localResult === "hole" && localPts && localCx && localCy) {
      
      // Convert world coordinates to screen coordinates for floater
      const { play: playPx } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
      const { play: playW } = this.world.worldRects();
      const screenPos = this.world.worldToScreen({ x: localCx, y: localCy }, playPx, playW);

      this.renderer.notifyScored(screenPos.x, screenPos.y, localPts);
    } else if (localResult === "ditch") {
      console.log(`Passive player ditch detected`);
    } else if (localResult === "stop") {
      console.log(`Passive player stop detected`);
    } else if (localResult === "timeout") {
      console.log(`Passive player timeout detected`);
    }

    // NOTE: State synchronization is now handled entirely in onOpponentRollResult
    // This method only handles visual effects and ready signals

    // If there's a pending ball reset (from network message arriving while physics was running), execute it now
    if (this.pendingBallReset) {
      this.pendingBallReset = false;
      this.resetBall();
    }

    // Send ready signal to let opponent know we're ready for next ball
    if (this.matchControls) {
      this.matchControls.sendReadyForNext({
        kind: 'ready_for_next',
        round: this.round,
        ballIndex: 4 - this.ballsLeft,
        userId: this.currentUser.id
      });
    }

    // Ball reset is now handled by onOpponentRollResult state sync or pending reset above
    // Note: opponentRollResult is managed elsewhere and not cleared here
  }

  async finishGameSave() {
    if (this.isMultiplayer) {
      // For multiplayer, update the existing game record to be 'completed'
      if (!this.matchControls?.matchId) return;

      const finalState: Partial<IGame> = {
        p1Score: this.scores[0],
        p2Score: this.scores[1],
        rounds: this.round,
        skeeches: this.skeechesThisGame,
        status: 'completed',
      };
      await this.repo.updateGame(this.matchControls.matchId, finalState);

    } else {
      // For solo games, insert a new record
      const game: IGame = {
        id: v4(), // Use proper UUID from v4 import
        isSoloGame: true,
        p1UserId: this.currentUser.id,
        p2UserId: null,
        p1Score: this.scores[0],
        p2Score: null,
        rounds: this.round,
        rolls: this.rollsThisGame,
        points: this.scores[0],
        skeeches: this.skeechesThisGame,
        timeStamp: Date.now(),
        status: 'completed',
      };
      await this.repo.addGame(game);
    }

    // Update user stats (this part seems okay for both modes for now)
    if (this.currentUser) {
      const u = { ...this.currentUser } as IUser;
      u.gamesPlayed += 1;
      u.pointsTotal += this.scores[this.currentPlayer];
      u.rollsTotal += this.rollsThisGame;
      u.roundsTotal += this.round;
      u.numOfSkeeches += this.skeechesThisGame;
      // Handle wins/losses for multiplayer games (exclude AI games)
      if (this.isMultiplayer && this.player1 && this.player2) {
        // Don't count AI games toward win-loss records
        const isAIGame = this.player1.id === 'ai_robo_roller' || this.player2.id === 'ai_robo_roller';

        if (!isAIGame) {
          // Determine winner based on final scores
          const player1Won = this.scores[0] > this.scores[1];
          const player2Won = this.scores[1] > this.scores[0];

          // Update current user's win/loss record
          if (this.currentUser.id === this.player1.id) {
            // Current user is player1
            if (player1Won) {
              u.wins += 1;
            } else if (player2Won) {
              u.losses += 1;
            }
          } else if (this.currentUser.id === this.player2.id) {
            // Current user is player2
            if (player2Won) {
              u.wins += 1;
            } else if (player1Won) {
              u.losses += 1;
            }
          }

          // Update opponent's win/loss record
          const opponentUser = this.currentUser.id === this.player1.id ? this.player2 : this.player1;
          if (opponentUser && opponentUser.id !== this.currentUser.id) {
            try {
              const opponentUserData = await this.repo.getUserById(opponentUser.id);
              if (opponentUserData) {
                const opponentUpdate = { ...opponentUserData };

                if (this.currentUser.id === this.player1.id) {
                  // Current user is player1, opponent is player2
                  if (player2Won) {
                    opponentUpdate.wins += 1;
                  } else if (player1Won) {
                    opponentUpdate.losses += 1;
                  }
                } else {
                  // Current user is player2, opponent is player1
                  if (player1Won) {
                    opponentUpdate.wins += 1;
                  } else if (player2Won) {
                    opponentUpdate.losses += 1;
                  }
                }

                opponentUpdate.updatedAt = Date.now();
                await this.repo.upsertUser(opponentUpdate);
              }
            } catch (error) {
              console.error('Failed to update opponent win/loss record:', error);
            }
          }
        }
      }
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
    console.log("velocity (y): ", vy);

    // 🎯 VELOCITY WARNING - Trigger through unified message system
    this.triggerVelocityMessage(vy);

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

    // 🚫 RESERVE MESSAGE SLOT - Prevent conflicts with velocity messages
    messageManager.reserveMessageSlot('velocity', velW.y);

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
      
    // Only send roll input to network if this is a real multiplayer game (not AI)
    if (this.matchControls) {
      this.matchControls.sendRollInput(rollInput);
    }
  }

  async startAIChallenge() {
    // Reset game state for fresh start
    await this.resetGame();

    // Set user mode to 'solo' for presence detection
    await this.lobbyManager.updateMode('solo');

    // Create AI player
    this.aiPlayer = new AIPlayer();

    // Set up AI move callback to handle AI moves
    this.aiPlayer.setMoveCallback((rollInput: RollInput) => {
      this.handleAIMove(rollInput);
    });

    // Initialize multiplayer-like state for AI game
    this.isMultiplayer = true;  // Use multiplayer logic but with AI
    this.players = 2;
    this.player1 = this.currentUser;
    const aiInfo = this.aiPlayer.getPlayerInfo();
    this.player2 = {
        id: aiInfo.userId,
        userName: aiInfo.userName,
        wins: 0,
        losses: 0,
        numOfSkeeches: 0,
        pointsTotal: 0,
        rollsTotal: 0,
        roundsTotal: 0,
        gamesPlayed: 0,
        avgPPG: 0,
        avgPPR: 0,
        avgRPG: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
    this.opponent = this.player2;
    this.isHost = false;  // Human is guest, AI is host in turn calculation logic

    // Guest (player1 = human) goes first
    this.currentPlayer = 0;
    this.isMyTurn = true;  // Human starts first (guest when currentPlayer === 0)

    // Set up game preferences (use human's preferences)
    await this.renderer.loadGamePreferences(this.currentUser.id);

    // Update UI for AI game
    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

    // Expose AI config for tuning (accessible via browser console: game.aiPlayer.config)
    (window as any).game = this;

    // Start pinball light show
    this.renderer.startPinballLightShow();

    // 🥊 SHOW MATCH INTRO ON BOARD instead of modal
    this.renderer.showMatchIntroOnBoard(this.currentUser.userName, this.aiPlayer.userName, 5000);

    // 🌊 TRIGGER GAME START RIPPLE for dramatic effect
    this.renderer.triggerGameStartRipple();

    // Auto-start after intro duration
    setTimeout(() => {
      this.renderer.showBoard();
      this.renderer.setIsMyTurn(true);
      this.renderer.setTurnIndicator(true, this.currentUser.userName, true); // Turn on "YOUR TURN" lights

      // 🌊 GAME START RIPPLE EFFECT - Animate all beads
      this.renderer.triggerGameStartRipple();

      // 🎯 SHOW TURN START MESSAGE after turn indicator
      setTimeout(() => {
        this.triggerTurnStartMessage();
      }, 500);
    }, 3000);
  }

  /**
   * Handle AI move by applying the RollInput to the game state
   * Uses the same velocity conversion logic as human input
   */
  private handleAIMove(rollInput: RollInput) {
    // Apply AI's move using the same conversion logic as human input
    this.physics.tiltX = rollInput.tiltX;

    // Get the same coordinate conversion factors as human input
    const { play: playPx } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
    const { play: playW } = this.world.worldRects();

    // Apply the same world coordinate conversion as human input
    const velW = {
      x: rollInput.velFracPerSec.x * (playW.w / playPx.w),
      y: rollInput.velFracPerSec.y * (playW.w / playPx.w)
    };

    // console.log(`AI HandleMove Debug:`);
    // console.log(`  Input vel: x=${rollInput.velFracPerSec.x}, y=${rollInput.velFracPerSec.y}`);
    // console.log(`  playPx: w=${playPx.w}, h=${playPx.h}`);
    // console.log(`  playW: w=${playW.w}, h=${playW.h}`);
    // console.log(`  Scale factor: ${(playW.w / playPx.w)}`);
    console.log(`  Final world vel: x=${velW.x}, y=${velW.y}`);

    // Set ball state
    this.ball.pos = { x: rollInput.start.x, y: rollInput.start.y };
    this.ball.vel = velW;
    this.ball.spin = rollInput.spin;
    this.ball.rolling = true;
    this.rollDeadline = 0;
  }

  async resetGame() {
    // 🧹 COMPREHENSIVE GAME STATE RESET

    // Reset renderer and UI state first
    this.renderer.reset();

    // 🎯 HIDE ALL OVERLAYS AND MODALS
    this.renderer.hideRetributionOverlay();
    this.renderer.hideSuddenDeathOverlay();
    this.renderer.hideOverlay(); // Hide any open modal

    // 🧹 CLEAR ALL MESSAGE SYSTEMS
    this.renderer.clearPinballMessages();
    if (messageManager) {
      messageManager.clearCurrentMessage();
    }

    // 🎲 RESET CORE GAME STATE
    this.scores = [0, 0];
    this.round = 1;
    this.currentPlayer = 0;
    this.ballsLeft = this.ballsPerTurn;
    this.turnHits = [];
    this.turnHasFailed = false;
    this.isSkeechPossible = false;
    this.skeechSuccess = false;
    this.wildcardHit = null;
    this.phase = 'normal';
    this.rollsThisGame = 0;


    // 🎯 RESET SUDDEN DEATH STATE
    this.suddenDeathScores = [0, 0];
    this.suddenDeathRound = 1;

    // 🎮 RESET PHYSICS AND BALL STATE
    this.pendingBallReset = false;

    // 🌐 RESET MULTIPLAYER STATE
    this.opponentRollResult = null as any;
    this.opponentReady = false;
    this.lastForfeitTime = 0;

    // 🤖 CLEAN UP AI PLAYER
      if (this.aiPlayer) {
        // AI Challenge mode
    }

    // ⚙️ RESET TURN STATE FOR MULTIPLAYER
    if (this.isMultiplayer) {
      // Reset turn flags to initial state
      this.isMyTurn = !this.isHost; // Guest (player 0) starts first
      this.renderer.setIsMyTurn(this.isMyTurn);
    }

    // 🎨 LOAD PREFERENCES FOR SOLO GAMES
    if (!this.isMultiplayer) {
      await this.renderer.loadGamePreferences();
    }

    this.renderer.resize();

    // 🎳 RESET BALL AND PHYSICS
    this.resetBall();
    this.physics.resetTilt();
    this.physics.jitterTilt();
    this.setRollDeadline();

    // 🖥️ UPDATE RENDERER STATE
    this.renderer.round = 1;
    this.renderer.ballsLeft = this.ballsLeft;
    this.renderer.updateHUD(this.currentPlayer, this.getDisplayScores(), this.turnHits, this.isSkeechPossible, this.skeechSuccess, this.wildcardHit, this.player1 || undefined, this.player2 || undefined, this.players);

    // 🎯 SET TURN INDICATORS after reset
    if (this.aiPlayer) {
      // AI Challenge mode - human starts first (currentPlayer = 0)
      this.renderer.setTurnIndicator(true, this.currentUser.userName, true);
    } else if (this.isMultiplayer) {
      // Multiplayer mode - set based on who starts
      const startingPlayerName = this.currentPlayer === 0 ? this.player1?.userName || 'Player 1' : this.player2?.userName || 'Player 2';
      this.renderer.setTurnIndicator(true, startingPlayerName, this.isMyTurn);
    }
    // Solo mode doesn't need turn indicators

  }

  async requestRematch() {
    await this.finishGamePromise;
    if (this.players === 1) {
      // For solo games, just reset the game
      await this.resetGame();
    } else {
      // For multiplayer, reuse the invite logic to send a rematch request
      const opponent = this.currentUser.id === this.player1?.id ? this.player2 : this.player1;
      if (!opponent) {
        console.error("Cannot request rematch, opponent not found.");
        return;
      }

      const from = { userId: this.currentUser?.id, userName: this.currentUser?.userName };
      const to = { userId: opponent.id, userName: opponent.userName };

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
      this.renderer.showOverlay(`Requesting rematch with ${opponent.userName}...`, "❌", () => {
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

  async requestRestart() {
    if (this.isMultiplayer && this.matchControls) {
      // For real multiplayer games, send a restart request to the opponent
      const opponent = this.currentUser.id === this.player1?.id ? this.player2 : this.player1;
      if (!opponent || !this.matchControls?.matchId) {
        console.error("No opponent or match ID found for restart request");
        return;
      }

      this.renderer.showOverlay(`Requesting restart with ${opponent.userName}...`, "❌", () => {
        this.lobbyManager.sendRestartCancel(this.matchControls.matchId, { userId: opponent.id, userName: opponent.userName });
        this.renderer.hideOverlay();
      });

      await this.lobbyManager.sendRestartRequest(this.matchControls.matchId, { userId: opponent.id, userName: opponent.userName });
    } else {
      // In a solo or AI game, just reset directly
      if (this.aiPlayer) {
        this.aiPlayer.cancelTurn();
      }
      await this.resetGame();
    }
  }

  async returnToLobby() {
    // Hide any active overlays
    this.renderer.hideRetributionOverlay();
    this.renderer.hideSuddenDeathOverlay();

    if (this.isMultiplayer) {
      // Close the match room first
      if (this.matchControls) {
        await this.matchControls.close();
        this.matchControls = null;
      }

      // Update mode to waiting and reset multiplayer state
      await this.lobbyManager.updateMode('waiting');
      this.isMultiplayer = false;
      this.players = 1;
    }
    //this.renderer.hideLobby();
    this.renderer.showLobby(this.lobbyManager.getList());

    // Refresh the active games list
    if (this.lobbyController) {
      await this.lobbyController.enterLobby(this.currentUser);
    }
  }

  async requestQuit() {
    if (this.isMultiplayer) {
      // Show forfeit confirmation for multiplayer games
      this.renderer.showQuitGameConfirmation(
        async () => {
          // User confirmed quit - send forfeit notification to opponent
          const opponent = this.currentUser.id === this.player1?.id ? this.player2 : this.player1;
          if (opponent && this.matchControls?.matchId) {
            // Send forfeit notification to opponent via lobby channel
            await this.lobbyManager.sendPlayerForfeit(this.matchControls.matchId, { userId: opponent.id, userName: opponent.userName });

            // Also send a message on the match channel to ensure opponent's match room handles it
            this.matchControls.sendMatchMessage({
              kind: 'player_forfeit_match',
              userId: this.currentUser.id,
              userName: this.currentUser.userName
            });

            // Forfeit the game in the database
            await this.repo.forfeitGame(this.matchControls.matchId);
          }

          // Return to lobby
          await this.returnToLobby();
        }
      );
    } else {
      // For solo games, quit immediately without confirmation
      await this.returnToLobby();
    }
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

    // 🎯 Start pinball-style ball rolling animation if we have balls left to show
    if (this.ballsLeft > 0) {
      // 🚨 CRITICAL: Update renderer ballsLeft BEFORE starting animation so it calculates correct start position
      this.renderer.setBallsLeft(this.ballsLeft);

      // Convert world coordinates to screen coordinates for the animation target
      const { play: playPx } = this.board.rects(this.renderer.canvas, this.renderer.dpr);
      const screenPos = this.world.worldToScreen(this.ball.pos, playPx, WP);
      this.renderer.startBallRollingAnimation(screenPos);

      // Update display to show one fewer ball while one is rolling to launch position
      this.renderer.setBallsLeft(Math.max(0, this.ballsLeft - 1));
    }
  }


  setRollDeadline() { 
    if (!ROLL_TIMER_ENABLED) return;
    this.lastRemainSec = -1; 
    this.rollDeadline = performance.now() + this.rollTimeoutMs; 
  }

  prefix() { return `${this.currentUser ? this.currentUser.userName + ': ' : ''}`; }

  // 🎯 UNIFIED MESSAGE SYSTEM TRIGGERS
  private triggerTurnStartMessage() {
    if (this.currentUser) {
      const gameState = {
        consecutiveDitches: 0, // TODO: Track actual consecutive ditches
        isTurnStart: true
      };
      const messageData = messageManager.getMessageWithPriority(this.currentUser, gameState);
      if (messageData) {
        this.renderer.showPositionedMessage(messageData.text, messageData.message);
      }
    }
  }

  private triggerVelocityMessage(velocityY: number) {
    if (this.currentUser) {
      const gameState = {
        consecutiveDitches: 0, // TODO: Track actual consecutive ditches
        lastVelocityY: velocityY
      };
      const messageData = messageManager.getMessageWithPriority(this.currentUser, gameState);
      if (messageData) {
        this.renderer.showPositionedMessage(messageData.text, messageData.message);
      }
    }
  }

  private triggerScoreMessage(score: number) {
    if (this.currentUser) {
      const gameState = {
        consecutiveDitches: 0, // TODO: Track actual consecutive ditches
        lastScore: score
      };
      const messageData = messageManager.getMessageWithPriority(this.currentUser, gameState);
      if (messageData) {
        this.renderer.showPositionedMessage(messageData.text, messageData.message);
      }
    }
  }

  private triggerRetributionFailedMessage() {
    if (this.currentUser) {
      const gameState = {
        consecutiveDitches: 0,
        retributionFailed: true
      };
      const messageData = messageManager.getMessageWithPriority(this.currentUser, gameState);
      if (messageData) {
        this.renderer.showPositionedMessage(messageData.text, messageData.message);
      }
    }
  }

  private triggerRandomMessage() {
    if (this.currentUser) {
      const gameState = {
        consecutiveDitches: 0 // Basic state for random messages
      };
      const messageData = messageManager.getMessageWithPriority(this.currentUser, gameState);
      if (messageData) {
        this.renderer.showPositionedMessage(messageData.text, messageData.message);
      }
    }
  }
  
}

const sk = new Skeech();
sk.init();