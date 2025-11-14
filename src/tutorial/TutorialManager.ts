type TutorialParams = {
  vx: number;
  vy: number;
  spin: number;
  tiltX: number;
};

export class TutorialManager {
  private animationStart: number = 0;
  private active: boolean = false;
  private pointerVisible: boolean = true;
  private currentTilt: number = 0;
  private tiltHandler: ((value: number) => void) | null = null;
  private tutorialParams: TutorialParams = {
    vx: 0,
    vy: -420,
    spin: 0,
    tiltX: 0,
  };
  private launchHandler: ((params: TutorialParams) => void) | null = null;
  private introComplete = false;
  private stage = 0;
  private messageHandler: (text: string, messageData: any) => void = () => {};
  private scriptTimers: Array<ReturnType<typeof setTimeout>> = [];
  private interactionHandler: ((blocked: boolean) => void) | null = null;

  get isActive(): boolean {
    return this.active;
  }

  setActive(active: boolean) {
    if (active) {
      this.resetScript();
      this.animationStart = 0;
      this.pointerVisible = true;
      this.introComplete = false;
    } else {
      this.resetScript();
      this.introComplete = false;
    }
    this.active = active;
    this.updateInteractionState();
  }

  private resetScript() {
    this.stage = 0;
    this.clearScriptTimers();
  }

  showPointer() {
    this.pointerVisible = true;
  }

  hidePointer() {
    this.pointerVisible = false;
  }

  setTilt(tilt: number) {
    this.currentTilt = tilt;
    this.tiltHandler?.(tilt);
  }

  setTiltHandler(handler: (value: number) => void) {
    this.tiltHandler = handler;
    this.tiltHandler?.(this.currentTilt);
  }

  applyTilt() {
    this.tiltHandler?.(this.currentTilt);
  }

  drawPointer(ctx: CanvasRenderingContext2D, ballX: number, ballY: number, ballR: number, currentTime: number) {
    if (!this.active || !this.pointerVisible) return;

    if (this.animationStart === 0) {
      this.animationStart = currentTime;
    }

    ctx.save();

    const animationDuration = 1500;
    const animationOffset = 80;
    const elapsed = currentTime - this.animationStart;
    const progress = (elapsed % animationDuration) / animationDuration;

    const easeInOut = (t: number) => {
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    };

    const yOffset = -animationOffset * easeInOut(progress);

    const pointerX = ballX + ballR;
    const pointerY = ballY + ballR + 15 + yOffset;

    ctx.font = '48px system-ui, -apple-system, Segoe UI, Roboto';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(255, 200, 0, 0.5)';
    ctx.shadowBlur = 10;
    ctx.fillText('👆', pointerX, pointerY);

    ctx.restore();
  }

  setMessageHandler(handler: (text: string, messageData: any) => void) {
    this.messageHandler = handler;
  }

  private showMessage(text: string, messageData: any) {
    this.messageHandler(text, messageData);
  }

  private clearScriptTimers() {
    this.scriptTimers.forEach(timer => clearTimeout(timer));
    this.scriptTimers = [];
  }

  private schedule(fn: () => void, delay: number) {
    const timer = setTimeout(() => {
      fn();
      this.scriptTimers = this.scriptTimers.filter(entry => entry !== timer);
    }, delay);
    this.scriptTimers.push(timer);
  }

  handleSink(pts: number) {
    if (!this.active) return;
    this.clearScriptTimers();
    if (this.stage === 0) {
      this.showMessage('5 POINTS!', {
        type: 'roll-feedback',
        text: ['5 POINTS!'],
        positioning: {
          mode: 'fixed',
          startX: 0.52,
          startY: 0.42,
          duration: 2200,
          fontSize: 34,
          color: 'white',
          effect: 'glow'
        }
      });

      this.schedule(() => {
        this.showMessage('Your score is here ←', {
          type: 'roll-feedback',
          text: ['Your score is here ←'],
          positioning: {
            mode: 'fixed',
            startX: 0.28,
            startY: 0.25,
            duration: 2200,
            fontSize: 28,
            color: 'lime',
            effect: 'pulse'
          }
        });
      }, 2400);

      this.schedule(() => {
        this.setTutorialParams({ vx: 25 });
        this.launchHandler?.(this.tutorialParams);
      }, 4600);

      this.stage = 1;
    } else if (this.stage === 1) {
      this.showMessage('3 more points! See how the holes light up?', {
        type: 'multi-part',
        text: ['3 more points!', 'See how the holes light up?'],
        positioning: {
          mode: 'fixed',
          startX: 0.52,
          startY: 0.42,
          duration: 2600,
          fontSize: 28,
          color: 'white',
          effect: 'glow',
          delay: 1200
        }
      });

      this.schedule(() => {
        this.showMessage('if you get a 5, a 3, and a 1...', {
          positioning: {
            mode: 'fixed',
            startX: 0.52,
            startY: 0.47,
            duration: 2600,
            fontSize: 26,
            color: 'white',
            effect: 'glow'
          }
        });
      }, 1800);

      this.schedule(() => {
        this.setTutorialParams({ vx: -50 });
        this.launchHandler?.(this.tutorialParams);
      }, 4200);

      this.stage = 2;
    } else if (this.stage === 2) {
      this.showMessage('in the same turn', {
        type: 'multi-part',
        text: ['in the same turn', 'plus any other score'],
        positioning: {
          mode: 'fixed',
          startX: 0.52,
          startY: 0.42,
          duration: 2600,
          fontSize: 28,
          color: 'white',
          effect: 'glow',
          delay: 800
        }
      });

      this.schedule(() => {
        this.setTutorialParams({ vx: -37 });
        this.launchHandler?.(this.tutorialParams);
        this.showMessage('your score is set to 21!', {
          type: 'roll-feedback',
          text: ['your score is set to 21!'],
          positioning: {
            mode: 'fixed',
            startX: 0.52,
            startY: 0.42,
            duration: 2600,
            fontSize: 28,
            color: 'lime',
            effect: 'pulse'
          }
        });
      }, 1800);

      this.stage = 3;
    }

    this.updateInteractionState();
  }

  handleDitch() {
    if (!this.active || this.stage < 3) return;
    this.showMessage('So close!', {
      positioning: {
        mode: 'fixed',
        startX: 0.52,
        startY: 0.42,
        duration: 2600,
        fontSize: 26,
        color: 'white',
        effect: 'glow'
      }
    });
    this.stage = 5;
    this.updateInteractionState();
  }


  shouldBlockInteractions(): boolean {
    return this.active && this.stage < 5;
  }

  setInteractionHandler(handler: (blocked: boolean) => void) {
    this.interactionHandler = handler;
    this.updateInteractionState();
  }

  private updateInteractionState() {
    this.interactionHandler?.(this.shouldBlockInteractions());
  }

  setLaunchHandler(handler: (params: TutorialParams) => void) {
    this.launchHandler = handler;
  }

  setTutorialParams(params: Partial<TutorialParams>) {
    this.tutorialParams = { ...this.tutorialParams, ...params };
  }

  onIntroComplete() {
    if (this.introComplete) return;
    this.introComplete = true;
    this.hidePointer();
    this.applyTilt();
    this.launchHandler?.(this.tutorialParams);
  }
}
