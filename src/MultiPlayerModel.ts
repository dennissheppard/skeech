import { IUser } from "./IUser";

export type LobbyInvite = {
    kind: 'invite';
    matchId: string;
    from: { userId: string, userName: string };
    to: { userId: string, userName: string };
  };
  
  export type LobbyInviteResponse = {
    kind: 'invite_response';
    matchId: string;
    from: { userId: string, userName: string };
    to: { userId: string, userName: string };
    accept: boolean;
  };
  
  export type LobbyInviteCancel = {
    kind: 'invite_cancel';
    from: { userId: string, userName: string };
    to: { userId: string, userName: string };
  };
  
  export type RestartRequest = {
    kind: 'restart_request';
    matchId: string;
    from: { userId: string, userName: string };
    to: { userId: string, userName: string };
  };
  
  export type RestartResponse = {
    kind: 'restart_response';
    matchId: string;
    from: { userId: string, userName: string };
    to: { userId: string, userName: string };
    accept: boolean;
  };

  export type RestartCancel = {
    kind: 'restart_cancel';
    matchId: string;
    from: { userId: string, userName: string };
    to: { userId: string, userName: string };
  };
  
  export type PlayerForfeit = {
    kind: 'player_forfeit';
    matchId: string;
    from: { userId: string, userName: string };
    to: { userId: string, userName: string };
  };
  
  export type RoomHello = {
    kind: 'hello';
    matchId: string;
    userId: string;
    roundSeed: number;
  };
  
  export type StartRound = {
    kind: 'start_round';
    round: number;
    tiltX: number;
    seed: number;
  };
  
  export type RollInput = {
    kind: 'roll_input';
    round: number;
    ballIndex: number;
    start: { x: number, y: number };
    velFracPerSec: { x: number, y: number };
    spin: number;
    tiltX: number;
    t0: number;
  };
  
  export type RollResult = {
    kind: 'roll_result';
    round: number;
    ballIndex: number;
    result: 'hole' | 'ditch' | 'stop' | 'timeout';
    cx?: number;
    cy?: number;
    pts?: number;
    gameState: GameStateSync;
    rollerStats?: {
      wins: number;
      losses: number;
      avgPPR: number;
    };
  };
  
  export type StateHash = {
    kind: 'state_hash';
    hash: number;
  };
  
  export type TurnAck = {
    kind: 'turn_ack';
    round: number;
    ballIndex: number;
    userId: string;
  };
  
  export type ReadyForNext = {
    kind: 'ready_for_next';
    round: number;
    ballIndex: number;
    userId: string;
  };
  
  export type StateSync = {
    kind: 'state_sync';
    pos: { x: number, y: number };
    vel: { x: number, y: number };
    spin: number;
  };

  // Ball path recording for passive player smooth playback
  export type BallSnapshot = {
    t: number;        // timestamp relative to roll start (seconds)
    x: number;
    y: number;
    vx: number;
    vy: number;
    spin: number;
  };

  export type PathChunk = {
    kind: 'path_chunk';
    round: number;
    ballIndex: number;
    snapshots: BallSnapshot[];
    isComplete: boolean;  // true if this is the final chunk (ball stopped)
  };

  // Configurable constants for path batching
  export const PATH_BATCH_CONFIG = {
    INITIAL_DELAY: 1.0,      // seconds before first batch (configurable: try 1.0-2.0)
    INTERVAL_SHRINK: 0.2,    // seconds to reduce each interval (configurable)
    MIN_BUFFER: 0.2,         // minimum runway buffer in seconds
  };

  export type GameStateSync = {
    scores: [number, number];
    ballsLeft: number;
    currentPlayer: number;
    round: number;
    turnHits: number[];
    isSkeechPossible?: boolean;
    skeechSuccess?: boolean;
    wildcardHit?: number | null;
    phase?: 'normal' | 'over' | 'retribution' | 'sudden_death';
    suddenDeathScores?: [number, number];
    suddenDeathRound?: number;
    lastRollPts?: number;
  };

  export type MatchFoundMessage = {
    kind: 'match_found';
    matchId: string;
    from: {
        userId: string;
        userName: string;
        wins: number;
        losses: number;
        avgPPR: number;
    };
    to: { userId: string, userName: string };
    startingPlayer: string;
};

export type PlayerReady = {
    kind: 'player_ready';
    matchId: string;
    from: { userId: string, userName: string };
    to: { userId: string, userName: string };
};