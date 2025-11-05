// Lightweight, DOM-only view for the Tournament Registration/Bracket/Results screen
import { BracketView, BracketData, NameResolver, MatchLiveStatus } from './BracketView';

export type TournamentPlayerVM = {
  userId: string;
  userName: string;
  profileImageUrl?: string | null;
  seed?: number | null;
  isHost?: boolean;
};

export type TournamentLobbyViewHandlers = {
  onStart?: () => void;
  onLeave?: () => void;
  onBack?: () => void;
  onCancel?: () => void;
  onMatchClick?: (info: { round: number; matchIndex: number; aUserId?: string | null; bUserId?: string | null; result?: { aScore?: number; bScore?: number } | null }) => void;
  onShowBracket?: () => void;
  onShowLeaderboard?: () => void;
  onRefresh?: () => void;
};

export class TournamentLobbyView {
  private root!: HTMLDivElement;
  private listEl!: HTMLDivElement;
  private countEl!: HTMLDivElement;
  private codeEl!: HTMLDivElement;
  private bracketHost!: HTMLDivElement;
  private leaderboardHost!: HTMLDivElement;
  private bracketView: BracketView | null = null;
  private startBtn!: HTMLButtonElement | null;
  private leaveBtn!: HTMLButtonElement | null;
  private backBtn!: HTMLButtonElement | null;
  private cancelBtn!: HTMLButtonElement | null;
  private refreshBtn!: HTMLButtonElement | null;
  private leftToggle!: HTMLDivElement | null;
  private rightToggle!: HTMLDivElement | null;
  private roundBar!: HTMLDivElement | null;
  private roundLabel!: HTMLDivElement | null;
  private leftToggleLabel!: HTMLSpanElement | null;
  private rightToggleLabel!: HTMLSpanElement | null;

  constructor(private handlers: TournamentLobbyViewHandlers) {}

  public setToggleLabels(leftText: string, rightText: string) {
    if (this.leftToggleLabel) this.leftToggleLabel.textContent = leftText;
    if (this.rightToggleLabel) this.rightToggleLabel.textContent = rightText;
  }

