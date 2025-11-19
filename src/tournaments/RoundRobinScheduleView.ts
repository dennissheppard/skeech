import type { MatchLiveStatus, NameResolver } from './BracketView';
import { RoundRobinMatch, RoundRobinMatchResult, BYE_USER_ID } from './RoundRobinScheduler';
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
  liveStatuses?: Record<string, MatchLiveStatus | undefined>;
  playerRecords?: Record<string, { wins: number; losses: number }>;
};

export class RoundRobinScheduleView {
  private root?: HTMLDivElement;
  private roundContainer?: HTMLDivElement;
  private roundElements: HTMLDivElement[] = [];
  private indicatorButtons: HTMLButtonElement[] = [];
  private activeRoundIndex = 0;
  private containerPaddingLeft = 0;
  private savedScrollLeft = 0;
  private roundScrollHandler = () => {
    if (!this.roundContainer || !this.roundElements.length) return;
    const { scrollLeft, clientWidth } = this.roundContainer;
    const viewportCenter = scrollLeft + clientWidth / 2;
    let closestIdx = 0;
    let closestDiff = Infinity;
    this.roundElements.forEach((el, idx) => {
      const roundCenter = (el.offsetLeft - this.containerPaddingLeft) + el.clientWidth / 2;
      const diff = Math.abs(roundCenter - viewportCenter);
      if (diff < closestDiff) {
        closestDiff = diff;
        closestIdx = idx;
      }
    });
    this.setActiveRound(closestIdx);
  };

  public mount(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'tourney-schedule-viewport';
    parent.appendChild(this.root);
  }

