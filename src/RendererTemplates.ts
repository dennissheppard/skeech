// HTML templates for the Renderer class
// Extracted from Renderer.tsx for better maintainability

export const RendererTemplates = {
  // Basic overlay template for modals
  overlay: `<div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center"><div id="ovText" style="font-weight:700;font-size:22px;margin-bottom:8px;color:#fff"></div><div style="opacity:.85;margin-bottom:14px"></div><button id="ovBtn" class="skeech-btn" style="width:auto"></button></div>`,

  // Original lobby interface
  lobby: () => `
    <div class="skeech-lobby-wrap">
      <div class="skeech-lobby-header">
        <button id="lobbyProfile" class="skeech-btn-secondary" style="width:auto">Profile</button>
        <div class="skeech-lobby-title">Skeech</div>
        <button id="lobbyLogout" class="skeech-btn-secondary" style="width:auto">Logout</button>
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
        <button id="lobbySolo" class="skeech-btn skeech-btn-primary">Solo Game</button>
        <button id="lobbyFindMatch" class="skeech-btn skeech-btn-secondary">Find Match</button>
      </div>
    </div>
  `,

  // Skeech tracker pyramid template
  skeechTracker: () => `
    <div class="skeech-tracker-label">Skeech-Tracker</div>
    <div class="skeech-tracker">
      <div class="skeech-pyramid-row top-row">
        <div class="skeech-tracker-hole hole-5" data-hole="5"></div>
      </div>
      <div class="skeech-pyramid-row middle-row">
        <div class="skeech-tracker-hole hole-3" data-hole="3"></div>
        <div class="skeech-tracker-hole hole-3" data-hole="3"></div>
      </div>
      <div class="skeech-pyramid-row bottom-row">
        <div class="skeech-tracker-hole hole-1" data-hole="1"></div>
        <div class="skeech-tracker-hole hole-1" data-hole="1"></div>
      </div>
    </div>
  `,

  // Profile modal template
  profile: (userName: string) => `
    <div class="skeech-profile-wrap">
      <div class="skeech-profile-header">
        <div class="skeech-profile-title">Player Profile</div>
        <button id="profileClose" class="skeech-btn-secondary" style="width:auto">Close</button>
      </div>

      <div class="skeech-profile-section" id="usernameSection">
        <h3>Username</h3>
        <div id="usernameDisplay" style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
          <span id="currentUsername" style="font-size: 16px; font-weight: 500; color: #fff; min-width: 120px;">${userName}</span>
          <button id="editUsernameBtn" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Edit</button>
        </div>
        <div id="usernameEdit" style="display: none; gap: 12px; margin-bottom: 16px;">
          <input type="text" id="usernameInput" style="flex: 1; padding: 8px; border: 1px solid #444; border-radius: 4px; background: #2a2a2a; color: #fff; font-size: 14px;" maxlength="20" placeholder="Enter username">
          <button id="saveUsernameBtn" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Save</button>
          <button id="cancelUsernameBtn" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Cancel</button>
        </div>
      </div>

      <div class="skeech-profile-section skeech-profile-prefs">
        <h3>Preferences</h3>
        <div id="profilePreferences">
          <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
            <label for="backgroundColorPicker" style="min-width: 140px;">Change background color:</label>
            <input type="color" id="backgroundColorPicker" value="#1a1a1a" style="width: 50px; height: 30px; border: 1px solid #444; border-radius: 4px; background: transparent; cursor: pointer;">
            <button id="saveBackgroundColor" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Save</button>
          </div>
          <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
            <label for="ballColorPicker" style="min-width: 140px;">Change ball color:</label>
            <input type="color" id="ballColorPicker" value="#1a1a1a" style="width: 50px; height: 30px; border: 1px solid #444; border-radius: 4px; background: transparent; cursor: pointer;">
            <button id="saveBallColor" class="skeech-btn-secondary" style="width: auto; padding: 6px 12px; font-size: 12px;">Save</button>
          </div>
          <p style="opacity: 0.7; font-style: italic; margin-top: 12px;">More preferences coming soon...</p>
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
    loading: `<div style="text-align: center; opacity: 0.7;">Loading stats...</div>`,

    error: `<div style="text-align: center; color: #ff6666;">Error loading stats</div>`,

    display: (stats: any) => `
      <h3 style="color: #ffa500; margin-bottom: 10px;">Statistics</h3>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 14px;">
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
      <h3 style="color: #ffa500; margin-bottom: 10px;">Statistics</h3>
      <div style="text-align: center; opacity: 0.7;">No games played yet!</div>
    `
  },

  // Presence list row template
  presenceRow: (userName: string, isOnline: boolean) => `
    <div class="presence-item">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <span>${userName}</span>
        <span style="color: ${isOnline ? '#4CAF50' : '#999'}; font-size: 12px;">
          ${isOnline ? '● Online' : '○ Offline'}
        </span>
      </div>
    </div>
  `,

  // Quit confirmation modal
  quitConfirmation: (opponentName: string) => `
    <div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center">
      <div style="font-weight:700;font-size:22px;margin-bottom:16px;color:#fff">Forfeit Game?</div>
      <div style="opacity:.85;margin-bottom:20px;line-height:1.4;">
        You will forfeit this game and your opponent will be declared the winner. Are you sure you want to quit?
      </div>
      <div style="display:flex;gap:12px;justify-content:center;">
        <button id="confirmQuit" style="background:#ff4444;border:none;color:white;padding:10px 20px;border-radius:6px;cursor:pointer;font-weight:bold;">Yes, Forfeit</button>
        <button id="cancelQuit" style="background:#666;border:none;color:white;padding:10px 20px;border-radius:6px;cursor:pointer;">Cancel</button>
      </div>
    </div>
  `,

  // Forfeit notification modal
  forfeitNotification: (opponentName: string) => `
    <div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center">
      <div style="font-weight:700;font-size:22px;margin-bottom:8px;color:#4CAF50">You Win!</div>
      <div style="opacity:.85;margin-bottom:14px">
        <strong>${opponentName}</strong> has forfeited the game. You win!
      </div>
      <button id="forfeit-ok" class="skeech-btn" style="width:auto">Continue</button>
    </div>
  `,

  // Generic modal template
  modal: (title: string, body: string, buttonText: string = "OK") => `
    <div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center">
      <div style="font-weight:700;font-size:22px;margin-bottom:8px;color:#fff">${title}</div>
      <div style="opacity:.85;margin-bottom:14px">${body}</div>
      <button id="modalBtn" class="skeech-btn" style="width:auto">${buttonText}</button>
    </div>
  `,

  // Match searching dialog template
  matchSearching: () => `
    <div style="background:#111;padding:20px 24px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:90vw;text-align:center">
      <div style="font-weight:700;font-size:22px;margin-bottom:8px;color:#fff">Searching for Match</div>
      <div style="opacity:.85;margin-bottom:14px;line-height:1.4;">
        Looking for an opponent to play against...
      </div>
      <div style="margin-bottom:16px;">
        <div style="width: 40px; height: 40px; border: 3px solid #333; border-top: 3px solid #4CAF50; border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto;"></div>
      </div>
      <button id="cancelSearchBtn" class="skeech-btn-secondary" style="width:auto">Cancel</button>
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
    <div style="background:#111;padding:16px 20px;border:1px solid #444;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);max-width:95vw;width:100%;max-width:500px;text-align:center">
      <div style="font-weight:700;font-size:20px;margin-bottom:16px;color:#4CAF50">Match Found!</div>

      <div style="display:flex;gap:12px;margin-bottom:16px;justify-content:center;align-items:center;flex-wrap:wrap;">
        <!-- Current Player -->
        <div style="background:#222;padding:12px;border-radius:8px;flex:1;min-width:120px;max-width:150px;">
          <div style="font-weight:600;color:#4CAF50;margin-bottom:6px;font-size:14px;">You</div>
          <div style="color:#fff;font-size:15px;margin-bottom:4px;word-break:break-word;">${currentPlayer.userName}</div>
          <div style="color:#999;font-size:12px;line-height:1.3;">
            <div>W: ${currentPlayer.wins} | L: ${currentPlayer.losses}</div>
            <div>PPR: ${currentPlayer.avgPPR?.toFixed(1) || '0.0'}</div>
          </div>
        </div>

        <div style="color:#666;font-size:16px;font-weight:bold;flex-shrink:0;">VS</div>

        <!-- Opponent -->
        <div style="background:#222;padding:12px;border-radius:8px;flex:1;min-width:120px;max-width:150px;">
          <div style="font-weight:600;color:#ff6666;margin-bottom:6px;font-size:14px;">Opponent</div>
          <div style="color:#fff;font-size:15px;margin-bottom:4px;word-break:break-word;">${opponent.userName}</div>
          <div style="color:#999;font-size:12px;line-height:1.3;">
            <div>W: ${opponent.wins} | L: ${opponent.losses}</div>
            <div>PPR: ${opponent.avgPPR?.toFixed(1) || '0.0'}</div>
          </div>
        </div>
      </div>

      <div style="background:#333;padding:10px;border-radius:6px;margin-bottom:16px;">
        <div style="color:#ffa500;font-weight:600;margin-bottom:4px;font-size:14px;">Starting Player</div>
        <div style="color:#fff;font-size:15px;">${isStarting ? 'You go first!' : opponent.userName + ' goes first'}</div>
      </div>

      <button id="startMatchBtn" class="skeech-btn skeech-btn-primary" style="width:auto;padding:10px 20px;font-size:16px;">Start Game</button>
    </div>
  `
};