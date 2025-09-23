// HTML templates for the Renderer class
// Extracted from Renderer.tsx for better maintainability

export const RendererTemplates = {
  // Basic overlay template for modals
  overlay: `<div class="modal-container"><div id="ovText" class="modal-title"></div><div class="modal-body"></div><button id="ovBtn" class="skeech-btn modal-button"></button></div>`,

  // Original lobby interface
  lobby: () => `
    <div class="skeech-lobby-wrap">
      <div class="skeech-lobby-header">
        <button id="lobbyProfile" class="skeech-btn skeech-btn-secondary profile-close-btn">Profile</button>
        <div class="skeech-lobby-title">skrollrollr</div>
        <button id="lobbyLogout" class="skeech-btn skeech-btn-secondary profile-close-btn">Logout</button>
      </div>

      <div class="skeech-lobby-content">
        <div class="skeech-lobby-section">
          <h3 class="skeech-lobby-section-title">Active Games</h3>
          <div id="active-games-container"></div>
        </div>
        <div class="skeech-lobby-section">
          <h3 class="skeech-lobby-section-title">Players Online</h3>
          <div class="skeech-lobby-list" id="lobbyList" role="listbox" aria-label="Players"></div>
        </div>
      </div>

      <div class="skeech-lobby-actions">
        <button id="lobbySolo" class="skeech-btn left skeech-btn-primary">AI Challenge</button>
        <button id="lobbyFindMatch" class="skeech-btn right skeech-btn-primary">Find Match</button>
      </div>
    </div>
  `,

  

  // Profile modal template

  twoButtonDialog: (msg: string, button1Text: string, button2Text: string) => `
    <div class="two-button-dialog-container">
        <div class="dialog-message">${msg}</div>
        <div class="dialog-buttons">
            <button id="btn1" class="skeech-btn skeech-btn-secondary">${button1Text}</button>
            <button id="btn2" class="skeech-btn skeech-btn-primary">${button2Text}</button>
        </div>
    </div>
  `,

  winOverlay: (title: string, subtitle: string, scoreDisplay: string, isMultiplayer: boolean, isWinner: boolean) => `
    <div class="win-overlay-container">
        <div class="win-overlay-title ${isWinner ? 'victory' : 'defeat'}">${title}</div>
        <div class="win-overlay-subtitle">${subtitle}</div>
        <div class="win-overlay-score">${scoreDisplay}</div>
        <div class="win-overlay-buttons">
            ${isMultiplayer ? '<button id="rematchBtn" class="skeech-btn">Rematch</button>' : ''}
            <button id="playAgainBtn" class="skeech-btn">${isMultiplayer ? 'New Game' : 'Play Again'}</button>
            ${isMultiplayer ? '<button id="lobbyBtn" class="skeech-btn skeech-btn-secondary">Return to Lobby</button>' : ''}
        </div>
    </div>
  `,

  incomingInvite: (fromUserName: string) => `
    <div class="incoming-invite-container">
        <div class="dialog-title">Match Request</div>
        <div class="dialog-message"><strong>${fromUserName}</strong> wants a Skeech showdown. Accept?</div>
        <div class="dialog-buttons">
            <button id="invDecline" class="skeech-btn skeech-btn-secondary">Decline</button>
            <button id="invAccept"  class="skeech-btn skeech-btn-primary">Accept</button>
        </div>
    </div>
  `,

  restartRequest: (fromUserName: string) => `
    <div class="restart-request-container">
        <div class="dialog-title">Restart Game?</div>
        <div class="dialog-message"><strong>${fromUserName}</strong> wants to restart the current game. Do you accept?</div>
        <div class="dialog-buttons">
            <button id="acceptRestart" class="skeech-btn btn-accept">Accept</button>
            <button id="declineRestart" class="skeech-btn btn-decline">Decline</button>
        </div>
    </div>
  `,

  // Profile modal template
  profile: (userName: string) => `
    <div class="skeech-profile-wrap">
      <div class="skeech-profile-header">
        <div class="skeech-profile-title">Player Profile</div>
        <button id="profileClose" class="skeech-btn skeech-btn-secondary profile-close-btn">Close</button>
      </div>

      <div class="skeech-profile-section" id="usernameSection">
        <h3>Username</h3>
        <div id="usernameDisplay" class="username-display">
          <span id="currentUsername" class="current-username">${userName}</span>
          <button id="editUsernameBtn" class="skeech-btn skeech-btn-secondary edit-username-btn">Edit</button>
        </div>
        <div id="usernameEdit" class="username-edit">
          <input type="text" id="usernameInput" class="username-input" maxlength="20" placeholder="Enter username">
          <button id="saveUsernameBtn" class="skeech-btn skeech-btn-secondary save-username-btn">Save</button>
          <button id="cancelUsernameBtn" class="skeech-btn skeech-btn-secondary cancel-username-btn">Cancel</button>
        </div>
      </div>

      <div class="skeech-profile-section skeech-profile-prefs">
        <h3>Preferences</h3>
        <div id="profilePreferences">
          <div class="pref-item">
            <label for="backgroundColorPicker" class="pref-label">Change background color:</label>
            <input type="color" id="backgroundColorPicker" value="#1a1a1a" class="color-picker">
            <button id="saveBackgroundColor" class="skeech-btn skeech-btn-secondary save-pref-btn">Save</button>
          </div>
          <div class="pref-item">
            <label for="ballColorPicker" class="pref-label">Change ball color:</label>
            <input type="color" id="ballColorPicker" value="#1a1a1a" class="color-picker">
            <button id="saveBallColor" class="skeech-btn skeech-btn-secondary save-pref-btn">Save</button>
          </div>          
        </div>
      </div>

      <div class="skeech-profile-section skeech-profile-content">
        <h3>Statistics</h3>
        <div id="profileStats">
          <!-- Stats will be populated here -->
        </div>
      </div>
    </div>
  `,

  // Stats display template
  stats: {
    loading: `<div class="stats-loading">Loading stats...</div>`,

    error: `<div class="stats-error">Error loading stats</div>`,

    display: (stats: any) => `
      <h3 class="stats-title">Statistics</h3>
      <div class="stats-grid">
        <div><strong>Games Played:</strong> ${stats.gamesPlayed || 0}</div>
        <div><strong>Wins:</strong> ${stats.wins || 0}</div>
        <div><strong>Losses:</strong> ${stats.losses || 0}</div>
        <div><strong>Skeeches:</strong> ${stats.numOfSkeeches || 0}</div>
        <div><strong>Total Points:</strong> ${stats.pointsTotal || 0}</div>
        <div><strong>Avg PPG:</strong> ${stats.avgPPG?.toFixed(1) || '0.0'}</div>
        <div><strong>Avg PPR:</strong> ${stats.avgPPR?.toFixed(1) || '0.0'}</div>
        <div><strong>Avg RPG:</strong> ${stats.avgRPG?.toFixed(1) || '0.0'}</div>
      </div>
    `,

    empty: `
      <h3 class="stats-title">Statistics</h3>
      <div class="stats-empty">No games played yet!</div>
    `
  },

  // Presence list row template
  presenceRow: (userName: string, isOnline: boolean) => `
    <div class="presence-item">
      <div class="presence-item-inner">
        <span>${userName}</span>
        <span class="presence-status" style="color: ${isOnline ? '#4CAF50' : '#999'};">
          ${isOnline ? '● Online' : '○ Offline'}
        </span>
      </div>
    </div>
  `,

  // Quit confirmation modal
  quitConfirmation: (opponentName: string) => `
    <div class="quit-confirm-container">
      <div class="quit-confirm-title">Forfeit Game?</div>
      <div class="quit-confirm-body">
        You will forfeit this game and your opponent will be declared the winner. Are you sure you want to quit?
      </div>
      <div class="quit-confirm-actions">
        <button id="confirmQuit" class="skeech-btn quit-confirm-btn-yes">Yes, Forfeit</button>
        <button id="cancelQuit" class="skeech-btn quit-confirm-btn-no">Cancel</button>
      </div>
    </div>
  `,

  // Forfeit notification modal
  forfeitNotification: (opponentName: string) => `
    <div class="forfeit-container">
      <div class="forfeit-title">You Win!</div>
      <div class="forfeit-body">
        <strong>${opponentName}</strong> has forfeited the game. You win!
      </div>
      <button id="forfeit-ok" class="skeech-btn forfeit-ok-btn">Continue</button>
    </div>
  `,

  // Generic modal template
  modal: (title: string, body: string, buttonText: string = "OK") => `
    <div class="modal-container">
      <div class="modal-title">${title}</div>
      <div class="modal-body">${body}</div>
      <button id="modalBtn" class="skeech-btn modal-button">${buttonText}</button>
    </div>
  `,

  // Match searching dialog template
  matchSearching: () => `
    <div class="search-container">
      <div class="search-title">Searching for Match</div>
      <div class="search-body">
        Looking for an opponent to play against...
      </div>
      <div class="search-spinner-container">
        <div class="search-spinner"></div>
      </div>
      <div id="search-actions" style="display: flex; flex-direction: column; gap: 10px; align-items: center;">
        <button id="cancelSearchBtn" class="skeech-btn skeech-btn-secondary search-cancel-btn">Cancel</button>
      </div>
    </div>
    <style>
      @keyframes spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
    </style>
  `,

  // Match introduction dialog template
  matchIntroduction: (currentPlayer: any, opponent: any, isStarting: boolean) => `
    <div class="match-intro-container">
      <div class="match-intro-title">Match Found!</div>

      <div class="match-intro-players">
        <!-- Current Player -->
        <div class="match-intro-player-card">
          <div class="match-intro-player-title match-intro-player-title-you">You</div>
          <div class="match-intro-player-name">${currentPlayer.userName}</div>
          <div class="match-intro-player-stats">
            <div>W: ${currentPlayer.wins} | L: ${currentPlayer.losses}</div>
            <div>PPR: ${currentPlayer.avgPPR?.toFixed(1) || '0.0'}</div>
          </div>
        </div>

        <div class="match-intro-vs">VS</div>

        <!-- Opponent -->
        <div class="match-intro-player-card">
          <div class="match-intro-player-title match-intro-player-title-opponent">Opponent</div>
          <div class="match-intro-player-name">${opponent.userName}</div>
          <div class="match-intro-player-stats">
            <div>W: ${opponent.wins} | L: ${opponent.losses}</div>
            <div>PPR: ${opponent.avgPPR?.toFixed(1) || '0.0'}</div>
          </div>
        </div>
      </div>

      <div class="match-intro-starting-player-container">
        <div class="match-intro-starting-player-title">Starting Player</div>
        <div class="match-intro-starting-player-name">${isStarting ? 'You go first!' : opponent.userName + ' goes first'}</div>
      </div>

      <button id="startMatchBtn" class="skeech-btn skeech-btn-primary match-intro-start-btn">Start Game</button>
    </div>
  `
};