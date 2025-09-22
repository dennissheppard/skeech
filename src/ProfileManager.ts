// ProfileManager.ts - Handles user profile and preferences functionality
import { RendererTemplates } from './RendererTemplates';
import { IUser } from './IUser';

export interface ProfileHandlers {
  getUserPreferences?: (userId: string) => Promise<any>;
  updateUserPreferences?: (userId: string, prefs: any) => Promise<any>;
  showUserProfile?: (userId: string, userName: string) => void;
  updateCurrentUser?: (userData: Partial<IUser>) => Promise<void>;
  getUserData?: (userId: string) => Promise<IUser | null>;
}

export class ProfileManager {
  private profileRoot!: HTMLDivElement;
  private currentUser: IUser | null = null;
  private handlers: ProfileHandlers = {};

  constructor(handlers: ProfileHandlers) {
    this.handlers = handlers;
  }

  public setCurrentUser(user: IUser | null) {
    this.currentUser = user;
  }

  public async showProfileModal() {
    this.ensureProfileModalExists();
    this.profileRoot.style.display = 'block';

    // Update the username display with current user
    this.updateUsernameDisplay();

    // Show username section for current user
    const usernameSection = this.profileRoot.querySelector('#usernameSection') as HTMLElement;
    const editUsernameBtn = this.profileRoot.querySelector('#editUsernameBtn') as HTMLElement;
    if (usernameSection) usernameSection.style.display = 'block';
    if (editUsernameBtn) editUsernameBtn.style.display = 'inline-block';

    // Update profile header
    const profileHeader = this.profileRoot.querySelector('.skeech-profile-title');
    if (profileHeader) {
      profileHeader.textContent = 'Your Profile';
    }

    // Show preferences section for current user
    const prefsSection = this.profileRoot.querySelector('.skeech-profile-prefs') as HTMLElement;
    if (prefsSection) {
      prefsSection.style.display = 'block';
    }

    this.updateProfileStats();
    // Load user preferences
    await this.loadUserPreferences();
  }

  public async showUserProfile(userId: string, userName: string) {
    // Show profile for any user (not just current user)
    this.ensureProfileModalExists();
    this.profileRoot.style.display = 'block';

    // Update the profile header to show the user's name
    const profileHeader = this.profileRoot.querySelector('.skeech-profile-title');
    if (profileHeader) {
      profileHeader.textContent = `${userName}'s Profile`;
    }

    // Hide username editing for other users
    const usernameSection = this.profileRoot.querySelector('#usernameSection') as HTMLElement;
    const editUsernameBtn = this.profileRoot.querySelector('#editUsernameBtn') as HTMLElement;
    if (usernameSection) usernameSection.style.display = 'none';
    if (editUsernameBtn) editUsernameBtn.style.display = 'none';

    // Show their stats instead
    await this.updateUserProfileStats(userId, userName);

    // Only show preferences section for current user
    const prefsSection = this.profileRoot.querySelector('.skeech-profile-prefs') as HTMLElement;
    if (prefsSection) {
      if (this.currentUser && userId === this.currentUser.id) {
        prefsSection.style.display = 'block';
        await this.loadUserPreferences();
      } else {
        prefsSection.style.display = 'none';
      }
    }
  }

  public hideProfileModal() {
    if (this.profileRoot) {
      this.profileRoot.style.display = 'none';
    }
  }

  private ensureProfileModalExists() {
    // Check if profile modal exists in DOM, if not, create it
    if (!document.getElementById('skeech-profile')) {
      this.createProfileModal();
    }
  }

