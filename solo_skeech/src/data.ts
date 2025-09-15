import { createClient, RealtimeChannel } from '@supabase/supabase-js';


const url = process.env.REACT_APP_SUPA_URL;
const anon = process.env.REACT_APP_SUPA_KEY;

export const sb = createClient(url, anon);
export lobby: RealtimeChannel = null;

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
}

type PresenceMeta = { userId:string; userName:string; mode:'waiting'|'solo'|'in_match' };
export class LobbyManager {
  constructor() {
    this.init();
  }

  
  init() {
    this.lobby = sb
    .channel('lobby')//, { config: { presence: { key: user.id } } })
    .on('presence', { event:'sync' }, () => {
      const state = lobby.presenceState() as Record<string, PresenceMeta[]>;
      const peers = Object.values(state).flat().filter(p => p.userId !== "0");// user.id);
      // renderLobby(peers); 
    })
    .on('broadcast', { event:'lobby' }, ({ payload }) => {
      /*const msg = payload as LobbyInvite | LobbyInviteResponse;
      if (msg.kind === 'invite' && msg.to.userId === user.id) {
        showAcceptModal(msg.from.userName, () => respond(true), () => respond(false));
        function respond(accept:boolean) {
          lobby.send({ type:'broadcast', event:'lobby',
            payload: <LobbyInviteResponse>{ kind:'invite_response', matchId: msg.matchId, to: msg.from.userId, accept }});
        }
      } else if (msg.kind === 'invite_response' && msg.to === user.id) {
        if (msg.accept) startMatch(msg.matchId, otherUser);
        else toast('Declined');
      }*/
    })
    .subscribe(async status => {
      if (status === 'SUBSCRIBED') {
        await lobby.track<PresenceMeta>({ userId:user.id, userName:user.userName, mode:'waiting' });
      }
    });

  }
  

}