  public show(params: { tournamentName: string; isCreator: boolean; players: TournamentPlayerVM[]; code?: string; hidePlayerList?: boolean; status?: 'registration' | 'in_progress' | 'completed' }) {
    this.root = document.createElement('div');
    this.root.id = 'tourney-lobby';
    this.root.innerHTML = this.template(params.tournamentName, params.isCreator, params.code);
    document.body.appendChild(this.root);

    this.listEl = this.root.querySelector('#tourneyLobbyList') as HTMLDivElement;
    this.countEl = this.root.querySelector('#tourneyPlayerCount') as HTMLDivElement;
    this.codeEl = this.root.querySelector('#tourneyCode') as HTMLDivElement;
    this.bracketHost = this.root.querySelector('#tourneyBracket') as HTMLDivElement;
    this.leaderboardHost = this.root.querySelector('#tourneyLeaderboard') as HTMLDivElement;
    this.startBtn = this.root.querySelector('#tourneyStartBtn') as HTMLButtonElement | null;
    this.leaveBtn = this.root.querySelector('#tourneyLeaveBtn') as HTMLButtonElement | null;
    this.backBtn = this.root.querySelector('#tourneyBackBtn') as HTMLButtonElement | null;
    this.cancelBtn = this.root.querySelector('#tourneyCancelBtn') as HTMLButtonElement | null;
    this.refreshBtn = this.root.querySelector('#tourneyRefreshBtn') as HTMLButtonElement | null;

    if (this.startBtn) this.startBtn.onclick = () => this.handlers.onStart?.();
    if (this.leaveBtn) this.leaveBtn.onclick = () => this.handlers.onLeave?.();
    if (this.backBtn) this.backBtn.onclick = () => this.handlers.onBack?.();
    if (this.cancelBtn) this.cancelBtn.onclick = () => this.handlers.onCancel?.();
    if (this.refreshBtn) this.refreshBtn.onclick = () => this.handlers.onRefresh?.();

    // Hide actions based on phase: only show Start/Cancel during registration; don't allow Leave after start
    const phase = params.status || 'registration';
    if (phase !== 'registration') {
      if (this.startBtn) this.startBtn.style.display = 'none';
      if (this.cancelBtn) this.cancelBtn.style.display = 'none';
      if (this.leaveBtn) this.leaveBtn.style.display = 'none';
      if (this.refreshBtn) this.refreshBtn.style.display = 'none';
      // Hide join code - no longer needed after tournament starts
      if (this.codeEl) this.codeEl.style.display = 'none';
    }

    // Insert compact toggle bar under header
    const oldToggle = this.root.querySelector('.tourney-toggle') as HTMLDivElement | null;
    if (oldToggle) oldToggle.style.display = 'none';
    const headerEl = this.root.querySelector('.tourney-lobby-header') as HTMLDivElement | null;
    if (headerEl) {
      const bar = document.createElement('div');
      bar.id = 'tourneyRoundAndToggle';
      bar.style.display = 'flex';
      bar.style.alignItems = 'center';
      bar.style.justifyContent = 'flex-end';
      bar.style.margin = '4px 0 6px 0';
      bar.innerHTML = `
        <div style="display:flex; align-items:center;">
          <span id="tourneyToggleLeftLabel" class="lobby-toggle-label">Bracket</span>
          <div class="lobby-toggle-container">
            <div id="tourneyToggleBracketPill" class="lobby-toggle selected"></div>
            <div id="tourneyToggleLeaderboardPill" class="lobby-toggle"></div>
          </div>
          <span id="tourneyToggleRightLabel" class="lobby-toggle-label">Leaderboard</span>
        </div>
      `;
      headerEl.insertAdjacentElement('afterend', bar);
    }

    // Bind pill toggles
    this.leftToggle = this.root.querySelector('#tourneyToggleBracketPill') as HTMLDivElement | null;
    this.rightToggle = this.root.querySelector('#tourneyToggleLeaderboardPill') as HTMLDivElement | null;
    this.roundBar = this.root.querySelector('#tourneyRoundAndToggle') as HTMLDivElement | null;

    // Hide toggle bar during registration phase
    if (phase === 'registration' && this.roundBar) {
      this.roundBar.style.display = 'none';
    }
    this.roundLabel = this.root.querySelector('#tourneyPlayerCount') as HTMLDivElement | null; // reuse label
    this.leftToggleLabel = this.root.querySelector('#tourneyToggleLeftLabel') as HTMLSpanElement | null;
    this.rightToggleLabel = this.root.querySelector('#tourneyToggleRightLabel') as HTMLSpanElement | null;

    if (this.leftToggle) this.leftToggle.onclick = () => {
      if (!this.leftToggle!.classList.contains('selected')) {
        this.leftToggle!.classList.add('selected');
        this.rightToggle?.classList.remove('selected');
        if (this.bracketHost) this.bracketHost.style.display = 'block';
        if (this.leaderboardHost) this.leaderboardHost.style.display = 'none';
        this.handlers.onShowBracket?.();
      }
    };
    if (this.rightToggle) this.rightToggle.onclick = () => {
      if (!this.rightToggle!.classList.contains('selected')) {
        this.rightToggle!.classList.add('selected');
        this.leftToggle?.classList.remove('selected');
        if (this.bracketHost) this.bracketHost.style.display = 'none';
        if (this.leaderboardHost) this.leaderboardHost.style.display = 'block';
        this.handlers.onShowLeaderboard?.();
      }
    };

    if (params.hidePlayerList && this.listEl) {
      this.listEl.style.display = 'none';
    }

    this.updatePlayers(params.players);
  }

  public updatePlayers(players: TournamentPlayerVM[]) {
    if (!this.listEl || !this.countEl) return;
    this.countEl.textContent = `${players.length} player${players.length === 1 ? '' : 's'} registered`;
    this.listEl.innerHTML = players.map(p => this.playerRow(p)).join('');
  }

  public destroy() {
    if (this.root && this.root.parentElement) {
      this.root.parentElement.removeChild(this.root);
    }
  }

