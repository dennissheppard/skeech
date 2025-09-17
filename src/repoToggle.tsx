// repoToggle.ts
import { LocalRepo } from "./LocalRepo";
import type { IUser, IGame } from "./IUser";
import { RealtimeChannel } from "@supabase/supabase-js";


// CRA: set REACT_APP_USE_SUPABASE=1 to enable supabase
const USE_SUPABASE = process.env.REACT_APP_USE_SUPABASE;// === "1";
const CUR_ID_KEY = "skeech_currentUserId";
const CUR_NAME_KEY = "skeech_currentUserName";

export interface RepoAsync {
  getUserByName(name: string): Promise<IUser | null>;
  getUserById(id: string): Promise<IUser | null>;
  upsertUser(user: IUser): Promise<IUser>;
  updateUser(userId: string, userData: Partial<IUser>): Promise<IUser>;
  addGame(g: IGame): Promise<void>;
  listGamesByUser(userId: string): Promise<IGame[]>;
  createLobby(name: string, presenceKey: string): Promise<RealtimeChannel>;
  getUserPreferences(userId: string): Promise<any>;
  upsertUserPreferences(userId: string, prefs: any): Promise<any>;
}

class LocalRepoAsyncAdapter implements RepoAsync {
  constructor(private inner = new LocalRepo()) {}
  async createLobby(name: string, presenceKey: string): Promise<RealtimeChannel> {
    throw new Error("Method not implemented.");
  }
  async getUserByName(name: string) { return this.inner.getUserByName(name); }
  async getUserById(id: string)     { return this.inner.getUserById(id); }
  async upsertUser(user: IUser)     { return this.inner.upsertUser(user); }
  async updateUser(userId: string, userData: Partial<IUser>) {
    const user = await this.inner.getUserById(userId);
    if (!user) throw new Error('User not found');
    const updatedUser = { ...user, ...userData };
    return this.inner.upsertUser(updatedUser);
  }
  async addGame(g: IGame)           { this.inner.addGame(g); }
  async listGamesByUser(userId: string) { return this.inner.listGamesByUser(userId); }
  async getUserPreferences(userId: string) {
    // For local repo, return null (no preferences stored locally)
    return Promise.resolve(null);
  }
  async upsertUserPreferences(userId: string, prefs: any) {
    // For local repo, just return the prefs (no actual storage)
    return Promise.resolve(prefs);
  }
}

class SupabaseRepoAdapter implements RepoAsync {
  private sb: any;
  constructor() {
    // CommonJS require so CRA won’t complain if data.ts isn’t present in some env
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require("./data");
    this.sb = new mod.SupabaseRepo();
  }
  private toUser(u: any): IUser {
    return {
      id: u.id,
      userName: u.user_name,
      wins: u.wins ?? 0,
      losses: u.losses ?? 0,
      numOfSkeeches: u.num_of_skeeches ?? 0,
      pointsTotal: u.points_total ?? 0,
      rollsTotal: u.rolls_total ?? 0,
      roundsTotal: u.rounds_total ?? 0,
      gamesPlayed: u.games_played ?? 0,
      avgPPG: Number(u.avg_ppg ?? 0),
      avgPPR: Number(u.avg_ppr ?? 0),
      avgRPG: Number(u.avg_rpg ?? 0),
      createdAt: u.created_at ? Date.parse(u.created_at) : Date.now(),
      updatedAt: u.updated_at ? Date.parse(u.updated_at) : Date.now(),
    };
  }
  private toGame(g: any): IGame {
    return {
      id: g.id,
      isSoloGame: !!g.is_solo_game,
      p1UserId: g.p1_user_id ?? null,
      p2UserId: g.p2_user_id ?? null,
      p1Score: g.p1_score,
      p2Score: g.p2_score ?? null,
      rounds: g.rounds,
      rolls: g.rolls,
      points: g.points,
      skeechOccurred: !!g.skeech_occurred,
      timeStamp: g.time_stamp ? Date.parse(g.time_stamp) : Date.now(),
    };
  }
  async getUserByName(name: string) {
    const row = await this.sb.getUserByName(name);
    return row ? this.toUser(row) : null;
  }
  async getUserById(id: string) {
    const row = await this.sb.getUserById(id);
    return row ? this.toUser(row) : null;
  }
  async upsertUser(user: IUser) {
    const existing = await this.getUserByName(user.userName);
    if (!existing) {
      const row = await this.sb.upsertUser(user.userName);
      return this.toUser(row);
    }
    const upd = {
      id: existing.id,
      user_name: existing.userName,
      wins: user.wins,
      losses: user.losses,
      num_of_skeeches: user.numOfSkeeches,
      points_total: user.pointsTotal,
      rolls_total: user.rollsTotal,
      rounds_total: user.roundsTotal,
      games_played: user.gamesPlayed,
      avg_ppg: user.avgPPG,
      avg_ppr: user.avgPPR,
      avg_rpg: user.avgRPG,
    };
    const row = await this.sb.updateUser(upd);
    return this.toUser(row);
  }
  async updateUser(userId: string, userData: Partial<IUser>) {
    // First get the current user data
    const currentUser = await this.getUserById(userId);
    if (!currentUser) throw new Error('User not found');

    // Merge the updates with current data
    const updatedUser = { ...currentUser, ...userData };

    // Convert to database format
    const upd = {
      id: userId,
      user_name: updatedUser.userName,
      wins: updatedUser.wins,
      losses: updatedUser.losses,
      num_of_skeeches: updatedUser.numOfSkeeches,
      points_total: updatedUser.pointsTotal,
      rolls_total: updatedUser.rollsTotal,
      rounds_total: updatedUser.roundsTotal,
      games_played: updatedUser.gamesPlayed,
      avg_ppg: updatedUser.avgPPG,
      avg_ppr: updatedUser.avgPPR,
      avg_rpg: updatedUser.avgRPG,
    };
    const row = await this.sb.updateUser(upd);
    return this.toUser(row);
  }
  async addGame(g: IGame) {
    const payload = {
      is_solo_game: g.isSoloGame,
      p1_user_id: g.p1UserId,
      p2_user_id: g.p2UserId,
      p1_score: g.p1Score,
      p2_score: g.p2Score,
      rounds: g.rounds,
      rolls: g.rolls,
      points: g.points,
      skeech_occurred: g.skeechOccurred,
    };
    await this.sb.addGame(payload);
  }
  async listGamesByUser(userId: string) {
    const rows = await this.sb.listGamesByUser(userId);
    return (rows || []).map((r: any) => this.toGame(r));
  }

  async createLobby(name: string, presenceKey: string) {
    return this.sb.createChannel(name, presenceKey);
  }

  async getUserPreferences(userId: string) {
    return await this.sb.getUserPreferences(userId);
  }

  async upsertUserPreferences(userId: string, prefs: any) {
    return await this.sb.upsertUserPreferences(userId, prefs);
  }
}

export function createRepo(): RepoAsync {
  if (USE_SUPABASE) {
    try { return new SupabaseRepoAdapter(); }
    catch (e) { /* Supabase unavailable, falling back to Local */ }
  }
  return new LocalRepoAsyncAdapter();
}

// Remember-me helpers (kept here so both repos can use the same behavior)
export function rememberUserLocal(id: string, name: string) {
  localStorage.setItem(CUR_ID_KEY, id);
  localStorage.setItem(CUR_NAME_KEY, name);
}
export function forgetUserLocal() {
  localStorage.removeItem(CUR_ID_KEY);
  localStorage.removeItem(CUR_NAME_KEY);
}
export function getRememberedName() { return localStorage.getItem(CUR_NAME_KEY); }