  public render(matches: RoundRobinMatch[], options: RoundRobinScheduleOptions = {}) {
    if (!this.root) return;
    const resolver = options.resolveName ?? ((id) => id ?? 'Unknown');
    const grouped = groupByRound(matches);
    const roundsMarkup = grouped.map(([round, rows]) => `
      <div class="tourney-schedule-round" data-round="${round}">
        <div class="tourney-schedule-round-title">Round ${round}</div>
        <div class="tourney-schedule-round-body">
          ${rows.map(match => this.renderMatch(match, resolver, options)).join('')}
        </div>
      </div>
    `).join('');
    const indicatorsMarkup = grouped.map(([,], idx) => `
      <button class="tourney-schedule-carousel-dot${idx === 0 ? ' active' : ''}" type="button" data-round-index="${idx}"></button>
    `).join('');

    // Save scroll position before cleanup
    this.saveScrollPosition();
    this.cleanupCarousel();
    this.root.innerHTML = `
      <div class="tourney-schedule-container">
        <div class="tourney-schedule-header">Schedule</div>
        <div class="tourney-schedule-rounds">
          ${roundsMarkup}
        </div>
        <div class="tourney-schedule-carousel-indicators">
          ${indicatorsMarkup}
        </div>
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
    this.setupCarousel();
    // Restore scroll position after setup
    this.restoreScrollPosition();
  }

  private renderMatch(match: RoundRobinMatch, resolver: NameResolver, options: RoundRobinScheduleOptions) {
    const currentId = options.currentUserId;
    const playerAName = formatPlayer(match.playerA, resolver);
    const playerBName = formatPlayer(match.playerB, resolver);
    const playerAIsBye = match.playerA.userId === BYE_USER_ID;
    const playerBIsBye = match.playerB.userId === BYE_USER_ID;
    const completed = !!match.result;
    const result = match.result;
    const scoreText = result ? `${result.aScore}-${result.bScore}` : '';
    const winnerId = completed ? resolveRoundRobinMatchWinner(result!, match.playerA.userId, match.playerB.userId) : null;
    const loserId = winnerId === match.playerA.userId ? match.playerB.userId : match.playerA.userId;
    const winnerScore = result ? Math.max(result.aScore, result.bScore) : 0;
    const loserScore = result ? Math.min(result.aScore, result.bScore) : 0;
    const scoreForCompletedUser = (userId: string) => {
      if (!result) return 0;
      if (winnerId && userId === winnerId) return winnerScore;
      if (winnerId && userId === loserId) return loserScore;
      return userId === match.playerA.userId ? result.aScore : result.bScore;
    };
    const matchClasses = [
      'tourney-schedule-match',
      completed ? 'completed' : 'pending',
      options.highlightMatchIndex === match.matchIndex ? 'highlighted' : '',
      (match.playerA.userId === currentId || match.playerB.userId === currentId) ? 'current-user' : ''
    ].filter(Boolean).join(' ');

    const statusKey = `${match.round}:${match.matchIndex}`;
    const liveStatus = options.liveStatuses?.[statusKey];
    const showLiveInfo = Boolean(liveStatus && !liveStatus.isFinal && liveStatus.phase !== 'over');
    const aScoreLive = liveStatus ? liveStatus.aScore : 0;
    const bScoreLive = liveStatus ? liveStatus.bScore : 0;
    const roundText = showLiveInfo && liveStatus!.round ? `Round ${liveStatus!.round}` : '';
    const ballsLeft = showLiveInfo ? Math.max(0, Math.min(liveStatus!.ballsLeft ?? 0, 12)) : 0;
    const ballDisplay = ballsLeft > 0 ? Array(ballsLeft).fill('⚪').join(' ') : '';
    const playerRecord = (userId: string) => {
      const entry = options.playerRecords?.[userId];
      return entry ? `${entry.wins}-${entry.losses}` : '';
    };
    const avatarFor = (userId: string, fallbackName: string) => options.resolveAvatar?.(userId) || avatarDataUriForName(fallbackName);
    const scoreForSide = (side: 'A' | 'B') => {
      if (completed && result) {
        const userId = side === 'A' ? match.playerA.userId : match.playerB.userId;
        return scoreForCompletedUser(userId);
      }
      return side === 'A' ? aScoreLive : bScoreLive;
    };
    const buildPlayerBlock = (side: 'A' | 'B') => {
      const isA = side === 'A';
      const userId = isA ? match.playerA.userId : match.playerB.userId;
      const name = isA ? playerAName : playerBName;
      const score = scoreForSide(side);
      const hasTurn = showLiveInfo && liveStatus!.currentPlayerSide === (isA ? 'A' : 'B');
      const recordText = completed ? playerRecord(userId) : '';
      const highlightClass = completed && winnerId === userId ? ' winner' : '';
      const turnClass = hasTurn ? ' current-turn' : '';
      const nameClass = `tourney-schedule-live-name${highlightClass}${turnClass}`;
      const recordHtml = recordText ? `<span class="tourney-schedule-record">${recordText}</span>` : '';
      return `
        <div class="tourney-schedule-live-player${turnClass}${highlightClass}">
          <img src="${avatarFor(userId, name)}" alt="${name}'s avatar" class="tourney-schedule-live-avatar" />
          <div class="tourney-schedule-live-details">
            <span class="${nameClass}">${name}</span>
            ${recordHtml}
          </div>
          <span class="tourney-schedule-live-score">${score}</span>
        </div>
      `;
    };

    const liveLine = `
      <div class="tourney-schedule-live-line${completed ? ' completed' : ''}">
        ${buildPlayerBlock('A')}
        <div class="tourney-schedule-live-separator">•</div>
        ${buildPlayerBlock('B')}
      </div>
    `;
    const liveMetaLine = showLiveInfo ? `
      <div class="tourney-schedule-live-meta-line">
        ${roundText ? `<span>${roundText}</span>` : ''}
        ${ballDisplay ? `<span>${ballDisplay}</span>` : ''}
      </div>
    ` : '';
    const fallbackMeta = !showLiveInfo && !completed ? `
      <div class="tourney-schedule-match-inner">
        ${this.renderPlayerColumn({
          userId: match.playerA.userId,
          name: playerAName,
          isBye: playerAIsBye,
          resolveAvatar: options.resolveAvatar,
          resolveTournamentPPR: options.resolveTournamentPPR
        })}
        <div class="tourney-schedule-vs">${playerAIsBye || playerBIsBye ? 'BYE' : 'vs'}</div>
        ${this.renderPlayerColumn({
          userId: match.playerB.userId,
          name: playerBName,
          isBye: playerBIsBye,
          resolveAvatar: options.resolveAvatar,
          resolveTournamentPPR: options.resolveTournamentPPR
        })}
        <div class="tourney-schedule-score ${completed ? '' : ''}">${scoreText || ''}</div>
      </div>
    ` : '';

    const statusLabel = completed ? 'Final' : (showLiveInfo ? 'Live now' : '');

    return `
      <div class="${matchClasses}${showLiveInfo || completed ? ' live' : ''}" data-match-index="${match.matchIndex}">
        ${showLiveInfo || completed ? liveLine : fallbackMeta}
        ${liveMetaLine}
        <div class="tourney-schedule-meta">
          <span>${statusLabel}</span>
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

  public updateMatches(matches: RoundRobinMatch[], options: RoundRobinScheduleOptions = {}) {
    if (!this.root) return;
    const resolver = options.resolveName ?? ((id) => id ?? 'Unknown');

    // Save current scroll position before updating
    this.saveScrollPosition();

    // Update each match element with new data
    const matchElements = this.root.querySelectorAll<HTMLElement>('[data-match-index]');
    matchElements.forEach(el => {
      const idx = Number(el.dataset.matchIndex);
      const match = matches.find(m => m.matchIndex === idx);
      if (!match) return;

      // Update the match's HTML content, preserving the element itself
      el.innerHTML = this.renderMatchContent(match, resolver, options);

      // Re-attach click handler if needed
      if (options.onMatchClick && match.playerA.userId !== BYE_USER_ID && match.playerB.userId !== BYE_USER_ID) {
        el.onclick = () => options.onMatchClick?.(match);
      }
    });

    // Restore scroll position after update
    this.restoreScrollPosition();
  }

  private renderMatchContent(match: RoundRobinMatch, resolver: NameResolver, options: RoundRobinScheduleOptions): string {
    // Return just the inner content, not the wrapper
    const currentId = options.currentUserId;
    const playerAName = formatPlayer(match.playerA, resolver);
    const playerBName = formatPlayer(match.playerB, resolver);
    const playerAIsBye = match.playerA.userId === BYE_USER_ID;
    const playerBIsBye = match.playerB.userId === BYE_USER_ID;
    const completed = !!match.result;
    const result = match.result;
    const scoreText = result ? `${result.aScore}-${result.bScore}` : '';
    const winnerId = completed ? resolveRoundRobinMatchWinner(result!, match.playerA.userId, match.playerB.userId) : null;
    const loserId = winnerId === match.playerA.userId ? match.playerB.userId : match.playerA.userId;
    const winnerScore = result ? Math.max(result.aScore, result.bScore) : 0;
    const loserScore = result ? Math.min(result.aScore, result.bScore) : 0;
    const scoreForCompletedUser = (userId: string) => {
      if (!result) return 0;
      if (winnerId && userId === winnerId) return winnerScore;
      if (winnerId && userId === loserId) return loserScore;
      return userId === match.playerA.userId ? result.aScore : result.bScore;
    };

    const statusKey = `${match.round}:${match.matchIndex}`;
    const liveStatus = options.liveStatuses?.[statusKey];
    const showLiveInfo = Boolean(liveStatus && !liveStatus.isFinal && liveStatus.phase !== 'over');
    const aScoreLive = liveStatus ? liveStatus.aScore : 0;
    const bScoreLive = liveStatus ? liveStatus.bScore : 0;
    const roundText = showLiveInfo && liveStatus!.round ? `Round ${liveStatus!.round}` : '';
    const ballsLeft = showLiveInfo ? Math.max(0, Math.min(liveStatus!.ballsLeft ?? 0, 12)) : 0;
    const ballDisplay = ballsLeft > 0 ? Array(ballsLeft).fill('⚪').join(' ') : '';
    const playerRecord = (userId: string) => {
      const entry = options.playerRecords?.[userId];
      return entry ? `${entry.wins}-${entry.losses}` : '';
    };
    const avatarFor = (userId: string, fallbackName: string) => options.resolveAvatar?.(userId) || avatarDataUriForName(fallbackName);
    const scoreForSide = (side: 'A' | 'B') => {
      if (completed && result) {
        const userId = side === 'A' ? match.playerA.userId : match.playerB.userId;
        return scoreForCompletedUser(userId);
      }
      return side === 'A' ? aScoreLive : bScoreLive;
    };
    const buildPlayerBlock = (side: 'A' | 'B') => {
      const isA = side === 'A';
      const userId = isA ? match.playerA.userId : match.playerB.userId;
      const name = isA ? playerAName : playerBName;
      const score = scoreForSide(side);
      const hasTurn = showLiveInfo && liveStatus!.currentPlayerSide === (isA ? 'A' : 'B');
      const recordText = completed ? playerRecord(userId) : '';
      const highlightClass = completed && winnerId === userId ? ' winner' : '';
      const turnClass = hasTurn ? ' current-turn' : '';
      const nameClass = `tourney-schedule-live-name${highlightClass}${turnClass}`;
      const recordHtml = recordText ? `<span class="tourney-schedule-record">${recordText}</span>` : '';
      return `
        <div class="tourney-schedule-live-player${turnClass}${highlightClass}">
          <img src="${avatarFor(userId, name)}" alt="${name}'s avatar" class="tourney-schedule-live-avatar" />
          <div class="tourney-schedule-live-details">
            <span class="${nameClass}">${name}</span>
            ${recordHtml}
          </div>
          <span class="tourney-schedule-live-score">${score}</span>
        </div>
      `;
    };

    const liveLine = `
      <div class="tourney-schedule-live-line${completed ? ' completed' : ''}">
        ${buildPlayerBlock('A')}
        <div class="tourney-schedule-live-separator">•</div>
        ${buildPlayerBlock('B')}
      </div>
    `;
    const liveMetaLine = showLiveInfo ? `
      <div class="tourney-schedule-live-meta-line">
        ${roundText ? `<span>${roundText}</span>` : ''}
        ${ballDisplay ? `<span>${ballDisplay}</span>` : ''}
      </div>
    ` : '';
    const fallbackMeta = !showLiveInfo && !completed ? `
      <div class="tourney-schedule-match-inner">
        ${this.renderPlayerColumn({
          userId: match.playerA.userId,
          name: playerAName,
          isBye: playerAIsBye,
          resolveAvatar: options.resolveAvatar,
          resolveTournamentPPR: options.resolveTournamentPPR
        })}
        <div class="tourney-schedule-vs">${playerAIsBye || playerBIsBye ? 'BYE' : 'vs'}</div>
        ${this.renderPlayerColumn({
          userId: match.playerB.userId,
          name: playerBName,
          isBye: playerBIsBye,
          resolveAvatar: options.resolveAvatar,
          resolveTournamentPPR: options.resolveTournamentPPR
        })}
        <div class="tourney-schedule-score ${completed ? '' : ''}">${scoreText || ''}</div>
      </div>
    ` : '';

    const statusLabel = completed ? 'Final' : (showLiveInfo ? 'Live now' : '');

    return `
      ${showLiveInfo || completed ? liveLine : fallbackMeta}
      ${liveMetaLine}
      <div class="tourney-schedule-meta">
        <span>${statusLabel}</span>
      </div>
    `;
  }

  private saveScrollPosition() {
    if (this.roundContainer) {
      this.savedScrollLeft = this.roundContainer.scrollLeft;
    }
  }

  private restoreScrollPosition() {
    if (this.roundContainer && this.savedScrollLeft > 0) {
      // Use requestAnimationFrame to ensure DOM is ready before scrolling
      requestAnimationFrame(() => {
        if (this.roundContainer) {
          this.roundContainer.scrollLeft = this.savedScrollLeft;
        }
      });
    }
  }

  private setupCarousel() {
    if (!this.root) return;
    this.roundContainer = this.root.querySelector('.tourney-schedule-rounds') as HTMLDivElement | undefined;
    this.roundElements = Array.from(this.roundContainer?.querySelectorAll<HTMLDivElement>('.tourney-schedule-round') ?? []);
    this.indicatorButtons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.tourney-schedule-carousel-dot'));
    if (this.roundContainer) {
      const styles = window.getComputedStyle(this.roundContainer);
      this.containerPaddingLeft = parseFloat(styles.paddingLeft || '0');
    } else {
      this.containerPaddingLeft = 0;
    }
    if (this.roundContainer) {
      this.roundContainer.addEventListener('scroll', this.roundScrollHandler);
    }
    this.indicatorButtons.forEach((btn, idx) => {
      btn.onclick = () => this.scrollToRound(idx);
      btn.setAttribute('aria-label', `Round ${idx + 1}`);
    });
    this.activeRoundIndex = 0;
    this.updateActiveDot();
  }

  private cleanupCarousel() {
    if (this.roundContainer) {
      this.roundContainer.removeEventListener('scroll', this.roundScrollHandler);
    }
    this.roundElements = [];
    this.indicatorButtons = [];
    this.activeRoundIndex = 0;
    this.roundContainer = undefined;
    this.containerPaddingLeft = 0;
  }

  private scrollToRound(index: number) {
    const target = this.roundElements[index];
    if (!target || !this.roundContainer) return;
    const containerWidth = this.roundContainer.clientWidth;
    const targetCenter = (target.offsetLeft - this.containerPaddingLeft) + target.clientWidth / 2;
    const scrollTarget = Math.max(0, targetCenter - containerWidth / 2);
    this.roundContainer.scrollTo({
      left: scrollTarget,
      behavior: 'smooth'
    });
    this.setActiveRound(index);
  }

  private setActiveRound(index: number) {
    const clamped = Math.max(0, Math.min(this.roundElements.length - 1, index));
    if (clamped === this.activeRoundIndex) return;
    this.activeRoundIndex = clamped;
    this.updateActiveDot();
  }

  private updateActiveDot() {
    this.indicatorButtons.forEach((btn, idx) => {
      btn.classList.toggle('active', idx === this.activeRoundIndex);
    });
  }

  public destroy() {
    this.cleanupCarousel();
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

function resolveRoundRobinMatchWinner(
  result: RoundRobinMatchResult,
  playerAId: string,
  playerBId: string
): string | null {
  if (result.winnerUserId === playerAId || result.winnerUserId === playerBId) {
    return result.winnerUserId;
  }
  if (result.aScore > result.bScore) return playerAId;
  if (result.bScore > result.aScore) return playerBId;
  return null;
}