  public showBracket(bracket: BracketData, currentRound: number, currentUserId?: string, resolveName?: NameResolver, focus?: { round: number; matchIndex?: number }, statuses?: Record<string, MatchLiveStatus | undefined>, isCompleted?: boolean) {
    if (!this.bracketHost) return;
    if (this.listEl) this.listEl.style.display = 'none';
    this.bracketHost.style.display = 'block';
    if (this.leaderboardHost) this.leaderboardHost.style.display = 'none';

    // When showing the bracket, update header/actions to in-progress state
    if (this.startBtn) this.startBtn.style.display = 'none';
    if (this.cancelBtn) this.cancelBtn.style.display = 'none';
    if (this.leaveBtn) this.leaveBtn.style.display = 'none';
    if (this.refreshBtn) this.refreshBtn.style.display = 'none';
    if (this.codeEl) this.codeEl.style.display = 'none';

    // Toggle + round label
    this.leftToggle?.classList.add('selected');
    this.rightToggle?.classList.remove('selected');
    if (this.roundLabel) {
      const totalRounds = bracket.rounds.length;
      const matchesInRound = bracket.rounds.find(r => r.round === currentRound)?.matches.length || 0;
      let title = isCompleted ? 'Completed' : `Round ${currentRound}`;
      if (!isCompleted) {
        if (matchesInRound === 1 && currentRound === totalRounds) title = 'Championship';
        else if (matchesInRound === 2 && currentRound === totalRounds - 1) title = 'Semi-Finals';
      }
      this.roundLabel.textContent = title;
    }

    // Clear previous bracket content to avoid duplicate mounts
    try { this.bracketHost.innerHTML = ''; } catch {}
    const view = new BracketView();
    this.bracketView = view;
    view.mount(this.bracketHost);
    if (this.handlers.onMatchClick) view.setOnMatchClick(this.handlers.onMatchClick);
    view.render(bracket, currentRound, currentUserId, resolveName, statuses);
    if (focus?.round && focus.matchIndex) {
      (view as any).focusMatch?.(focus.round, focus.matchIndex);
    } else {
      view.focusRound(currentRound);
    }
  }

  public showLeaderboard(rows: Array<{ userName: string; ppr: number; isMe?: boolean }>) {
    if (!this.leaderboardHost) return;
    if (this.listEl) this.listEl.style.display = 'none';
    if (this.bracketHost) this.bracketHost.style.display = 'none';
    this.leaderboardHost.style.display = 'block';
    // Hide registration-only labels in non-registration phases
    if (this.countEl) this.countEl.style.display = 'none';
    if (this.codeEl) this.codeEl.style.display = 'none';
    this.rightToggle?.classList.add('selected');
    this.leftToggle?.classList.remove('selected');

    const list = document.createElement('div');
    list.style.display = 'flex';
    list.style.flexDirection = 'column';
    list.style.gap = '6px';
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.fontWeight = '700';
    header.innerHTML = `<div>Player</div><div>PPR</div>`;
    list.appendChild(header);
    rows.sort((a,b)=> b.ppr - a.ppr);
    for (const r of rows) {
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.fontFamily = 'monospace';
      const nameHtml = r.isMe ? `<strong style="color:#ffd700">* ${r.userName}</strong>` : r.userName;
      const pprHtml = r.isMe ? `<strong style="color:#ffd700">${r.ppr.toFixed(2)}</strong>` : r.ppr.toFixed(2);
      row.innerHTML = `<div>${nameHtml}</div><div>${pprHtml}</div>`;
      list.appendChild(row);
    }
    this.leaderboardHost.innerHTML = '';
    this.leaderboardHost.appendChild(list);
  }

  public showLeaderboardLoading() {
    if (!this.leaderboardHost) return;
    if (this.listEl) this.listEl.style.display = 'none';
    if (this.bracketHost) this.bracketHost.style.display = 'none';
    this.leaderboardHost.style.display = 'block';
    this.rightToggle?.classList.add('selected');
    this.leftToggle?.classList.remove('selected');

    const container = document.createElement('div');
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.alignItems = 'center';
    container.style.justifyContent = 'center';
    container.style.padding = '24px 0';
    container.innerHTML = `
      <div class="search-spinner-container"><div class="search-spinner"></div></div>
      <div style="opacity:.75; font-size:14px;">Loading leaderboard...</div>
    `;
    this.leaderboardHost.innerHTML = '';
    this.leaderboardHost.appendChild(container);
  }

