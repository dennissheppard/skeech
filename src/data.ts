import { createClient } from '@supabase/supabase-js';


const url = process.env.REACT_APP_SUPA_URL;
const anon = process.env.REACT_APP_SUPA_KEY;

export const sb = createClient(url, anon);


export type UserRow = {
  id: string;
  user_name: string;
  wins: number; losses: number; num_of_skeeches: number;
  points_total: number; rolls_total: number; rounds_total: number; games_played: number;
  avg_ppg: number; avg_ppr: number; avg_rpg: number;
  created_at: string; updated_at: string;
  profile_image_url: string | null;
};

export type GameRow = {
  id: string;
  is_solo_game: boolean;
  p1_user_id: string | null;
  p2_user_id: string | null;
  p1_score: number;
  p2_score: number | null;
  rounds: number; rolls: number; points: number;
  skeeches: number;
  time_stamp: string;
  status: 'active' | 'completed' | 'forfeited';
  game_state_json: any;
  updated_at: string;
  p1_roll_history: number[] | null; // Player 1's individual roll values
  p2_roll_history: number[] | null; // Player 2's individual roll values
};

export type UserPreferencesRow = {
  id: string;
  user_id: string;
  board_background_color: string;
  ball_color: string;
  private_mode: boolean;
  created_at: string;
  updated_at: string;
};

export class SupabaseRepo {
  async getUserByName(name: string) {
    const { data, error } = await sb
      .from('users')
      .select('*')
      .ilike('user_name', name)
      .maybeSingle();
    if (error && error.code !== 'PGRST116') throw error; // PGRST116 = no rows
    return data ?? null;
  }

  async getUserById(id: string) {
    const { data, error } = await sb
      .from('users')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error && error.code !== 'PGRST116') throw error; // PGRST116 = no rows
    return data ?? null;
  }

  async upsertUser(name: string): Promise<UserRow> {
    // insert or return existing by unique user_name
    const existing = await this.getUserByName(name);
    if (existing) return existing;
    const { data, error } = await sb
      .from('users')
      .insert({ user_name: name })
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async updateUser(u: Partial<UserRow> & { id: string }) {
    const { data, error } = await sb.from('users').update(u).eq('id', u.id).select('*').single();
    if (error) throw error;
    return data;
  }

  async addGame(g: Partial<GameRow>) {
    const { data, error } = await sb.from('games').upsert(g).select('*').single();
    if (error) throw error;
    return data;
  }

  async listGamesByUser(userId: string) {
    const { data, error } = await sb
      .from('games')
      .select('*')
      .or(`p1_user_id.eq.${userId},p2_user_id.eq.${userId}`)
      .order('time_stamp', { ascending: false });
    if (error) throw error;
    return data ?? [];
  }

  async listCompletedMultiplayerGamesByUser(userId: string) {
    const { data, error } = await sb
      .from('games')
      .select('*')
      .or(`p1_user_id.eq.${userId},p2_user_id.eq.${userId}`)
      .eq('status', 'completed')
      .eq('is_solo_game', false)
      .order('time_stamp', { ascending: false });
    if (error) throw error;
    return data ?? [];
  }

  async calculateUserPPR(userId: string): Promise<number> {
    // Official PPR: multiplayer games only (active + completed), exclude solo
    const games = await this.listGamesByUser(userId);
    const allRolls: number[] = [];

    (games as any[]).forEach((g: any) => {
      if (g.is_solo_game) return; // exclude solo
      if (g.p1_user_id === userId && g.p1_roll_history) {
        allRolls.push(...g.p1_roll_history);
      }
      if (g.p2_user_id === userId && g.p2_roll_history) {
        allRolls.push(...g.p2_roll_history);
      }
    });

    if (allRolls.length === 0) return 0;
    const sum = allRolls.reduce((a, b) => a + b, 0);
    return +(sum / allRolls.length).toFixed(3);
  }

  async listActiveGamesByUser(userId: string) {
    const { data, error } = await sb
      .from('games')
      .select(`
        *,
        p1:p1_user_id ( user_name, profile_image_url ),
        p2:p2_user_id ( user_name, profile_image_url )
      `)
      .or(`p1_user_id.eq.${userId},p2_user_id.eq.${userId}`)
      .in('status', ['active', 'forfeited'])
      .eq('is_solo_game', 'false')
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('Error listing active games:', error);
      throw error;
    }
    return data ?? [];
  }

  async getActiveGame(userId: string): Promise<GameRow | null> {
    const { data, error } = await sb
      .from('games')
      .select('*')
      .or(`p1_user_id.eq.${userId},p2_user_id.eq.${userId}`)
      .eq('status', 'active')
      .eq('is_solo_game', 'false')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error && error.code !== 'PGRST116') throw error; // PGRST116 = no rows
    return data ?? null;
  }

  async hasUnfinishedGame(userId: string): Promise<boolean> {
    const game = await this.getActiveGame(userId);
    return game !== null;
  }

  async getUnfinishedGameById(gameId: string): Promise<GameRow | null> {
    const { data, error } = await sb
      .from('games')
      .select('*')
      .eq('is_solo_game', false)
      .eq('id', gameId)
      .eq('status', 'active')
      .single();

    if (error && error.code !== 'PGRST116') { // PGRST116 = no rows found
      console.error('Error fetching unfinished game by ID:', error);
      return null;
    }
    return data;
  }

  async forfeitGame(gameId: string): Promise<void> {
    const { data, error } = await sb
      .from('games')
      .update({ status: 'forfeited' })
      .eq('id', gameId)
      .select();

    if (error) {
      console.error('DATABASE ERROR forfeiting game:', error);
      throw error; // Make the error impossible to ignore
    }
    
  }

  async createChannel(channelName: string, presenceKey: string) {
    return sb.channel(channelName, {
          config: { presence: { key: presenceKey } } });
  }

  // User preferences methods
  async getUserPreferences(userId: string): Promise<UserPreferencesRow | null> {
    const { data, error } = await sb
      .from('user_preferences')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error && error.code !== 'PGRST116') throw error; // PGRST116 = no rows
    return data ?? null;
  }

  async upsertUserPreferences(userId: string, prefs: Partial<Omit<UserPreferencesRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<UserPreferencesRow> {
    const { data, error } = await sb
      .from('user_preferences')
      .upsert({
        user_id: userId,
        ...prefs
      }, {
        onConflict: 'user_id'
      })
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async updateUserPreferences(userId: string, prefs: Partial<Omit<UserPreferencesRow, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<UserPreferencesRow> {
    const { data, error } = await sb
      .from('user_preferences')
      .update(prefs)
      .eq('user_id', userId)
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async updateGame(gameId: string, gameData: Partial<GameRow>) {
    const { data, error } = await sb
        .from('games')
        .update(gameData)
        .eq('id', gameId)
        .select()
        .single();
    if (error) throw error;
    return data;
  }
}


