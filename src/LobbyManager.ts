import { RealtimeChannel } from '@supabase/supabase-js';

import { RepoAsync } from './repoToggle';
import { v4 } from 'uuid';
import { IUser } from './IUser';
import { LobbyInvite, LobbyInviteCancel, LobbyInviteResponse, RestartRequest, RestartResponse, PlayerForfeit, ReadyForNext, RollInput, RollResult, RoomHello, StartRound, StateHash, StateSync, TurnAck } from './MultiPlayerModel';
import { baseTiltX } from './PhysicsEngine';


export type PresenceMeta = {
  userId:string;
  userName:string;
  mode:'waiting'|'solo'|'in_match';
  wins: number;
  losses: number;
  avgPPR: number;
};

export type LobbyHandlers = {
  showLobby?: (peers: PresenceMeta[]) => void;
  showInvite?: (fromName: string, accept: ()=> void, reject: ()=> void) => void;
  showInviteCancelled?: (fromName: string) => void;
  showInviteDeclined?: (fromName: string) => void;
  showRestartRequest?: (fromName: string, accept: ()=> void, reject: ()=> void) => void;
  showRestartAccepted?: (fromName: string) => void;
  showRestartDeclined?: (fromName: string) => void;
  onRestartAccepted?: () => void;
  showOpponentQuit?: (opponentName: string) => void;
  startMatch?: (matchId: string, player1: { userId: string, userName: string }, player2: { userId: string, userName: string }) => void;
  onOpponentRoll?: (rollInput: RollInput) => void;
  onOpponentRollResult?: (rollResult: RollResult) => void;
  onUserLeft?: (userName: string) => void;
  onTurnAck?: (ack: TurnAck) => void;
  onReadyForNext?: (ready: ReadyForNext) => void;
  onStateSync?: (sync: StateSync) => void;
};

export class LobbyManager {
  currentUser!: IUser;
  lobby!: RealtimeChannel;
  repo: RepoAsync;
  private synced = false;
  private currentPresenceKey: string;
  private handlers: LobbyHandlers = {};
  setHandlers(h: LobbyHandlers) { this.handlers = h; }
  buildLobbyList!: (users: PresenceMeta[])=> void;
  isGameHost = false;
  matchId!: string;

  constructor(repo: RepoAsync) {
    this.repo = repo;    
    this.currentPresenceKey = `observer:${v4()}`;
    this.init();
  }