  public showLeaderboardWithPodium(
    podium: { first?: any; second?: any; third?: any },
    rows: Array<{ userName: string; ppr: number; isMe?: boolean }>,
    awards?: Array<{ label: string; winner?: string; value?: string }>
  ) {
    if (!this.leaderboardHost) return;
    if (this.listEl) this.listEl.style.display = 'none';
    if (this.bracketHost) this.bracketHost.style.display = 'none';
    this.leaderboardHost.style.display = 'block';
    // Hide registration-only labels in non-registration phases
    if (this.countEl) this.countEl.style.display = 'none';
    if (this.codeEl) this.codeEl.style.display = 'none';
    this.rightToggle?.classList.add('selected');
    this.leftToggle?.classList.remove('selected');

    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '12px';
    const hasPodium = !!(podium?.first?.name || podium?.second?.name || podium?.third?.name);

    const podiumTitle = document.createElement('div');
    if (!hasPodium) podiumTitle.style.display = 'none';
    podiumTitle.textContent = 'Tournament Champion 🏆';
    podiumTitle.style.fontWeight = '700';
    podiumTitle.style.fontSize = '16px';
    podiumTitle.style.opacity = '0.9';
    podiumTitle.style.letterSpacing = '0.5px';

    const podiumWrap = document.createElement('div');
    if (!hasPodium) podiumWrap.style.display = 'none';
    podiumWrap.style.display = 'grid';
    podiumWrap.style.gridTemplateColumns = '1fr 1fr 1fr';
    podiumWrap.style.alignItems = 'end';
    podiumWrap.style.gap = '12px';
    podiumWrap.style.padding = '4px 6px';
    podiumWrap.style.marginTop = '10px';

    const makeBlock = (labelOrObj: any, place: 'first'|'second'|'third') => {
      const label = typeof labelOrObj === 'string' ? (labelOrObj || '') : (labelOrObj?.name || '');
      const avatar = typeof labelOrObj === 'object' ? (labelOrObj?.avatar || '') : '';
      const block = document.createElement('div');
      block.style.display = 'flex';
      block.style.flexDirection = 'column';
      block.style.alignItems = 'center';
      block.style.justifyContent = 'flex-end';
      block.style.position = 'relative';
      const bar = document.createElement('div');
      const heights: Record<string,string> = { first: '120px', second: '90px', third: '70px' };
      bar.style.height = heights[place];
      bar.style.width = '85%';
      bar.style.background = 'rgba(255,255,255,0.06)';
      bar.style.border = '1px solid #444';
      bar.style.borderRadius = '8px 8px 0 0';
      bar.style.display = 'flex';
      bar.style.alignItems = 'flex-end';
      bar.style.justifyContent = 'center';
      bar.style.padding = '6px 4px';
      const placeEl = document.createElement('div');
      placeEl.style.opacity = '0.95';
      placeEl.style.fontSize = '13px';
      placeEl.style.fontWeight = '700';
      placeEl.style.paddingBottom = '2px';
      placeEl.textContent = place === 'first' ? '🥇 1st' : place === 'second' ? '🥈 2nd' : '🥉 3rd';
      bar.appendChild(placeEl);
      block.appendChild(bar);

      const nameEl = document.createElement('div');
      nameEl.style.fontWeight = '700';
      nameEl.style.fontSize = '14px';
      nameEl.style.textAlign = 'center';
      nameEl.style.padding = '2px 6px';
      nameEl.style.background = 'transparent';
      nameEl.style.borderRadius = '10px';
      nameEl.style.position = 'absolute';
      nameEl.style.bottom = `calc(${heights[place]} + 12px)`;
      nameEl.style.maxWidth = '90%';
      nameEl.style.whiteSpace = 'nowrap';
      nameEl.style.overflow = 'hidden';
      nameEl.style.textOverflow = 'ellipsis';
      if (avatar) {
        const img = document.createElement('img');
        img.src = avatar;
        img.alt = label;
        img.style.width = '20px';
        img.style.height = '20px';
        img.style.borderRadius = '50%';
        img.style.objectFit = 'cover';
        img.style.marginRight = '6px';
        nameEl.appendChild(img);
      }
      const nameText = document.createElement('span');
      nameText.textContent = label || '';
      nameEl.appendChild(nameText);
      block.appendChild(nameEl);
      return block;
    };

    podiumWrap.appendChild(makeBlock(podium.second || '', 'second'));
    podiumWrap.appendChild(makeBlock(podium.first || '', 'first'));
    podiumWrap.appendChild(makeBlock(podium.third || '', 'third'));

    const divider = document.createElement('div');
    divider.style.height = '1px';
    divider.style.background = 'rgba(255,255,255,0.12)';
    divider.style.margin = '4px 0 2px 0';

    // Awards (optional)
    let awardsEl: HTMLDivElement | null = null;
    if (awards && awards.length) {
      awardsEl = document.createElement('div');
      const title = document.createElement('div');
      title.textContent = 'Awards';
      title.style.fontWeight = '700';
      title.style.margin = '8px 0 4px 0';
      awardsEl.appendChild(title);

      // Create table-like structure with subtle borders
      const table = document.createElement('div');
      table.style.display = 'flex';
      table.style.flexDirection = 'column';
      table.style.border = '1px solid rgba(255,255,255,0.1)';
      table.style.borderRadius = '4px';
      table.style.overflow = 'hidden';

      for (let i = 0; i < awards.length; i++) {
        const a = awards[i];
        const row = document.createElement('div');
        row.style.display = 'grid';
        row.style.gridTemplateColumns = '1fr 1fr 120px';
        row.style.gap = '12px';
        row.style.padding = '8px 12px';
        row.style.alignItems = 'center';

        // Add subtle border between rows (not on last row)
        if (i < awards.length - 1) {
          row.style.borderBottom = '1px solid rgba(255,255,255,0.08)';
        }

        const category = document.createElement('div');
        category.textContent = a.label;
        category.style.opacity = '0.85';
        category.style.fontSize = '14px';

        const winner = document.createElement('div');
        winner.textContent = a.winner || '';
        winner.style.fontWeight = '600';
        winner.style.fontSize = '14px';

        const value = document.createElement('div');
        value.textContent = a.value || '';
        value.style.fontFamily = 'monospace';
        value.style.fontSize = '14px';
        value.style.textAlign = 'right';
        value.style.opacity = '0.9';

        row.appendChild(category);
        row.appendChild(winner);
        row.appendChild(value);
        table.appendChild(row);
      }

      awardsEl.appendChild(table);
    }

    const list = document.createElement('div');
    list.style.display = 'flex';
    list.style.flexDirection = 'column';
    list.style.gap = '6px';
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.fontWeight = '700';
    header.innerHTML = `<div>Player</div><div>PPR</div>`;
    list.appendChild(header);
    rows.sort((a,b)=> b.ppr - a.ppr);
    for (const r of rows) {
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.fontFamily = 'monospace';
      const nameHtml = r.isMe ? `<strong style="color:#ffd700">* ${r.userName}</strong>` : r.userName;
      const pprHtml = r.isMe ? `<strong style="color:#ffd700">${r.ppr.toFixed(2)}</strong>` : r.ppr.toFixed(2);
      row.innerHTML = `<div>${nameHtml}</div><div>${pprHtml}</div>`;
      list.appendChild(row);
    }

    wrap.appendChild(podiumTitle);
    wrap.appendChild(podiumWrap);
    if (awardsEl) {
      wrap.appendChild(divider.cloneNode(true) as HTMLDivElement);
      wrap.appendChild(awardsEl);
    }
    wrap.appendChild(divider);
    wrap.appendChild(list);

    this.leaderboardHost.innerHTML = '';
    this.leaderboardHost.appendChild(wrap);
  }

