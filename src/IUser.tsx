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
  pointsTotal: number; // raw totals for averages
  rollsTotal: number;
  roundsTotal: number;
  gamesPlayed: number;
  avgPPG: number; // derived (pointsTotal / gamesPlayed)
  avgPPR: number; // derived (pointsTotal / rollsTotal)
  avgRPG: number; // derived (roundsTotal / gamesPlayed)
  createdAt: number;
  updatedAt: number;
  profile_image_url?: string;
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
}
export function newUser(userName: string): IUser {
  const now = Date.now();
  return {
    id: uuid(), userName,
    wins: 0, losses: 0, numOfSkeeches: 0,
    pointsTotal: 0, rollsTotal: 0, roundsTotal: 0, gamesPlayed: 0,
    avgPPG: 0, avgPPR: 0, avgRPG: 0,
    createdAt: now, updatedAt: now,
  };
}