  async userJoin(user: IUser) {
    this.currentUser = user;
    this.lobby.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await this.lobby.track({
          userId: this.currentUser.id,
          userName: this.currentUser.userName,
          mode: 'waiting',
          wins: this.currentUser.wins,
          losses: this.currentUser.losses,
          avgPPR: this.currentUser.avgPPR
        });
      }
    });
  }

  async init() {
    this.lobby  = await this.repo.createLobby('lobby', this.currentPresenceKey);    
    this.lobby.on('presence', { event: 'sync' }, () => {
      this.synced = true;
      const state = this.lobby.presenceState() as Record<string, PresenceMeta[]>;
      const peers = Object.values(state).flat();//.filter(p => p.userId !== "0"); // user.id);
      // we don't want to show the lobby if we're in a game room!      
      const me = this.getSelf();
      console.log("my mode: " + me?.mode);
      if(me?.mode === "waiting") this.handlers.showLobby?.(peers);
    })
      .on('broadcast', { event: 'lobby' }, ({ payload }) => {
        const msg = payload as LobbyInvite | LobbyInviteResponse | LobbyInviteCancel | RestartRequest | RestartResponse | PlayerForfeit;
        if (msg.kind === 'invite' && msg.to.userId === this.currentUser.id) {
          this.handlers.showInvite?.(
            msg.from.userName,
            () => {
              // we are accepting the invite
              this.lobby.send({ 
                type:'broadcast',
                event:'lobby',
                payload: <LobbyInviteResponse>{ 
                  kind:'invite_response',
                  matchId: msg.matchId,
                  to: {userId: msg.from.userId, userName: msg.from.userName },
                  from: { userId: msg.to.userId, userName: msg.to.userName },
                  accept: true 
                }});
              this.handlers.startMatch?.(msg.matchId, { userId: this.currentUser.id, userName: this.currentUser.userName }, { userId: msg.from.userId, userName: msg.from.userName });
            }, 
            () => {
              // we are rejecting the invite
              this.lobby.send({
                type: 'broadcast',
                event: 'lobby',
                payload: <LobbyInviteResponse>{
                  kind: 'invite_response',
                  matchId: msg.matchId,
                  to: { userId: msg.from.userId, userName: msg.from.userName },
                  from: { userId: msg.to.userId, userName: msg.to.userName },
                  accept: false
                }
              });

            });
        } else if (msg.kind === 'invite_response' && msg.to.userId === this.currentUser.id) {
          if (msg.accept) {
            this.isGameHost = true;
            this.handlers.startMatch?.(msg.matchId, { userId: msg.from.userId, userName: msg.from.userName }, { userId: msg.to.userId, userName: msg.to.userName });
          } else {
            this.handlers.showInviteDeclined?.(this.currentUser.userName);
          }
        } else if (msg.kind === 'invite_cancel' && msg.to.userId === this.currentUser.id) {
          this.handlers.showInviteCancelled?.(msg.from.userName);
          //else toast('Declined');
        } else if (msg.kind === 'restart_request' && msg.to.userId === this.currentUser.id) {
          this.handlers.showRestartRequest?.(
            msg.from.userName,
            async () => {
              // Accept restart request
              this.lobby.send({
                type: 'broadcast',
                event: 'lobby',
                payload: <RestartResponse>{
                  kind: 'restart_response',
                  matchId: msg.matchId,
                  to: { userId: msg.from.userId, userName: msg.from.userName },
                  from: { userId: this.currentUser.id, userName: this.currentUser.userName },
                  accept: true
                }
              });

              // Also restart the game for the person who accepted
              // We need to call a restart handler from the main game
              this.handlers.onRestartAccepted?.();
            },
            () => {
              // Decline restart request
              this.lobby.send({
                type: 'broadcast',
                event: 'lobby',
                payload: <RestartResponse>{
                  kind: 'restart_response',
                  matchId: msg.matchId,
                  to: { userId: msg.from.userId, userName: msg.from.userName },
                  from: { userId: this.currentUser.id, userName: this.currentUser.userName },
                  accept: false
                }
              });
            }
          );
        } else if (msg.kind === 'restart_response' && msg.to.userId === this.currentUser.id) {
          if (msg.accept) {
            this.handlers.showRestartAccepted?.(msg.from.userName);
          } else {
            this.handlers.showRestartDeclined?.(msg.from.userName);
          }
        } else if (msg.kind === 'player_forfeit' && msg.to.userId === this.currentUser.id) {
          this.handlers.showOpponentQuit?.(msg.from.userName);
        }
      });

  }


  async startMatch(matchId:string) {
    this.matchId = matchId;
    // mark in-match
    this.lobby.track({
      userId:this.currentUser.id,
      userName:this.currentUser.userName,
      mode:'in_match',
      wins: this.currentUser.wins,
      losses: this.currentUser.losses,
      avgPPR: this.currentUser.avgPPR
    });

    const room = await this.repo.createLobby(`match:${matchId}`, this.currentPresenceKey);
    room.on('presence', 
            { event: 'leave' },
            ({ key, leftPresences }: { key: string, leftPresences: PresenceMeta[] }) => {
              // Check if the person who left is the opponent (not me)
              const leftUser = leftPresences?.[0] as PresenceMeta;
              if (leftUser && leftUser.userId !== this.currentUser.id) {
                this.handlers.onUserLeft?.(leftUser.userName);
              }
            }).on('broadcast', { event:'room' }, ({ payload }) => {
              const m = payload as RoomHello | StartRound | RollInput | RollResult | StateHash | TurnAck | ReadyForNext | StateSync;
              if(m.kind === 'start_round') {
                // Start round message received
              } else if (m.kind === 'roll_input') {
                this.handlers.onOpponentRoll?.(m);
              } else if (m.kind === 'turn_ack') {
                this.handlers.onTurnAck?.(m);
              } else if (m.kind === 'roll_result') {
                this.handlers.onOpponentRollResult?.(m);
              } else if (m.kind === 'ready_for_next') {
                this.handlers.onReadyForNext?.(m);
              } else if (m.kind === 'state_sync') {
                this.handlers.onStateSync?.(m);
              }
            }).subscribe(async status => {
            if (status === 'SUBSCRIBED') {
              // Track presence in the match room so leave events can be detected
              await room.track({
                userId: this.currentUser.id,
                userName: this.currentUser.userName,
                mode: 'in_match',
                wins: this.currentUser.wins,
                losses: this.currentUser.losses,
                avgPPR: this.currentUser.avgPPR
              });
              room.send({ type:'broadcast', event:'room',
                payload: <RoomHello>{ kind:'hello', matchId, userId:this.currentUser.id, roundSeed: Math.floor(Math.random()*1e9) }});
              if (this.isGameHost) {
                const tiltX =  baseTiltX + (Math.random()*2.4 - 1.2);
                room.send({ type:'broadcast', event:'room',
                  payload: <StartRound>{ kind:'start_round', round:1, tiltX, seed: Math.floor(Math.random()*1e9) }});
              }
            }
      });

    // expose a small API the controller can call
    return {
      sendRollInput: (msg: RollInput) => room.send({ type:'broadcast', event:'room', payload: msg }),
      sendRollResult:(msg: RollResult) => room.send({ type:'broadcast', event:'room', payload: msg }),
      sendStartRound:(msg: StartRound) => room.send({ type:'broadcast', event:'room', payload: msg }),
      sendTurnAck:   (msg: TurnAck)    => room.send({ type:'broadcast', event:'room', payload: msg }),
      sendReadyForNext: (msg: ReadyForNext) => room.send({ type:'broadcast', event:'room', payload: msg }),
      sendStateSync: (msg: StateSync) => room.send({ type:'broadcast', event:'room', payload: msg }),
      sendMatchMessage: (payload: any) => room.send({ type:'broadcast', event:'room', payload: payload }),
      close: async () => { 
        try { await room.untrack(); } catch {}
        await room.unsubscribe(); 
      },
      matchId: this.matchId
    };


  }  

  async updateMode(mode: PresenceMeta['mode']) {
    // update just the mode; presence merges on key
    const state = this.getSelf();
    if (!state) return;
    await this.lobby.track({ ...state, mode });
  }

  async refreshPresence() {
    // Update presence with current user data (useful when user data changes)
    if (!this.currentUser) return;
    const currentState = this.getSelf();
    await this.lobby.track({
      userId: this.currentUser.id,
      userName: this.currentUser.userName,
      mode: currentState?.mode || 'waiting',
      wins: this.currentUser.wins,
      losses: this.currentUser.losses,
      avgPPR: this.currentUser.avgPPR
    });
  }

  // /** Call this when leaving lobby or on logout */
  async leaveLobby() {
    try { await this.lobby.untrack(); } catch {}
    try { await this.lobby.unsubscribe(); } catch {}
  }

  // /** Fire an invite through the lobby broadcast */
  async sendInvite(payload: any) {
    await this.lobby.send({ type: 'broadcast', event: 'lobby', payload });
  }

  // /** Send a restart request to opponent */
  async sendRestartRequest(matchId: string, opponent: { userId: string, userName: string }) {
    const payload: RestartRequest = {
      kind: 'restart_request',
      matchId,
      from: { userId: this.currentUser.id, userName: this.currentUser.userName },
      to: opponent
    };
    await this.lobby.send({ type: 'broadcast', event: 'lobby', payload });
  }

  // /** Send forfeit notification to opponent */
  async sendPlayerForfeit(matchId: string, opponent: { userId: string, userName: string }) {
    const payload: PlayerForfeit = {
      kind: 'player_forfeit',
      matchId,
      from: { userId: this.currentUser.id, userName: this.currentUser.userName },
      to: opponent
    };
    await this.lobby.send({ type: 'broadcast', event: 'lobby', payload });
  }

  // /** Read current presence list (valid after first sync) */
  getList(): PresenceMeta[] {
    const raw = this.lobby.presenceState() as Record<string, PresenceMeta[]>;
    return Object.values(raw).flat();
  }

  // /** Convenience: find our own meta by key */
  private getSelf(): PresenceMeta | null {
    const raw = this.lobby.presenceState() as Record<string, PresenceMeta[]>;
    const arr = raw[this.currentPresenceKey];
    return (arr && arr[0]) || null;
  }

  private getSelfFromRoom(room: RealtimeChannel): PresenceMeta | null {
    const raw = room.presenceState() as Record<string, PresenceMeta[]>;
    const arr = raw[this.currentPresenceKey];
    return (arr && arr[0]) || null;
  }

}