  private playerRow(p: TournamentPlayerVM): string {
    const seed = p.seed ?? '';
    const img = p.profileImageUrl ? `<img class="tourney-avatar" src="${p.profileImageUrl}" alt="${p.userName}" />` : `<div class="tourney-avatar placeholder"></div>`;
    const host = p.isHost ? `<span class="tourney-host-badge" title="Host">★</span>` : '';
    return `
      <div class="tourney-player-row">
        <div class="tourney-seed">${host}${seed}</div>
        ${img}
        <div class="tourney-name">${p.userName}</div>
      </div>
    `;
  }

  private template(tournamentName: string, isCreator: boolean, code?: string) {
    const actions = isCreator
      ? `
          <button id="tourneyCancelBtn" class="skeech-btn-icon"><div class="icon">❌</div><div class="text">Cancel Tournament</div></button>
          <button id="tourneyBackBtn" class="skeech-btn-icon"><div class="icon">↩️</div><div class="text">Back to Lobby</div></button>
          <button id="tourneyStartBtn" class="skeech-btn-icon skeech-btn-primary"><div class="icon">▶️</div><div class="text">Start Tournament</div></button>
        `
      : `
          <button id="tourneyLeaveBtn" class="skeech-btn-icon"><div class="icon">🚪</div><div class="text">Leave Tournament</div></button>
          <button id="tourneyBackBtn" class="skeech-btn-icon"><div class="icon">↩️</div><div class="text">Back to Lobby</div></button>
        `;
    return `
      <div class="tourney-lobby-wrap">
        <div class="tourney-lobby-header">
          <div class="tourney-lobby-title">${tournamentName}</div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <div style="flex: 1;">
              <div id="tourneyPlayerCount" class="tourney-player-count"></div>
              ${code ? `<div id="tourneyCode" class="tourney-code">Code: <strong>${code}</strong></div>` : '<div id="tourneyCode" class="tourney-code"></div>'}
            </div>
            <button id="tourneyRefreshBtn" class="skeech-btn-icon" style="padding: 4px 8px; font-size: 18px;" title="Refresh player list">🔄</button>
          </div>
        </div>
        <div id="tourneyLobbyList" class="tourney-lobby-list"></div>
        <div id="tourneyBracket" class="tourney-bracket-viewport" style="display:none"></div>
        <div id="tourneyLeaderboard" class="tourney-leaderboard" style="display:none"></div>
        <div class="tourney-lobby-actions">${actions}</div>
      </div>
    `;
  }
}




