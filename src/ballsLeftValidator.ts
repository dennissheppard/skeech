// BallsLeft validator to help prevent synchronization bugs
// This can be imported and used during development to validate ballsLeft consistency

export interface BallsLeftState {
  current: number;
  expected: number;
  context: string;
  phase: 'normal' | 'retribution' | 'sudden_death' | 'over';
  isActivePlayer: boolean;
}

export class BallsLeftValidator {
  private static enabled = process.env.NODE_ENV === 'development';
  private static violations: string[] = [];

  static validate(state: BallsLeftState): boolean {
    if (!this.enabled) return true;

    const { current, expected, context, phase, isActivePlayer } = state;

    if (current !== expected) {
      const violation = `❌ BallsLeft mismatch in ${context}: expected ${expected}, got ${current} (phase: ${phase}, active: ${isActivePlayer})`;
      console.error(violation);
      this.violations.push(violation);
      return false;
    }

    console.log(`✅ BallsLeft valid in ${context}: ${current} (phase: ${phase}, active: ${isActivePlayer})`);
    return true;
  }

  // Key validation points
  static validateGameStart(ballsLeft: number): boolean {
    return this.validate({
      current: ballsLeft,
      expected: 4,
      context: "Game Start",
      phase: 'normal',
      isActivePlayer: true
    });
  }

  static validateTurnStart(ballsLeft: number, phase: 'normal' | 'retribution' | 'sudden_death' | 'over', isActive: boolean): boolean {
    return this.validate({
      current: ballsLeft,
      expected: 4,
      context: "Turn Start",
      phase,
      isActivePlayer: isActive
    });
  }

  static validateAfterBallThrown(ballsLeft: number, expectedRemaining: number, phase: 'normal' | 'retribution' | 'sudden_death' | 'over'): boolean {
    return this.validate({
      current: ballsLeft,
      expected: expectedRemaining,
      context: "After Ball Thrown",
      phase,
      isActivePlayer: true
    });
  }

  static validateRetributionStart(ballsLeft: number, isActive: boolean): boolean {
    return this.validate({
      current: ballsLeft,
      expected: 4,
      context: "Retribution Start",
      phase: 'retribution',
      isActivePlayer: isActive
    });
  }

  static validateSuddenDeathStart(ballsLeft: number, isActive: boolean): boolean {
    return this.validate({
      current: ballsLeft,
      expected: 4,
      context: "Sudden Death Start",
      phase: 'sudden_death',
      isActivePlayer: isActive
    });
  }

  // Get all violations for debugging
  static getViolations(): string[] {
    return [...this.violations];
  }

  static clearViolations(): void {
    this.violations = [];
  }

  // Summary for debugging
  static summary(): void {
    if (this.violations.length === 0) {
      console.log("🎯 No ballsLeft violations detected!");
    } else {
      console.error(`🚨 ${this.violations.length} ballsLeft violations detected:`);
      this.violations.forEach(violation => console.error(violation));
    }
  }
}

// Helper to get expected ballsLeft for any context
export function getExpectedBallsLeft(context: string): number {
  switch (context) {
    case 'gameStart':
    case 'turnStart':
    case 'retributionStart':
    case 'suddenDeathStart':
      return 4;
    case 'afterFirstBall':
      return 3;
    case 'afterSecondBall':
      return 2;
    case 'afterThirdBall':
      return 1;
    case 'turnEnd':
      return 0;
    default:
      console.warn(`Unknown context for ballsLeft: ${context}`);
      return -1;
  }
}