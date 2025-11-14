import { RoundRobinMatch, BYE_USER_ID } from './RoundRobinScheduler';
import type { NameResolver } from './BracketView';
import { avatarDataUriForName } from '../avatar';

type PlayerColumnArgs = {
  userId: string;
  name: string;
  isBye: boolean;
  resolveAvatar?: (userId?: string | null) => string | undefined;
  resolveTournamentPPR?: (userId?: string | null) => number | undefined;
};

export type RoundRobinScheduleOptions = {
  currentUserId?: string;
  resolveName?: NameResolver;
  onMatchClick?: (match: RoundRobinMatch) => void;
  highlightMatchIndex?: number;
  resolveAvatar?: (userId?: string | null) => string | undefined;
  resolveTournamentPPR?: (userId?: string | null) => number | undefined;
};

export class RoundRobinScheduleView {
  private root?: HTMLDivElement;

  public mount(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'tourney-schedule-viewport';
    parent.appendChild(this.root);
  }

  public render(matches: RoundRobinMatch[], options: RoundRobinScheduleOptions = {}) {
    if (!this.root) return;
    const resolver = options.resolveName ?? ((id) => id ?? 'Unknown');
    const grouped = groupByRound(matches);
    const html = grouped.map(([round, rows]) => `
      <div class="tourney-schedule-round">
        <div class="tourney-schedule-round-title">Round ${round}</div>
        <div class="tourney-schedule-round-body">
          ${rows.map(match => this.renderMatch(match, resolver, options)).join('')}
        </div>
      </div>
    `).join('');

    this.root.innerHTML = `
      <div class="tourney-schedule-container">
        <div class="tourney-schedule-header">Schedule</div>
        ${html}
      </div>
    `;

    if (options.onMatchClick) {
      this.root.querySelectorAll<HTMLElement>('[data-match-index]').forEach(el => {
        const idx = Number(el.dataset.matchIndex);
        const match = matches.find(m => m.matchIndex === idx);
        if (!match) return;
        if (match.playerA.userId === BYE_USER_ID || match.playerB.userId === BYE_USER_ID) return;
        el.onclick = () => options.onMatchClick?.(match);
      });
    }
  }

  private renderMatch(match: RoundRobinMatch, resolver: NameResolver, options: RoundRobinScheduleOptions) {
    const currentId = options.currentUserId;
    const playerAName = formatPlayer(match.playerA, resolver);
    const playerBName = formatPlayer(match.playerB, resolver);
    const playerAIsBye = match.playerA.userId === BYE_USER_ID;
    const playerBIsBye = match.playerB.userId === BYE_USER_ID;
    const isBye = playerAIsBye || playerBIsBye;
    const completed = !!match.result;
    const winner = match.result ? match.result.winnerUserId : null;
    const scoreText = match.result
      ? `${match.result.aScore}-${match.result.bScore}`
      : '';
    const matchClasses = [
      'tourney-schedule-match',
      completed ? 'completed' : 'pending',
      options.highlightMatchIndex === match.matchIndex ? 'highlighted' : '',
      (match.playerA.userId === currentId || match.playerB.userId === currentId) ? 'current-user' : ''
    ].filter(Boolean).join(' ');

    const playerAColumn = this.renderPlayerColumn({
      userId: match.playerA.userId,
      name: playerAName,
      isBye: playerAIsBye,
      resolveAvatar: options.resolveAvatar,
      resolveTournamentPPR: options.resolveTournamentPPR
    });
    const playerBColumn = this.renderPlayerColumn({
      userId: match.playerB.userId,
      name: playerBName,
      isBye: playerBIsBye,
      resolveAvatar: options.resolveAvatar,
      resolveTournamentPPR: options.resolveTournamentPPR
    });

    return `
      <div class="${matchClasses}" data-match-index="${match.matchIndex}">
        <div class="tourney-schedule-match-inner">
          ${playerAColumn}
          <div class="tourney-schedule-vs">${isBye ? 'BYE' : 'vs'}</div>
          ${playerBColumn}
          <div class="tourney-schedule-score ${completed ? '' : 'pending'}">${scoreText}</div>
        </div>
        <div class="tourney-schedule-meta">          
          ${winner ? `<span class="tourney-schedule-winner">Winner: ${resolver(winner)}</span>` : ''}
        </div>
      </div>
    `;
  }

  private renderPlayerColumn(args: PlayerColumnArgs): string {
    const { userId, name, isBye, resolveAvatar, resolveTournamentPPR } = args;
    if (isBye) {
      return `
        <div class="tourney-schedule-player">
          <div class="tourney-schedule-player-row">
            <span class="tourney-schedule-player-name">${name}</span>
          </div>
        </div>
      `;
    }
    const avatarSrc = resolveAvatar?.(userId) || avatarDataUriForName(name);
    const formattedPPR = formatPPR(resolveTournamentPPR?.(userId));
    return `
      <div class="tourney-schedule-player">
        <div class="tourney-schedule-player-row">
          <img class="tourney-schedule-avatar" src="${avatarSrc}" alt="${name}'s avatar" />
          <span class="tourney-schedule-player-name">${name}</span>
        </div>
        <span class="tourney-schedule-player-ppr">${formattedPPR}</span>
      </div>
    `;
  }

  public destroy() {
    if (this.root?.parentElement) {
      this.root.parentElement.removeChild(this.root);
    }
    this.root = undefined;
  }
}

function groupByRound(matches: RoundRobinMatch[]): Array<[number, RoundRobinMatch[]]> {
  const map = new Map<number, RoundRobinMatch[]>();
  matches.forEach(match => {
    const round = match.round;
    if (!map.has(round)) map.set(round, []);
    map.get(round)!.push(match);
  });
  const sorted = Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  sorted.forEach(([round, rows]) => rows.sort((a, b) => a.matchIndex - b.matchIndex));
  return sorted;
}

function formatPlayer(player: { userId: string; seed: number }, resolver: NameResolver) {
  if (player.userId === BYE_USER_ID) return 'BYE';
  return resolver(player.userId);
}

function formatPPR(value: number | undefined): string {
  if (typeof value === 'number' && isFinite(value)) {
    return `PPR ${value.toFixed(2)}`;
  }
  return 'PPR --';
}
