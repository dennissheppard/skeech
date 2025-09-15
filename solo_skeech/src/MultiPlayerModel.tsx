// Lobby messages
export type LobbyInvite = {
  kind: 'invite';
  matchId: string;
  from: { userId: string; userName: string };
  to:   { userId: string; userName: string };
};

export type LobbyInviteResponse = {
  kind: 'invite_response';
  matchId: string;
  to: string; // inviter userId
  accept: boolean;
};

// Room messages (match:<id>)
export type RoomHello = {
  kind: 'hello';
  matchId: string;
  userId: string;
  roundSeed: number; // base RNG seed for the whole match (optional)
};

export type StartRound = {
  kind: 'start_round';
  round: number;
  tiltX: number;      // per-round tilt (authoritative: P1 generates)
  seed: number;       // per-round seed (for any randomness you add later)
};

export type RollInput = {
  kind: 'roll_input';
  round: number;
  ballIndex: number;  // 0..3
  start: { x:number; y:number };
  v:     { x:number; y:number }; // flick velocity
  spin:  number;                  // from estimateSpin
  t0:    number;                  // performance.now() origin (latency debugging)
};

export type RollResult =
  | { kind:'roll_result'; round:number; ballIndex:number; result:'hole'; holeId: number; pts:number; cx:number; cy:number }
  | { kind:'roll_result'; round:number; ballIndex:number; result:'ditch' }
  | { kind:'roll_result'; round:number; ballIndex:number; result:'stop' }
  | { kind:'roll_result'; round:number; ballIndex:number; result:'timeout' };

// Optional hash check to detect drift
export type StateHash = { kind:'hash'; round:number; h:string };
