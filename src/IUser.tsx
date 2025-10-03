// ---------------------------
// Data models & repository

export function uuid() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

// ---------------------------
export interface IUser {
  id: string;
  userName: string;
  wins: number;
  losses: number;
  numOfSkeeches: number;
  pointsTotal: number;
  rollsTotal: number;
  roundsTotal: number;
  gamesPlayed: number;
  avgPPR: number; // derived from game roll histories (actual roll values, not point totals)
  createdAt: number;
  updatedAt: number;
  profile_image_url?: string;
  current_game_rolls?: number[]; // Temporary: rolls in active game (will be saved to game table, not user)
}
export interface IGame {
  id: string;
  isSoloGame: boolean;
  p1UserId: string;
  p2UserId: string | null; // only for future multiplayer; null in solo
  p1Score: number;
  p2Score: number | null;
  rounds: number; // number of rounds when finished
  rolls: number; // total balls rolled in this game
  points: number; // points by p1 in solo
  skeeches: number; // any SKEECH occurred
  timeStamp: number;
  status?: 'active' | 'completed' | 'forfeited';
  game_state_json?: any;
  p1_roll_history?: number[]; // Player 1's individual roll values [1, 3, 5, 0, ...]
  p2_roll_history?: number[]; // Player 2's individual roll values
}
export function newUser(userName: string): IUser {
  const now = Date.now();
  return {
    id: uuid(), userName,
    wins: 0, losses: 0, numOfSkeeches: 0,
    pointsTotal: 0, rollsTotal: 0, roundsTotal: 0, gamesPlayed: 0,
    avgPPR: 0,
    createdAt: now, updatedAt: now,
    current_game_rolls: []
  };
}
