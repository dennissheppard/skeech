// Renderer.ts
import type { BoardModel } from './BoardModel';
import { IUser } from './IUser';
import { PresenceMeta } from './LobbyManager';
import { Vec, len, clamp, add, mul, applyFriction, estimateSpin } from './PhysicsEngine';
import { WorldSpace } from './WorldSpace';
import { RendererTemplates } from './RendererTemplates';
import { ProfileManager, ProfileHandlers } from './ProfileManager';
import { BoardLighting } from './BoardLighting';
import { messageManager, GameState } from './messageManager';
import { LEDScoreBar, LEDScoreBarConfig } from './LEDScoreBar';
import './Renderer.css';
import './widgets/Widgets.css';
import { WidgetManager } from './widgets/WidgetManager';
import { sidePanelConfig } from './widgets/widgetConfig';
export type BallView = { pos:{x:number;y:number}; r:number };


export type RendererHandlers = {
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
  showUserProfile?: (userId: string, userName: string) => Promise<void>;
  setRollDeadline?: () => void;
  // timer lifecycle
  startTimer?: () => void;   // start countdown for the current ball
  pauseTimer?: () => void;   // pause during modals
  resumeTimer?: () => void;  // resume when modal closes
  // Lobby actions
  lobbyInvite?: (user: PresenceMeta) => void;  // when Invite clicked with a selected user
  lobbySolo?: () => void;                      // when Solo Game is chosen
  lobbyFindMatch?: () => void;                 // when Find Match is clicked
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
  public profileManager!: ProfileManager;
  private opponentHasQuit = false;
  private isIntroActive = false;
  public gameState: GameState | null = null;
  public stats: IUser | null = null;
  private leftWidgetManager?: WidgetManager;
  private rightWidgetManager?: WidgetManager;

  public reset() {
    this.opponentHasQuit = false;
  }

  ovHTML: string = RendererTemplates.overlay;

  private handlers: RendererHandlers = {};
  setHandlers(h: RendererHandlers) {
    this.handlers = h;

    // Initialize ProfileManager with handlers
    this.profileManager = new ProfileManager({
      getUserPreferences: this.handlers.getUserPreferences,
      updateUserPreferences: this.handlers.updateUserPreferences,
      getUserData: this.handlers.getUserData,
      updateCurrentUser: async (userData: Partial<IUser>) => {
        if (this.currentUser && this.handlers.updateUserData) {
          await this.handlers.updateUserData(this.currentUser.id, userData);
          // Update local user object
          this.currentUser = { ...this.currentUser, ...userData };
          this.profileManager.setCurrentUser(this.currentUser);
          // Notify the main app that username changed
          if (userData.userName) {
            this.handlers.onUsernameChanged?.(userData.userName);
          }
        }
      }
    });

    // Set the current user in ProfileManager
    this.profileManager.setCurrentUser(this.currentUser);
  }

  setIsMyTurn(isMyTurn: boolean) { this.isMyTurn = isMyTurn; }

  setCurrentUser(user: IUser | null) {
    this.currentUser = user;
    if (this.profileManager) {
      this.profileManager.setCurrentUser(user);
    }
  }

  public setGameState(gameState: GameState) {
    this.gameState = gameState;
  }

  public setStats(stats: IUser) {
    this.stats = stats;
  }
  
  private floaters: Array<{x:number;y:number;pts:number;born:number;dur:number}> = [];
  private gradientCache: { [color: string]: string[] } = {};
  private boardLighting: BoardLighting = new BoardLighting();
  private player1LEDBar?: LEDScoreBar;
  private player2LEDBar?: LEDScoreBar;

  private generateBallGradient(baseColor: string): string[] {
    if (this.gradientCache[baseColor]) {
      return this.gradientCache[baseColor];
    }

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
    const gradient = [
      createColor(120, 120, 120), // Bright highlight (stop 0.0)
      createColor(60, 60, 60),    // Light reflection (stop 0.2)
      baseColor,                  // Base color (stop 0.55)
      createColor(-40, -40, -40), // Shadow (stop 0.85)
      createColor(-80, -80, -80)  // Deep shadow (stop 1.0)
    ];

    this.gradientCache[baseColor] = gradient;
    return gradient;
  }


  private addFloater(x:number, y:number, pts:number) {
    if (pts <= 0) return; // Don't show floaters for 0 or negative points

    if (pts === 5) {
      console.log(`🎯 5-HOLE DEBUG - addFloater called:`, {
        x, y, pts,
        floaterCount: this.floaters.length,
        duration: pts===5 ? 900 : 650,
        timestamp: performance.now()
      });
    }

    this.floaters.push({ x, y, pts, born: performance.now(), dur: pts===5 ? 900 : 650 });

    if (pts === 5) {
      console.log(`🎯 5-HOLE DEBUG - Floater added. Total floaters:`, this.floaters.length);
    }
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
    this.initializeLEDScoreBars();
  }

  private initializeLEDScoreBars() {
    if (!this.canvas) return;

    const { frame, moat, slab } = this.board.rects(this.canvas, this.dpr);

    // Score bar dimensions
    const barWidth = 18; // Wider to accommodate larger beads
    const barHeight = 330; // Taller for better bead spacing
    const beadSize = 8; // Larger beads like metro map
    const maxScore = 21; // Maximum possible score in skeech

    // Position lower on the board (center + half bar height down)
    const boardCenterY = slab.y + slab.h / 2;
    const barY = boardCenterY;// + (barHeight / 4); // Bottom of bar at center, so bar extends down

    // Player 1 score bar (left side of board)
    const player1Config: LEDScoreBarConfig = {
      x: slab.x - 15, // Inside the left edge of the board
      y: barY,
      width: barWidth,
      height: barHeight,
      maxScore: maxScore,
      beadSize: beadSize
    };

    // Player 2 score bar (right side of board)
    const player2Config: LEDScoreBarConfig = {
      x: slab.x + slab.w - barWidth + 15, // Inside the right edge of the board
      y: barY,
      width: barWidth,
      height: barHeight,
      maxScore: maxScore,
      beadSize: beadSize
    };

    this.player1LEDBar = new LEDScoreBar(player1Config);
    this.player2LEDBar = new LEDScoreBar(player2Config);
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
      ctx.fillText("+ "+f.pts, f.x, f.y + dy);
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

    // Draw perimeter chaser lights for pinball effect
    this.boardLighting.drawPerimeterChaser(ctx, moat);

    // Draw pinball messages (text with glow effects)
    this.boardLighting.drawMessages(ctx, moat);

    // Draw turn indicators ("YOUR" and "TURN" in corners)
    this.boardLighting.drawTurnIndicators(ctx, moat);

    // Draw balls left display in lower left corner
    this.boardLighting.drawBallsLeft(ctx, { x: moat.x, y: moat.y, width: moat.w, height: moat.h });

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
    this.boardLighting.drawChevronWithLighting(ctx, slab, yg.y1 + ch.one.gap, ch.one.leftEdge, ch.one.rightEdge, ch.one.apexDepth, 1);
    this.boardLighting.drawChevronWithLighting(ctx, slab, yg.y3 + ch.three.gap, ch.three.leftEdge, ch.three.rightEdge, ch.three.apexDepth, 3);
    this.boardLighting.drawChevronWithLighting(ctx, slab, yg.y5 + ch.five.gap, ch.five.leftEdge, ch.five.rightEdge, ch.five.apexDepth, 5);

    ctx.font = 'bold 20px system-ui, -apple-system, Segoe UI, Roboto'; ctx.textAlign = 'center';
    ctx.fillText('1', slab.x + slab.w * 0.50, slab.y + yg.y1 * slab.h * 1.25);
    ctx.fillText('3', slab.x + slab.w * 0.50, slab.y + yg.y3 * slab.h * 1.22);
    ctx.fillText('5', slab.x + slab.w * 0.50, slab.y + yg.y5 * slab.h * 0.35);

    const holes = this.board.holesAbs(slab);
    for (const h of holes) {
      this.boardLighting.drawHoleWithLighting(ctx, h.cx, h.cy, h.r, h.pts);
    }

    ctx.strokeStyle = '#f2ede5'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(play.x + play.w * 0.08, play.y + play.h - 18); ctx.lineTo(play.x + play.w * 0.92, play.y + play.h - 18); ctx.stroke();

    // Draw LED score bars (always show both) - before ball so ball appears on top
    if (this.player1LEDBar) {
      this.player1LEDBar.draw(ctx);
    }
    if (this.player2LEDBar) {
      this.player2LEDBar.draw(ctx);
    }

    // Only draw the game ball if rolling animation is not active (to prevent double ball illusion)
    if (!this.boardLighting.isRollingAnimationActive()) {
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
    }

    this.drawFloaters(ctx, performance.now());
  }

  public notifyScored(cx:number, cy:number, pts:number) {
    if (pts === 5) {
      console.log(`🎯 5-HOLE DEBUG - notifyScored called:`, {
        cx, cy, pts,
        isValidCoords: !isNaN(cx) && !isNaN(cy),
        canvasSize: { w: this.canvas.width, h: this.canvas.height }
      });
    }
    this.addFloater(cx, cy, pts);
  }

  // Board lighting control methods
  public setHoleLighting(points: number, intensity: number = 0, effect: 'glow' | 'pulse' | 'rainbow' = 'glow') {
    this.boardLighting.setHoleLighting(points, intensity, effect);
  }

  public setZoneLighting(points: number, intensity: number = 0, effect: 'glow' | 'pulse' | 'rainbow' = 'glow') {
    this.boardLighting.setZoneLighting(points, intensity, effect);
  }

  public clearBoardLighting() {
    this.boardLighting.clearAll();
  }

  public startPinballLightShow() {
    this.boardLighting.startPinballShow();
  }

  public stopPinballLightShow() {
    this.boardLighting.stopPinballShow();
  }

  public isPinballShowActive(): boolean {
    return this.boardLighting.isShowActive();
  }

  /**
   * 💬 SHOW PINBALL MESSAGE - Display glowing text on the board
   *
   * USAGE EXAMPLES:
   * - showPinballMessage("SLOW DOWN", 0.5, 0.3, { color: 'red', effect: 'pulse' })
   * - showPinballMessage("YOUR TURN", 0.5, 0.7, { color: 'amber', fontSize: 32 })
   * - showPinballMessage("NICE SHOT!", 0.5, 0.5, { color: 'green', effect: 'fade' })
   */
  public showPinballMessage(text: string, x: number, y: number, options?: {
    duration?: number;
    fontSize?: number;
    color?: string;
    effect?: 'glow' | 'pulse' | 'fade';
    intensity?: number;
  }) {
    this.boardLighting.showMessage(text, x, y, options);
  }

  public clearPinballMessages() {
    this.boardLighting.clearMessages();
  }

  /**
   * 🌊 TRIGGER SCORING BEAD RIPPLE EFFECT
   */
  public triggerScoringRipple() {
    if (this.player1LEDBar) {
      this.player1LEDBar.triggerRipple();
    }
    if (this.player2LEDBar) {
      this.player2LEDBar.triggerRipple();
    }
  }

  /**
   * 🌊 TRIGGER GAME START RIPPLE EFFECT - Animates all beads lighting up
   */
  public triggerGameStartRipple() {
    if (this.player1LEDBar) {
      this.player1LEDBar.triggerGameStartRipple();
    }
    if (this.player2LEDBar) {
      this.player2LEDBar.triggerGameStartRipple();
    }
  }

  /**
   * 🎯 TURN INDICATOR CONTROL
   */
  public setTurnIndicator(active: boolean) {
    this.boardLighting.setTurnIndicator(active);
  }

  /**
   * 🥊 SHOW MATCH INTRODUCTION ON BOARD
   */
  public showMatchIntroOnBoard(player1Name: string, aiName: string, duration: number = 4000) {
    this.isIntroActive = true;
    this.boardLighting.showMatchIntro(player1Name, aiName, duration);
    setTimeout(() => {
        this.isIntroActive = false;
    }, duration);
  }


  /**
   * ⚔️ SHOW RETRIBUTION MESSAGE ON BOARD
   */
  public showRetributionOnBoard(playerName: string, duration?: number) {
    this.boardLighting.showRetributionMessage(playerName, duration);
  }

  /**
   * ⚡ SHOW SUDDEN DEATH MESSAGE ON BOARD
   */
  public showSuddenDeathOnBoard(roundNumber: number, playerName: string, duration?: number) {
    this.boardLighting.showSuddenDeathMessage(roundNumber, playerName, duration);
  }

  /**
   * 💥 SHOW BUST MESSAGE ON BOARD
   */
  public showBustOnBoard(playerName: string, bustTo: number, duration?: number) {
    this.boardLighting.showBustMessage(playerName, bustTo, duration);
  }

  /**
   * 🏆 SHOW GAME OVER MESSAGE ON BOARD
   */
  public showGameOverOnBoard(isWinner: boolean, winnerName: string, loserName?: string, winnerScore?: number, loserScore?: number, isMultiplayer = false) {
    this.boardLighting.showGameOverMessage(isWinner, winnerName, loserName, winnerScore, loserScore, isMultiplayer);
  }

  /**
   * ⚽ SET BALLS LEFT DISPLAY COUNT
   */
  public setBallsLeft(count: number) {
    this.boardLighting.setBallsLeft(count);
    // Also update the display color to match the current ball color
    this.boardLighting.setBallsLeftColor(this.ballColor);
  }

  /**
   * 📩 SHOW ANIMATED MESSAGE - Public access to board lighting messages
   */
  public showAnimatedMessage(message: string) {
    this.boardLighting.showAnimatedMessage(message);
  }

  /**
   * 🎯 SHOW POSITIONED MESSAGE - Public access to positioned message system
   */
  public showPositionedMessage(text: string, messageData: any) {
    this.boardLighting.showPositionedMessage(text, messageData);
  }


  /**
   * 🎯 START BALL ROLLING ANIMATION
   */
  public startBallRollingAnimation(targetScreenPos?: { x: number, y: number }) {
    const { frame, moat } = this.board.rects(this.canvas, this.dpr);
    this.boardLighting.startBallRollingAnimation(
      { x: moat.x, y: moat.y, width: moat.w, height: moat.h },
      this.ballColor,
      targetScreenPos
    );
  }

  // LED Score Bar control methods
  public updateLEDScores(player1Score: number, player2Score?: number) {
    if (this.player1LEDBar) {
      this.player1LEDBar.setScore(player1Score);
    }
    if (this.player2LEDBar && player2Score !== undefined) {
      this.player2LEDBar.setScore(player2Score);
    }
  }


  private updateBoardLighting(isSkeechPossible: boolean, turnHits: number[], wildcardHit: number | null) {
    // Clear all lighting first
    this.clearBoardLighting();

    // Only show lighting during skeech possibilities
    if (isSkeechPossible && turnHits.length > 0) {
      const uniqueHits = Array.from(new Set(turnHits)); // Get unique hit values
      const neededHoles = [1, 3, 5].filter(value => !uniqueHits.includes(value));

      // Check special cases for rainbow effects
      const onlyNeedWildcard = uniqueHits.length === 3 && wildcardHit === null;
      const onlyNeedOneType = neededHoles.length === 1; // Only need 1s, 3s, or 5s

      if (onlyNeedWildcard) {
        // Marquee effect - cycle through hit holes with rainbow
        uniqueHits.forEach(hitValue => {
          this.setHoleLighting(hitValue, 0.9, 'rainbow');
          this.setZoneLighting(hitValue, 0.7, 'rainbow');
        });
      } else if (onlyNeedOneType) {
        // Rainbow effect for the single type we still need
        const neededType = neededHoles[0];
        this.setHoleLighting(neededType, 0.6, 'rainbow');
        this.setZoneLighting(neededType, 0.4, 'rainbow');

        // Progressive lighting for hit holes based on number of unique hits
        const progressiveIntensity = uniqueHits.length === 1 ? 0.33 : 0.66; // 33% for 1 hit, 66% for 2 hits
        uniqueHits.forEach(hitValue => {
          this.setHoleLighting(hitValue, progressiveIntensity, 'glow');
          this.setZoneLighting(hitValue, progressiveIntensity * 0.75, 'glow');
        });

        // Double hits get full brightness and fill
        if (wildcardHit !== null) {
          this.setHoleLighting(wildcardHit, 1.0, 'glow');
          this.setZoneLighting(wildcardHit, 0.8, 'glow');
        }
      } else {
        // Normal skeech lighting with progressive intensity
        const progressiveIntensity = uniqueHits.length === 1 ? 0.33 : uniqueHits.length === 2 ? 0.66 : 1.0;

        // Light up holes that have been hit during this turn
        uniqueHits.forEach(hitValue => {
          this.setHoleLighting(hitValue, progressiveIntensity, 'glow');
          this.setZoneLighting(hitValue, progressiveIntensity * 0.75, 'glow');
        });

        // Double hits get full brightness and fill
        if (wildcardHit !== null) {
          this.setHoleLighting(wildcardHit, 1.0, 'glow');
          this.setZoneLighting(wildcardHit, 0.8, 'glow');
        }

        // Light up remaining holes needed for skeech with pulse effect
        neededHoles.forEach(value => {
          this.setHoleLighting(value, 0.4, 'pulse');
        });
      }
    }
  }


  buildDOM() {
    // CSS is now imported from Renderer.css
    // Legacy style injection removed

    // Overlay (unchanged)
    this.overlay = document.createElement("div");
    this.overlay.style.cssText = "position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,0.6);z-index:1000";
    this.overlay.innerHTML = this.ovHTML;
    document.body.appendChild(this.overlay);
    //   this.handlers.resetGame?.();

    // --- Lobby Overlay (board is hidden when this is shown) ---
    this.lobbyRoot = document.createElement('div');
    this.lobbyRoot.id = 'skeech-lobby';
    this.lobbyRoot.innerHTML = RendererTemplates.lobby();
    document.body.appendChild(this.lobbyRoot);

    // --- Profile Modal is now handled by ProfileManager ---

    this.lobbyListEl = this.lobbyRoot.querySelector<HTMLDivElement>('#lobbyList')!;
    this.lobbyInviteBtn = this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbyChallenge')!;
    this.lobbySoloBtn = this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbySolo')!;

    // Find Match button
    const findMatchBtn = this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbyFindMatch')!;

    this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbyProfile')!.onclick = () => this.profileManager.showProfileModal();
    this.lobbyRoot.querySelector<HTMLButtonElement>('#lobbyLogout')!.onclick = () => {
      this.handlers.forgetUserLocal?.();
      window.location.reload();
    };
    this.lobbySoloBtn.onclick = () => this.handlers.lobbySolo?.();

    findMatchBtn.onclick = () => {
      this.handlers.lobbyFindMatch?.();
    };    
  }

  private touchedThisBall = false;

  // private createTopBar(): HTMLDivElement {
  //   const topBar = document.createElement("div");
  //   topBar.id = "skeech-topbar";

  //   // Left section (round info)
  //   const leftSection = document.createElement("div");
  //   leftSection.className = "topbar-section";
    
  //   const roundInfo = document.createElement("div");
  //   roundInfo.className = "topbar-info";
  //   roundInfo.id = "topbar-round";
  //   roundInfo.textContent = `Round ${this.round}`;
  //   leftSection.appendChild(roundInfo);

  //   // Center section (ball count with dots)  
  //   const centerSection = document.createElement("div");
  //   centerSection.className = "topbar-section";
    
  //   const ballsLabel = document.createElement("span");
  //   ballsLabel.className = "topbar-info";
  //   ballsLabel.textContent = "Balls:";
    
  //   const ballsContainer = document.createElement("div");
  //   ballsContainer.className = "topbar-balls";
  //   ballsContainer.id = "topbar-balls";
  //   this.updateBallDots(ballsContainer);
    
  //   centerSection.appendChild(ballsLabel);
  //   centerSection.appendChild(ballsContainer);

  //   const gameStatus = document.createElement("div");
  //   gameStatus.id = "game-status-indicator";
  //   gameStatus.className = "topbar-info";
  //   gameStatus.style.marginLeft = "10px";
  //   centerSection.appendChild(gameStatus);

  //   // Right section (menu)
  //   const rightSection = document.createElement("div");
  //   rightSection.className = "topbar-section";
  //   rightSection.style.position = "relative";
    
  //   const menuBtn = document.createElement("button");
  //   menuBtn.className = "topbar-menu-btn";
  //   menuBtn.textContent = "Menu";
  //   menuBtn.onclick = () => this.toggleMenu('top-menu-dropdown');
    
  //   const menuDropdown = document.createElement("div");
  //   menuDropdown.className = "menu-dropdown";
  //   menuDropdown.id = "top-menu-dropdown";
    
  //   // Menu items
  //   const menuItems = [
  //     { label: "Back to Lobby", handler: () => { this.handlers.returnToLobby?.(); this.hideMenu('top-menu-dropdown'); } },
  //     { label: "Restart Game", handler: () => { this.handlers.requestRestart?.(); this.hideMenu('top-menu-dropdown'); } },
  //     { label: "Quit Game", handler: () => { this.handlers.requestQuit?.(); this.hideMenu('top-menu-dropdown'); } },
  //     { label: "Logout", handler: () => { this.handlers.forgetUserLocal?.(); window.location.reload(); } }
  //   ];
    
  //   menuItems.forEach((item, index) => {
  //     const menuItem = document.createElement("button");
  //     menuItem.className = "menu-item";
  //     menuItem.textContent = item.label;
  //     menuItem.onclick = item.handler;
  //     menuDropdown.appendChild(menuItem);
  //   });
    
  //   rightSection.appendChild(menuBtn);
  //   rightSection.appendChild(menuDropdown);

  //   topBar.appendChild(leftSection);
  //   topBar.appendChild(centerSection);  
  //   topBar.appendChild(rightSection);

  //   return topBar;
  
  // }

  private createBottomBar(): HTMLDivElement {
    const bottomBar = document.createElement("div");
    bottomBar.id = "skeech-bottombar";

    // Center section (ball count with dots)
    const centerSection = document.createElement("div");
    centerSection.className = "topbar-section";

    const ballsLabel = document.createElement("span");
    ballsLabel.className = "topbar-info";
    ballsLabel.textContent = "Balls:";

    const ballsContainer = document.createElement("div");
    ballsContainer.className = "topbar-balls";
    ballsContainer.id = "bottombar-balls";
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
    menuBtn.onclick = () => this.toggleMenu('bottom-menu-dropdown');

    const menuDropdown = document.createElement("div");
    menuDropdown.className = "menu-dropdown";
    menuDropdown.id = "bottom-menu-dropdown";

    const menuItems = [
      { label: "Back to Lobby", handler: () => { this.hideMenu('bottom-menu-dropdown'); this.handlers.returnToLobby?.(); } },
      { label: "Restart", handler: () => { this.hideMenu('bottom-menu-dropdown'); this.handlers.requestRestart?.(); } },
      { label: "Quit", handler: () => { this.hideMenu('bottom-menu-dropdown'); this.handlers.requestQuit?.(); } }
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

    // Empty left section for spacing
    const leftSpacer = document.createElement("div");
    leftSpacer.className = "topbar-section";

    bottomBar.appendChild(leftSpacer);
    bottomBar.appendChild(centerSection);
    bottomBar.appendChild(rightSection);

    return bottomBar;
  }

  private toggleMenu(menuId: string) {
    const dropdown = document.getElementById(menuId);
    if (dropdown) {
      dropdown.classList.toggle("visible");
    }
  }

  private hideMenu(menuId: string) {
    const dropdown = document.getElementById(menuId);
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
        this.profileManager.showUserProfile(playerId, playerName);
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

  public updateGameStatus(status: string) {
    const statusIndicator = document.getElementById("game-status-indicator");
    if (statusIndicator) {
      statusIndicator.textContent = status;
    }
  }

  private createSkeechTracker(playerIndex: number): HTMLDivElement {
    const trackerContainer = document.createElement("div");
    trackerContainer.id = `skeech-tracker-card-${playerIndex}`;
    trackerContainer.className = "skeech-tracker-card hidden"; // Initially hidden via CSS

    trackerContainer.innerHTML = RendererTemplates.skeechTracker();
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
    this.leftWidgetManager?.cleanup();
    this.rightWidgetManager?.cleanup();

    const root = document.createElement("div");
    root.id = "skeech-root";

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
    frame.style.position = "relative"; // Allow absolute positioning for overlay
    this.canvas = document.createElement("canvas");
    this.canvas.style.touchAction = "none";
    this.canvas.style.display = "block";
    frame.appendChild(this.canvas);

    // Add RETRIBUTION overlay
    const retributionOverlay = document.createElement("div");
    retributionOverlay.className = "retribution-overlay";
    retributionOverlay.id = "retribution-overlay";
    const retributionText = document.createElement("div");
    retributionText.className = "retribution-text";
    retributionText.textContent = "🔪";
    retributionOverlay.appendChild(retributionText);
    retributionOverlay.appendChild(retributionText);
    retributionOverlay.appendChild(retributionText);
    frame.appendChild(retributionOverlay);

    // Add SUDDEN DEATH overlay
    const suddenDeathOverlay = document.createElement("div");
    suddenDeathOverlay.className = "sudden-death-overlay";
    suddenDeathOverlay.id = "sudden-death-overlay";
    const suddenDeathSkull = document.createElement("div");
    suddenDeathSkull.className = "sudden-death-skull";
    suddenDeathSkull.textContent = "💀";
    suddenDeathOverlay.appendChild(suddenDeathSkull);
    frame.appendChild(suddenDeathOverlay);

    centerCol.appendChild(frame);

    // --- Player cards for side panels ---
    const leftPlayerCard = this.createPlayerCard("", "", 0);
    leftPanel.appendChild(leftPlayerCard);

    const leftWidgetArea = document.createElement("div");
    leftWidgetArea.style.minHeight = "0";
    leftPanel.appendChild(leftWidgetArea);
    
    // const leftAbacus = this.createAbacusSection("Player 1");
    // leftPanel.appendChild(leftAbacus);

    // const leftSkeechTracker = this.createSkeechTracker(0);
    // leftPanel.appendChild(leftSkeechTracker);

    // Next Ball button
    const nextBallButton = document.createElement("button");
    nextBallButton.textContent = "Next Ball";
    nextBallButton.className = "next-ball-btn";
    nextBallButton.onclick = () => this.handlers.nextBall?.();
    leftPanel.appendChild(nextBallButton);
    
    const rightPlayerCard = this.createPlayerCard("", "", 1);
    rightPanel.appendChild(rightPlayerCard);

    const rightWidgetArea = document.createElement("div");
    rightWidgetArea.style.minHeight = "0";
    rightPanel.appendChild(rightWidgetArea);

    // Menu button (offset color from Next Ball button) - positioned at bottom right
    const menuButton = document.createElement("button");
    menuButton.textContent = "Menu";
    menuButton.className = "menu-btn";
    menuButton.style.marginTop = "auto"; // Push to bottom like Next Ball button
    menuButton.onclick = () => this.toggleMenu('game-menu-dropdown');
    rightPanel.appendChild(menuButton);

    // Menu dropdown for the new menu button
    const menuDropdown = document.createElement("div");
    menuDropdown.className = "menu-dropdown";
    menuDropdown.id = "game-menu-dropdown";

    const menuItems = [
      { label: "Back to Lobby", handler: () => { this.hideMenu('game-menu-dropdown'); this.handlers.returnToLobby?.(); } },
      { label: "Restart", handler: () => { this.hideMenu('game-menu-dropdown'); this.handlers.requestRestart?.(); } },
      { label: "Quit", handler: () => { this.hideMenu('game-menu-dropdown'); this.handlers.requestQuit?.(); } }
    ];

    menuItems.forEach((item, index) => {
      const menuItem = document.createElement("button");
      menuItem.className = "menu-item";
      menuItem.textContent = item.label;
      menuItem.onclick = item.handler;
      menuDropdown.appendChild(menuItem);
    });

    rightPanel.appendChild(menuDropdown);
    
    // const rightAbacus = this.createAbacusSection("Player 2");
    // rightPanel.appendChild(rightAbacus);

    // const rightSkeechTracker = this.createSkeechTracker(1);
    // rightPanel.appendChild(rightSkeechTracker);

    // Mount panels (bottom bar removed)
    root.appendChild(leftPanel);
    root.appendChild(centerCol);
    root.appendChild(rightPanel);

    // Remove only the existing game root if it exists, preserve other elements like profile modal
    const existingRoot = document.getElementById('skeech-root');
    if (existingRoot) {
      existingRoot.remove();
    }
    document.body.appendChild(root);

    this.leftWidgetManager = new WidgetManager(sidePanelConfig.leftPanel, leftWidgetArea);
    this.rightWidgetManager = new WidgetManager(sidePanelConfig.rightPanel, rightWidgetArea);

    // Profile modal is now handled by ProfileManager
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

      if (this.stats && this.gameState && this.currentUser) {
        // Message logic moved to handleUp
      }

      this.draw(this.ctx, this.dpr, this.canvas, this.ball);
      this.raf = requestAnimationFrame(step); 
    };
    this.raf = requestAnimationFrame(step);

    // Close game menu when clicking outside
    document.addEventListener('click', (e) => {
      const dropdown = document.getElementById("game-menu-dropdown");
      const menuBtn = e.target as HTMLElement;
      if (dropdown && dropdown.classList.contains('visible') && !dropdown.contains(menuBtn) && !menuBtn.classList.contains('menu-btn')) {
        this.hideMenu('game-menu-dropdown');
      }
    });

    //this.selfTest();
  }

  private handleDown(e: PointerEvent) {
    if (!this.isMyTurn) return;

    // Stop pinball light show when player starts rolling
    if (this.isPinballShowActive()) {
      this.stopPinballLightShow();
    }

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

    // Get and show a message at the end of a roll
    if (this.stats && this.gameState && this.currentUser && !this.isIntroActive) {
        if (this.boardLighting.isMessageQueueEmpty()) {
            if (Math.random() < 0.25) { // 25% chance per roll
                const message = messageManager.getMessage(this.currentUser, this.gameState);
                if (message) {
                    this.boardLighting.showAnimatedMessage(message);
                }
            }
        }
    }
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

        // Reset lights and wildcard border
        trackerCard.querySelectorAll('.lit').forEach(el => el.classList.remove('lit'));
        trackerCard.querySelectorAll('.wildcard').forEach(el => el.classList.remove('wildcard'));
    }
  }

  updateHUD(currentPlayer: number, scores: number[], turnHits: number[], isSkeechPossible: boolean, isSkeechSuccess: boolean, wildcardHit: number | null, p1Name?: string, p2Name?: string, playerCount?: number, p1UserId?: string, p2UserId?: string) {
    // Update board lighting based on skeech status
    this.updateBoardLighting(isSkeechPossible, turnHits, wildcardHit);

    // Update LED score bars
    if (scores.length > 0) {
      this.updateLEDScores(scores[0], scores[1]);
    }

    // Update top bar round info
    const roundInfo = document.getElementById("topbar-round");
    if (roundInfo) {
      roundInfo.textContent = `Round ${this.round}`;
    }

    // Bottom bar balls display removed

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
        // Hide skeech tracker since we now have board lighting
        const shouldBeVisible = false;


        const isCurrentlyVisible = trackerCard.classList.contains('visible');

        if (shouldBeVisible) {
            trackerCard.classList.remove('hidden', 'hiding');
            trackerCard.classList.add('visible');

            const hits = turnHits;
            const allHoles = trackerCard.querySelectorAll('.skeech-tracker-hole');
            const tracker = trackerCard.querySelector('.skeech-tracker');

            // Count total lit holes (including wildcard if present)
            const requiredHits = [1, 3, 5].filter(val => hits.includes(val));
            const totalLit = requiredHits.length + (wildcardHit ? 1 : 0);

            // Clear all previous classes
            allHoles.forEach(hole => {
                hole.classList.remove('lit', 'dim', 'bright', 'blazing', 'next-up', 'wildcard');
            });
            tracker?.classList.remove('jackpot-ready');

            // Apply progressive lighting - all lit holes have same brightness based on total progress
            let brightnessLevel = 'dim';
            if (totalLit >= 2) brightnessLevel = 'bright';
            if (totalLit >= 3) brightnessLevel = 'blazing';

            // Light up ALL holes of the same type when that value is hit (crossing off the requirement)
            [1, 3, 5].forEach(val => {
                const holesOfType = trackerCard.querySelectorAll(`.hole-${val}`);
                const wasHit = hits.includes(val);

                // If this hole value was hit, light up ALL holes of this type
                if (wasHit) {
                    holesOfType.forEach(hole => {
                        hole.classList.add('lit', brightnessLevel);
                    });
                }
            });

            // Apply wildcard rainbow border to double-hit holes
            if (wildcardHit !== null) {
                const wildcardHoles = trackerCard.querySelectorAll(`.hole-${wildcardHit}`);
                const hitCount = hits.filter(hit => hit === wildcardHit).length;

                // Apply wildcard border to the second occurrence of the double-hit hole
                if (hitCount >= 2 && wildcardHoles.length >= 2) {
                    wildcardHoles[1].classList.add('wildcard');
                }
            }

            // Only show spinning borders when 3 holes are lit (waiting for the 4th)
            if (totalLit === 3) {
                // Add jackpot-ready state for anticipation
                tracker?.classList.add('jackpot-ready');

                // Find which holes are still unlit and give them the spinning border
                [1, 3, 5].forEach(val => {
                    if (!hits.includes(val)) {
                        const holesOfType = trackerCard.querySelectorAll(`.hole-${val}`);
                        holesOfType.forEach(hole => {
                            if (!hole.classList.contains('lit')) {
                                hole.classList.add('next-up');
                            }
                        });
                    }
                });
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

    // --- Update Widgets ---
    if (this.currentUser) {
        const widgetGameState = {
            round: this.round,
            roll: 3 - this.ballsLeft, // Assuming 3 balls per turn
            turnHits: turnHits,
            scores: scores,
            currentPlayerId: this.currentUser.id,
        };
        this.leftWidgetManager?.updateState(widgetGameState);
        this.rightWidgetManager?.updateState(widgetGameState);
    }

    // Update abacus scores
    const player1Abacus = document.getElementById("abacus-player1");
    const player2Abacus = document.getElementById("abacus-player2");

    // Debug: Check what abacus elements actually exist
    const allElements = document.querySelectorAll('[id*="abacus"]');
    
    if (player1Abacus && scores.length > 0) {
      const scoreEl = player1Abacus.querySelector(".abacus-score");
      console.log('Player1 abacus scoreEl found:', !!scoreEl);
      if (scoreEl) {
        const scoreValue = scores[0]?.toString() || "0";
        console.log('Setting player1 score to:', scoreValue, 'from scores[0]:', scores[0]);
        scoreEl.textContent = scoreValue;
      }
    }

    if (player2Abacus && scores.length > 1) {
      const scoreEl = player2Abacus.querySelector(".abacus-score");
      console.log('Player2 abacus scoreEl found:', !!scoreEl);
      if (scoreEl) {
        const scoreValue = scores[1]?.toString() || "0";
        console.log('Setting player2 score to:', scoreValue, 'from scores[1]:', scores[1]);
        scoreEl.textContent = scoreValue;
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
    
    const html = RendererTemplates.modal(title, body, button);
    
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

  public updateModalBody(newBody: string) {
    if (!this.modalOpen) return;
    const bodyEl = this.overlay.querySelector<HTMLDivElement>('#modalBody');
    if (bodyEl) {
      bodyEl.innerHTML = newBody;
    }
  }

  public endGame(winner: IUser | { userId: string; userName: string }, loser?: IUser | { userId: string; userName: string } | null, scores?: [number, number], currentUser?: IUser) {
    if (this.opponentHasQuit) {
      this.opponentHasQuit = false; // Reset for next game
      return;
    }

    // Use board-based messaging instead of modal overlay
    const winnerId = 'userId' in winner ? winner.userId : winner.id;
    const isWinner = currentUser?.id === winnerId;
    const isMultiplayer = loser !== undefined && loser !== null;

    // Map scores correctly - scores array is [player0Score, player1Score]
    const winnerScore = 21; // Winner always has 21 (hit target)
    const loserScore = isMultiplayer && scores ? (scores[0] === 21 ? scores[1] : scores[0]) : 0;

    // Show game over message on board
    this.showGameOverOnBoard(
      isWinner,
      winner.userName,
      loser?.userName,
      winnerScore,
      loserScore,
      isMultiplayer
    );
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
    if (this.overlay) {
        this.overlay.style.display = 'none';
    }
  }

  showTwoButtonDialog(msg: string, button1Text: string, button1Handler: () => void, button2Text: string, button2Handler: () => void) {
    // Create custom HTML with two buttons
    this.overlay.innerHTML = `
      <div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6);min-width:280px;max-width:90vw;text-align:center">
        <div style="font-weight:700;font-size:18px;margin-bottom:16px;color:#fff;line-height:1.4">
          ${msg}
        </div>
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
    console.log("showing lobby ");
    console.trace();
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








  async loadGamePreferences(hostUserId?: string) {
    const prefs = await this.profileManager.loadGamePreferences(hostUserId);
    if (prefs) {
      this.boardBackgroundColor = prefs.boardBackgroundColor;
      this.ballColor = prefs.ballColor;
    }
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

  /** Show dramatic retribution overlay */
  public showRetributionOverlay() {
    const overlay = document.getElementById('retribution-overlay');
    if (overlay) {
      overlay.classList.add('visible');
    }
  }

  /** Hide retribution overlay */
  public hideRetributionOverlay() {
    const overlay = document.getElementById('retribution-overlay');
    if (overlay) {
      overlay.classList.remove('visible');
    }
  }

  /** Show sudden death skull overlay */
  public showSuddenDeathOverlay() {
    const overlay = document.getElementById('sudden-death-overlay');
    if (overlay) {
      overlay.classList.add('visible');
    }
  }

  /** Hide sudden death overlay */
  public hideSuddenDeathOverlay() {
    const overlay = document.getElementById('sudden-death-overlay');
    if (overlay) {
      overlay.classList.remove('visible');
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
      const displayName = `${u.userName} ${statusText}`;
      row.innerHTML = `
        <div class="skeech-lobby-info">
          <div class="skeech-lobby-name">${displayName}</div>
          <div class="skeech-lobby-id">${statsText}</div>
        </div>
        <div class="skeech-lobby-row-actions" style="display: none;">
          <button class="skeech-lobby-action-btn skeech-btn-secondary" data-action="profile">Profile</button>
          <button class="skeech-lobby-action-btn skeech-btn-challenge" data-action="challenge">Challenge</button>
        </div>
      `;

      // Add event handlers for inline action buttons
      if (canInvite) {
        const actionButtons = row.querySelectorAll('.skeech-lobby-action-btn');
        actionButtons.forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const action = (btn as HTMLElement).dataset.action;
            if (action === 'profile') {
              this.handlers.showUserProfile?.(u.userId, u.userName);
            } else if (action === 'challenge') {
              this.handlers.lobbyInvite?.(u);
            }
          });
        });
      }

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

    // if nothing auto-selected, hide all action buttons
    if (!this.lobbySelected) {
      Array.from(this.lobbyListEl.querySelectorAll('.skeech-lobby-row-actions'))
        .forEach(el => (el as HTMLElement).style.display = 'none');
    }
  }

  private selectLobbyRow(row: HTMLDivElement, user: PresenceMeta, scroll: boolean = true) {
    // clear other selections and hide all action buttons
    Array.from(this.lobbyListEl.querySelectorAll('.skeech-lobby-row.selected'))
      .forEach(el => {
        el.classList.remove('selected');
        const actions = el.querySelector('.skeech-lobby-row-actions') as HTMLElement;
        if (actions) actions.style.display = 'none';
      });

    row.classList.add('selected');
    if (scroll) row.scrollIntoView({ block: 'nearest' });

    this.lobbySelected = user;

    // Show inline actions for selected user
    const canInvite = user.userId !== this.currentUser?.id && user.mode !== 'in_match';
    if (canInvite) {
      const actions = row.querySelector('.skeech-lobby-row-actions') as HTMLElement;
      if (actions) actions.style.display = 'flex';
    }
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
    this.overlay.innerHTML = RendererTemplates.quitConfirmation("");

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
    this.opponentHasQuit = true;
    this.showModal({
      title: "🎉 Victory!",
      body: RendererTemplates.forfeitNotification(opponentName),
      button: "Back to Lobby",
      onClose: () => {
        // Return to lobby
        this.handlers.returnToLobby?.();
      }
    });
  }

  // ** Match searching functionality **
  public showMatchSearching(cancelSearch: () => void) {
    this.overlay.innerHTML = RendererTemplates.matchSearching();
    this.overlay.style.display = 'flex';
    this.modalOpen = true;

    const cancelBtn = this.overlay.querySelector('#cancelSearchBtn') as HTMLButtonElement;
    if (cancelBtn) {
      cancelBtn.onclick = () => {
        this.hideOverlay();
        this.modalOpen = false;
        cancelSearch();
      };
    }
  }

  public hideSearchingDialog() {
    this.hideOverlay();
    this.modalOpen = false;
  }

  public showMatchIntroduction(currentPlayer: any, opponent: any, isStarting: boolean, onStartMatch: () => void) {
    // Start pinball light show for multiplayer matches
    this.startPinballLightShow();

    this.overlay.innerHTML = RendererTemplates.matchIntroduction(currentPlayer, opponent, isStarting);
    this.overlay.style.display = 'flex';
    this.modalOpen = true;

    const startBtn = this.overlay.querySelector('#startMatchBtn') as HTMLButtonElement;
    if (startBtn) {
      startBtn.onclick = () => {
        this.hideOverlay();
        this.modalOpen = false;
        onStartMatch();
      };
    }
  }

  public showAIPromptInSearchModal() {
    if (!this.modalOpen) return; // Only act if the search modal is open

    const body = this.overlay.querySelector('.search-body') as HTMLDivElement;
    const actions = this.overlay.querySelector('#search-actions') as HTMLDivElement;

    if (body) {
      body.textContent = "It's a ghost town in here. Play the AI instead?";
    }

    if (actions && !actions.querySelector('#playAIFromSearch')) {
      const playAIButton = document.createElement('button');
      playAIButton.id = 'playAIFromSearch';
      playAIButton.className = 'skeech-btn skeech-btn-primary'; // Use primary button style
      playAIButton.textContent = 'Play AI';
      playAIButton.onclick = () => {
        this.hideOverlay();
        this.handlers.lobbySolo?.();
      };
      // Add the Play AI button before the Cancel button
      actions.prepend(playAIButton);
    }
  }



}
