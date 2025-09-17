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
};

export type GameRow = {
  id: string;
  is_solo_game: boolean;
  p1_user_id: string | null;
  p2_user_id: string | null;
  p1_score: number;
  p2_score: number | null;
  rounds: number; rolls: number; points: number;
  skeech_occurred: boolean;
  time_stamp: string;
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

  async addGame(g: Omit<GameRow, 'id'|'time_stamp'>) {
    const { data, error } = await sb.from('games').insert(g).select('*').single();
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
}


