import { IUser } from "./IUser";

export function recalcAverages(u: IUser) {
  u.avgPPG = u.gamesPlayed > 0 ? +(u.pointsTotal / u.gamesPlayed).toFixed(2) : 0;
  u.avgPPR = u.rollsTotal > 0 ? +(u.pointsTotal / u.rollsTotal).toFixed(3) : 0;
  u.avgRPG = u.gamesPlayed > 0 ? +(u.roundsTotal / u.gamesPlayed).toFixed(2) : 0;
}