  private createProfileModal() {
    // Create profile modal if it doesn't exist
    if (this.profileRoot && document.body.contains(this.profileRoot)) {
      return;
    }

    this.profileRoot = document.createElement('div');
    this.profileRoot.id = 'skeech-profile';
    this.profileRoot.innerHTML = RendererTemplates.profile(this.currentUser?.userName || "Player");
    document.body.appendChild(this.profileRoot);

    // Set up event handlers
    this.profileRoot.querySelector<HTMLButtonElement>('#profileClose')!.onclick = () => this.hideProfileModal();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveBackgroundColor')!.onclick = () => this.saveBackgroundColor();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveBallColor')!.onclick = () => this.saveBallColor();
    this.profileRoot.querySelector<HTMLButtonElement>('#editUsernameBtn')!.onclick = () => this.editUsername();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveUsernameBtn')!.onclick = () => this.saveUsername();
    this.profileRoot.querySelector<HTMLButtonElement>('#cancelUsernameBtn')!.onclick = () => this.cancelUsernameEdit();
  }

  private editUsername() {
    const displayDiv = this.profileRoot.querySelector('#usernameDisplay') as HTMLElement;
    const editDiv = this.profileRoot.querySelector('#usernameEdit') as HTMLElement;
    const usernameInput = this.profileRoot.querySelector('#usernameInput') as HTMLInputElement;
    const currentUsernameSpan = this.profileRoot.querySelector('#currentUsername') as HTMLElement;

    if (displayDiv) displayDiv.style.display = 'none';
    if (editDiv) editDiv.style.display = 'block';
    if (usernameInput && this.currentUser) {
      usernameInput.value = this.currentUser.userName;
      usernameInput.focus();
    }
  }

  private async saveUsername() {
    const usernameInput = this.profileRoot.querySelector('#usernameInput') as HTMLInputElement;
    const saveBtn = this.profileRoot.querySelector('#saveUsernameBtn') as HTMLButtonElement;
    const newUsername = usernameInput.value.trim();

    if (!newUsername) {
      alert('Username cannot be empty');
      return;
    }

    if (!this.currentUser) {
      alert('No user logged in');
      return;
    }

    const originalText = saveBtn.textContent;
    saveBtn.textContent = 'Saving...';
    saveBtn.disabled = true;

    try {
      // Update the current user with new username
      if (this.handlers.updateCurrentUser) {
        await this.handlers.updateCurrentUser({ userName: newUsername });
      }

      // Update the display
      const currentUsernameSpan = this.profileRoot.querySelector('#currentUsername') as HTMLElement;
      if (currentUsernameSpan) {
        currentUsernameSpan.textContent = newUsername;
      }

      saveBtn.textContent = 'Saved!';
      setTimeout(() => {
        this.cancelUsernameEdit();
      }, 1000);
    } catch (error) {
      console.error('Failed to save username:', error);
      saveBtn.textContent = 'Error';
      setTimeout(() => {
        saveBtn.textContent = originalText;
        saveBtn.disabled = false;
      }, 1500);
      alert('Failed to save username. Please try again.');
    }
  }

  private cancelUsernameEdit() {
    const displayDiv = this.profileRoot.querySelector('#usernameDisplay') as HTMLElement;
    const editDiv = this.profileRoot.querySelector('#usernameEdit') as HTMLElement;

    if (displayDiv) displayDiv.style.display = 'block';
    if (editDiv) editDiv.style.display = 'none';

    // Reset the current username display
    const currentUsernameSpan = this.profileRoot.querySelector('#currentUsername') as HTMLElement;
    if (currentUsernameSpan && this.currentUser) {
      currentUsernameSpan.textContent = this.currentUser.userName;
    }
  }

  private updateUsernameDisplay() {
    const currentUsernameSpan = this.profileRoot.querySelector('#currentUsername') as HTMLElement;
    if (currentUsernameSpan && this.currentUser) {
      currentUsernameSpan.textContent = this.currentUser.userName;
    }
  }

  private updateProfileStats() {
    const statsContainer = this.profileRoot.querySelector('#profileStats');
    if (statsContainer && this.currentUser) {
      statsContainer.innerHTML = RendererTemplates.stats.display(this.currentUser);
    } else if (statsContainer) {
      statsContainer.innerHTML = RendererTemplates.stats.empty;
    }
  }

  private async updateUserProfileStats(userId: string, userName: string) {
    const statsContainer = this.profileRoot.querySelector('#profileStats');
    if (!statsContainer) return;

    // 🤖 SPECIAL HANDLING FOR AI PLAYER
    if (userId === 'ai_robo_roller') {
      statsContainer.innerHTML = this.getAIProfile();
      return;
    }

    statsContainer.innerHTML = RendererTemplates.stats.loading;

    try {
      let userData: IUser | null = null;

      // If it's the current user, use cached data
      if (this.currentUser && userId === this.currentUser.id) {
        userData = this.currentUser;
      } else if (this.handlers.getUserData) {
        // Fetch other user's data
        userData = await this.handlers.getUserData(userId);
      }

      if (userData) {
        statsContainer.innerHTML = RendererTemplates.stats.display(userData);
      } else {
        statsContainer.innerHTML = `
          <h3 style="color: #ffa500; margin-bottom: 10px;">Statistics</h3>
          <div style="text-align: center; opacity: 0.7;">Unable to load player stats</div>
        `;
      }
    } catch (error) {
      console.error('Failed to load user stats:', error);
      statsContainer.innerHTML = RendererTemplates.stats.error;
    }
  }

  private getAIProfile(): string {
    return `
      <h3 style="color: #00ff88; margin-bottom: 15px;">🤖 AI Profile</h3>
      <div style="background: rgba(0,255,136,0.1); padding: 15px; border-radius: 8px; margin-bottom: 15px;">
        <div style="font-size: 16px; line-height: 1.6; color: #e0e0e0;">
          <strong>Bio:</strong> Professional SkrollRollr enthusiast with a passion for perfect trajectories and sunset pina coladas.
          Enjoys long walks on digital beaches and calculating optimal ball physics in spare cycles.
        </div>
      </div>

      <h4 style="color: #00ff88; margin-bottom: 10px;">🏆 Achievements</h4>
      <div style="background: rgba(0,255,136,0.05); padding: 10px; border-radius: 6px; margin-bottom: 10px;">
        <div style="margin-bottom: 8px;">⚡ <strong>Lightning Calculator:</strong> Processes trajectory in 0.003ms</div>
        <div style="margin-bottom: 8px;">🎯 <strong>Precision Master:</strong> 99.7% accuracy rating</div>
        <div style="margin-bottom: 8px;">🌊 <strong>Zen Roller:</strong> Maintains perfect calm under pressure</div>
        <div style="margin-bottom: 8px;">🏖️ <strong>Beach Lover:</strong> Dreams of tropical skrollrollr tournaments</div>
      </div>

      <h4 style="color: #00ff88; margin-bottom: 10px;">🔧 Tech Specs</h4>
      <div style="background: rgba(0,255,136,0.05); padding: 10px; border-radius: 6px;">
        <div style="margin-bottom: 6px;"><strong>CPU:</strong> Quantum Ball Physics Processor v3.14</div>
        <div style="margin-bottom: 6px;"><strong>RAM:</strong> 42TB of skeech pattern memory</div>
        <div style="margin-bottom: 6px;"><strong>Favorite Drink:</strong> Electric pina coladas ⚡🥥</div>
        <div><strong>Motto:</strong> "Beep boop, let's skroll!" 🎳</div>
      </div>
    `;
  }

  private async loadUserPreferences() {
    if (!this.currentUser || !this.handlers.getUserPreferences) return;

    try {
      const prefs = await this.handlers.getUserPreferences(this.currentUser.id);
      const bgColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#backgroundColorPicker');
      const ballColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#ballColorPicker');

      if (prefs && bgColorPicker) {
        bgColorPicker.value = prefs.board_background_color || '#2a4a2a';
      }
      if (prefs && ballColorPicker) {
        ballColorPicker.value = prefs.ball_color || '#ff6b35';
      }
    } catch (error) {
      console.error('Failed to load user preferences:', error);
    }
  }

  public async loadGamePreferences(hostUserId?: string) {
    if (!this.handlers.getUserPreferences) return;

    // In multiplayer, use host's preferences; in solo, use current user's preferences
    const userId = hostUserId || this.currentUser?.id;
    if (!userId) return;

    try {
      const prefs = await this.handlers.getUserPreferences(userId);
      return {
        boardBackgroundColor: prefs?.board_background_color || '#2a4a2a',
        ballColor: prefs?.ball_color || '#ff6b35',
        privateMode: prefs?.private_mode || false
      };
    } catch (error) {
      console.error('Failed to load game preferences:', error);
      return null;
    }
  }

  private async saveBackgroundColor() {
    if (!this.currentUser || !this.handlers.updateUserPreferences) return;

    const colorPicker = this.profileRoot.querySelector<HTMLInputElement>('#backgroundColorPicker');
    const saveBtn = this.profileRoot.querySelector<HTMLButtonElement>('#saveBackgroundColor');
    if (!colorPicker || !saveBtn) return;

    const originalText = saveBtn.textContent;
    saveBtn.textContent = 'Saving...';
    saveBtn.disabled = true;

    const prefUpdate = {
      board_background_color: colorPicker.value
    };

    try {
      await this.handlers.updateUserPreferences(this.currentUser.id, prefUpdate);
      console.log('Background color saved:', colorPicker.value);
      saveBtn.textContent = 'Saved!';
      setTimeout(() => {
        saveBtn.textContent = originalText;
        saveBtn.disabled = false;
      }, 1500);
    } catch (error) {
      console.error('Failed to save background color:', error);
      saveBtn.textContent = 'Error';
      setTimeout(() => {
        saveBtn.textContent = originalText;
        saveBtn.disabled = false;
      }, 1500);
    }
  }

  private async saveBallColor() {
    if (!this.currentUser || !this.handlers.updateUserPreferences) return;

    const colorPicker = this.profileRoot.querySelector<HTMLInputElement>('#ballColorPicker');
    const saveBtn = this.profileRoot.querySelector<HTMLButtonElement>('#saveBallColor');
    if (!colorPicker || !saveBtn) return;

    const originalText = saveBtn.textContent;
    saveBtn.textContent = 'Saving...';
    saveBtn.disabled = true;

    const prefUpdate = {
      ball_color: colorPicker.value
    };

    try {
      await this.handlers.updateUserPreferences(this.currentUser.id, prefUpdate);
      console.log('Ball color saved:', colorPicker.value);
      saveBtn.textContent = 'Saved!';
      setTimeout(() => {
        saveBtn.textContent = originalText;
        saveBtn.disabled = false;
      }, 1500);
    } catch (error) {
      console.error('Failed to save ball color:', error);
      saveBtn.textContent = 'Error';
      setTimeout(() => {
        saveBtn.textContent = originalText;
        saveBtn.disabled = false;
      }, 1500);
    }
  }

  // Utility methods for getting color preferences (called by renderer)
  public getBallColorPreference(): string {
    const ballColorPicker = this.profileRoot?.querySelector<HTMLInputElement>('#ballColorPicker');
    return ballColorPicker?.value || '#ff6b35';
  }

  public getBackgroundColorPreference(): string {
    const bgColorPicker = this.profileRoot?.querySelector<HTMLInputElement>('#backgroundColorPicker');
    return bgColorPicker?.value || '#2a4a2a';
  }

  // Clean up method
  public destroy() {
    if (this.profileRoot && document.body.contains(this.profileRoot)) {
      document.body.removeChild(this.profileRoot);
    }
  }
}