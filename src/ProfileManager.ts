// ProfileManager.ts - Handles user profile and preferences functionality
import { RendererTemplates } from './RendererTemplates';
import { IUser } from './IUser';
import { avatarDataUriForName } from './avatar';

export interface ProfileHandlers {
  getUserPreferences?: (userId: string) => Promise<any>;
  updateUserPreferences?: (userId: string, prefs: any) => Promise<any>;
  showUserProfile?: (userId: string, userName: string) => void;
  updateCurrentUser?: (userData: Partial<IUser>) => Promise<void>;
  getUserData?: (userId: string) => Promise<IUser | null>;
  uploadProfileImage?: (userId: string, file: File) => Promise<string | null>;
  forgetUserLocal?: () => void;
  calculateUserPPR?: (userId: string) => Promise<number>;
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

    this.updateUsernameDisplay();

    const usernameSection = this.profileRoot.querySelector('#usernameSection') as HTMLElement;
    const editUsernameBtn = this.profileRoot.querySelector('#editUsernameBtn') as HTMLElement;
    const profileImageSection = this.profileRoot.querySelector('#profileImageSection') as HTMLElement;
    const profileImageLabel = this.profileRoot.querySelector('label[for="profileImageInput"]') as HTMLElement;
    const uploadStatus = this.profileRoot.querySelector('#uploadStatus') as HTMLElement;
    const prefsSection = this.profileRoot.querySelector('.skeech-profile-prefs') as HTMLElement;
    const logoutSection = this.profileRoot.querySelector('#logoutSection') as HTMLElement;
    const saveBackgroundColorBtn = this.profileRoot.querySelector('#saveBackgroundColor') as HTMLElement;
    const saveBallColorBtn = this.profileRoot.querySelector('#saveBallColor') as HTMLElement;
    const bgColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#backgroundColorPicker');
    const ballColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#ballColorPicker');

    if (usernameSection) usernameSection.style.display = 'block';
    if (editUsernameBtn) editUsernameBtn.style.display = 'inline-block';
    if (profileImageSection) profileImageSection.style.display = 'block';
    if (profileImageLabel) profileImageLabel.style.display = 'inline-block';
    if (uploadStatus) uploadStatus.style.display = 'block';
    if (prefsSection) prefsSection.style.display = 'block';
    if (logoutSection) logoutSection.style.display = 'block';
    if (saveBackgroundColorBtn) saveBackgroundColorBtn.style.display = 'inline-block';
    if (saveBallColorBtn) saveBallColorBtn.style.display = 'inline-block';
    if (bgColorPicker) bgColorPicker.disabled = false;
    if (ballColorPicker) ballColorPicker.disabled = false;

    // Restore labels to include "Change" since we can edit
    const bgColorLabel = this.profileRoot.querySelector('label[for="backgroundColorPicker"]') as HTMLElement;
    const ballColorLabel = this.profileRoot.querySelector('label[for="ballColorPicker"]') as HTMLElement;
    if (bgColorLabel) bgColorLabel.textContent = 'Change background color:';
    if (ballColorLabel) ballColorLabel.textContent = 'Change ball color:';

    const profileImagePreview = this.profileRoot.querySelector('#profileImagePreview') as HTMLImageElement;
    if (profileImagePreview && this.currentUser) {
      profileImagePreview.src = this.currentUser.profile_image_url || avatarDataUriForName(this.currentUser.userName);
    }

    await this.updateProfileStats();
    await this.loadUserPreferences();
  }

  public async showUserProfile(userId: string, userName: string) {
    this.ensureProfileModalExists();
    this.profileRoot.style.display = 'block';

    const usernameSection = this.profileRoot.querySelector('#usernameSection') as HTMLElement;
    const editUsernameBtn = this.profileRoot.querySelector('#editUsernameBtn') as HTMLElement;
    const profileImageSection = this.profileRoot.querySelector('#profileImageSection') as HTMLElement;
    const profileImageLabel = this.profileRoot.querySelector('label[for="profileImageInput"]') as HTMLElement;
    const uploadStatus = this.profileRoot.querySelector('#uploadStatus') as HTMLElement;
    const prefsSection = this.profileRoot.querySelector('.skeech-profile-prefs') as HTMLElement;
    const logoutSection = this.profileRoot.querySelector('#logoutSection') as HTMLElement;
    const saveBackgroundColorBtn = this.profileRoot.querySelector('#saveBackgroundColor') as HTMLElement;
    const saveBallColorBtn = this.profileRoot.querySelector('#saveBallColor') as HTMLElement;
    const bgColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#backgroundColorPicker');
    const ballColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#ballColorPicker');

    if (this.currentUser && userId === this.currentUser.id) {
      // Viewing own profile - show everything
      if (usernameSection) usernameSection.style.display = 'block';
      if (editUsernameBtn) editUsernameBtn.style.display = 'inline-block';
      if (profileImageSection) profileImageSection.style.display = 'block';
      if (profileImageLabel) profileImageLabel.style.display = 'inline-block';
      if (uploadStatus) uploadStatus.style.display = 'block';
      if (prefsSection) prefsSection.style.display = 'block';
      if (logoutSection) logoutSection.style.display = 'block';
      if (saveBackgroundColorBtn) saveBackgroundColorBtn.style.display = 'inline-block';
      if (saveBallColorBtn) saveBallColorBtn.style.display = 'inline-block';
      if (bgColorPicker) bgColorPicker.disabled = false;
      if (ballColorPicker) ballColorPicker.disabled = false;

      // Restore labels to include "Change" since we can edit
      const bgColorLabel = this.profileRoot.querySelector('label[for="backgroundColorPicker"]') as HTMLElement;
      const ballColorLabel = this.profileRoot.querySelector('label[for="ballColorPicker"]') as HTMLElement;
      if (bgColorLabel) bgColorLabel.textContent = 'Change background color:';
      if (ballColorLabel) ballColorLabel.textContent = 'Change ball color:';

      await this.loadUserPreferences();
    } else {
      // Viewing another player's profile - show all info but hide edit buttons
      const userData = await this.handlers.getUserData?.(userId);

      // Show username section but hide edit button
      if (usernameSection) usernameSection.style.display = 'block';
      if (editUsernameBtn) editUsernameBtn.style.display = 'none';

      // Update username display with the other user's name
      const currentUsernameSpan = this.profileRoot.querySelector('#currentUsername') as HTMLElement;
      if (currentUsernameSpan) {
        currentUsernameSpan.textContent = userName;
      }

      // Show profile image section but hide upload controls
      if (profileImageSection) profileImageSection.style.display = 'block';
      if (profileImageLabel) profileImageLabel.style.display = 'none';
      if (uploadStatus) uploadStatus.style.display = 'none';

      const profileImagePreview = this.profileRoot.querySelector('#profileImagePreview') as HTMLImageElement;
      if (profileImagePreview && userData) {
        profileImagePreview.src = userData.profile_image_url || avatarDataUriForName(userData.userName);
      }

      // Show preferences section but disable color pickers and hide save buttons
      if (prefsSection) prefsSection.style.display = 'block';
      if (saveBackgroundColorBtn) saveBackgroundColorBtn.style.display = 'none';
      if (saveBallColorBtn) saveBallColorBtn.style.display = 'none';
      if (bgColorPicker) bgColorPicker.disabled = true;
      if (ballColorPicker) ballColorPicker.disabled = true;

      // Update labels to remove "Change" since we're viewing only
      const bgColorLabel = this.profileRoot.querySelector('label[for="backgroundColorPicker"]') as HTMLElement;
      const ballColorLabel = this.profileRoot.querySelector('label[for="ballColorPicker"]') as HTMLElement;
      if (bgColorLabel) bgColorLabel.textContent = 'Background color:';
      if (ballColorLabel) ballColorLabel.textContent = 'Ball color:';

      // Load and display the other user's color preferences
      await this.loadOtherUserPreferences(userId);

      // Hide logout section
      if (logoutSection) logoutSection.style.display = 'none';
    }

    await this.updateUserProfileStats(userId, userName);
  }

  public hideProfileModal() {
    if (this.profileRoot) {
      this.profileRoot.style.display = 'none';
    }
  }

  private ensureProfileModalExists() {
    if (!document.getElementById('skeech-profile')) {
      this.createProfileModal();
    }
  }

  private createProfileModal() {
    if (this.profileRoot && document.body.contains(this.profileRoot)) {
      return;
    }

    this.profileRoot = document.createElement('div');
    this.profileRoot.id = 'skeech-profile';
    this.profileRoot.innerHTML = RendererTemplates.profile(this.currentUser?.userName || "Player");
    document.body.appendChild(this.profileRoot);

    this.profileRoot.querySelector<HTMLButtonElement>('#profileClose')!.onclick = () => this.hideProfileModal();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveBackgroundColor')!.onclick = () => this.saveBackgroundColor();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveBallColor')!.onclick = () => this.saveBallColor();
    this.profileRoot.querySelector<HTMLButtonElement>('#editUsernameBtn')!.onclick = () => this.editUsername();
    this.profileRoot.querySelector<HTMLButtonElement>('#saveUsernameBtn')!.onclick = () => this.saveUsername();
    this.profileRoot.querySelector<HTMLButtonElement>('#cancelUsernameBtn')!.onclick = () => this.cancelUsernameEdit();
    this.profileRoot.querySelector<HTMLButtonElement>('#profileLogout')!.onclick = () => {
      this.handlers.forgetUserLocal?.();
      window.location.reload();
    };

    const profileImageInput = this.profileRoot.querySelector('#profileImageInput') as HTMLInputElement;
    const profileImagePreview = this.profileRoot.querySelector('#profileImagePreview') as HTMLImageElement;
    const uploadStatus = this.profileRoot.querySelector('#uploadStatus') as HTMLDivElement;

    profileImageInput.addEventListener('change', () => {
      const file = profileImageInput.files?.[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = (e) => {
          if (e.target?.result) {
            profileImagePreview.src = e.target.result as string;
          }
        };
        reader.readAsDataURL(file);
        this.uploadProfileImage(file, uploadStatus);
      }
    });
  }

  private async uploadProfileImage(file: File, statusEl: HTMLDivElement) {
    if (!this.currentUser) {
      alert('No user logged in');
      return;
    }

    if (!this.handlers.uploadProfileImage) {
      alert('File upload is not configured.');
      return;
    }

    statusEl.textContent = 'Uploading...';

    try {
      const newImageUrl = await this.handlers.uploadProfileImage(this.currentUser.id, file);
      if (newImageUrl) {
        if (this.handlers.updateCurrentUser) {
          await this.handlers.updateCurrentUser({ profile_image_url: newImageUrl });
        }
        this.currentUser.profile_image_url = newImageUrl;
        statusEl.textContent = 'Saved!';
      } else {
        throw new Error('Upload failed, no URL returned.');
      }

      setTimeout(() => {
        statusEl.textContent = '';
      }, 2000);
    } catch (error) {
      console.error('Failed to upload profile image:', error);
      statusEl.textContent = 'Error!';
       setTimeout(() => {
        statusEl.textContent = '';
      }, 2000);
    }
  }

  private editUsername() {
    const displayDiv = this.profileRoot.querySelector('#usernameDisplay') as HTMLElement;
    const editDiv = this.profileRoot.querySelector('#usernameEdit') as HTMLElement;
    const usernameInput = this.profileRoot.querySelector('#usernameInput') as HTMLInputElement;
    if (displayDiv) displayDiv.style.display = 'none';
    if (editDiv) editDiv.style.display = 'flex';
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
      if (this.handlers.updateCurrentUser) {
        await this.handlers.updateCurrentUser({ userName: newUsername });
      }
      const currentUsernameSpan = this.profileRoot.querySelector('#currentUsername') as HTMLElement;
      if (currentUsernameSpan) {
        currentUsernameSpan.textContent = newUsername;
      }
      saveBtn.textContent = 'Saved!';
      setTimeout(() => {
        this.cancelUsernameEdit();
        saveBtn.textContent = originalText;
        saveBtn.disabled = false;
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

  private async updateProfileStats() {
    const statsContainer = this.profileRoot.querySelector('#profileStats');
    if (!statsContainer) return;

    if (this.currentUser) {
      statsContainer.innerHTML = RendererTemplates.stats.loading;

      // Fetch fresh user data from DB to ensure stats are up to date
      try {
        const freshUserData = await this.handlers.getUserData?.(this.currentUser.id);
        if (freshUserData) {
          // Update our cached currentUser with fresh data
          this.currentUser = { ...this.currentUser, ...freshUserData };

          // Calculate fresh PPR from game history
          if (this.handlers.calculateUserPPR) {
            const ppr = await this.handlers.calculateUserPPR(this.currentUser.id);
            this.currentUser.avgPPR = ppr;
          }

          statsContainer.innerHTML = RendererTemplates.stats.display(this.currentUser);
        } else {
          statsContainer.innerHTML = RendererTemplates.stats.display(this.currentUser);
        }
      } catch (error) {
        console.error('Failed to fetch fresh user stats:', error);
        statsContainer.innerHTML = RendererTemplates.stats.display(this.currentUser);
      }
    } else {
      statsContainer.innerHTML = RendererTemplates.stats.empty;
    }
  }

  private async updateUserProfileStats(userId: string, userName: string) {
    const statsContainer = this.profileRoot.querySelector('#profileStats');
    if (!statsContainer) return;

    if (userId === 'ai_robo_roller') {
      statsContainer.innerHTML = this.getAIProfile();
      return;
    }

    statsContainer.innerHTML = RendererTemplates.stats.loading;

    try {
      let userData: IUser | null = null;
      if (this.currentUser && userId === this.currentUser.id) {
        userData = this.currentUser;
      } else if (this.handlers.getUserData) {
        userData = await this.handlers.getUserData(userId);
      }

      if (userData) {
        if (this.handlers.calculateUserPPR) {
          const ppr = await this.handlers.calculateUserPPR(userId);
          userData.avgPPR = ppr;
        }
        statsContainer.innerHTML = RendererTemplates.stats.display(userData);
      } else {
        statsContainer.innerHTML = `<h3 style="color: #ffa500; margin-bottom: 10px;">Statistics</h3><div style="text-align: center; opacity: 0.7;">Unable to load player stats</div>`;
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

      if (bgColorPicker) {
        bgColorPicker.value = (prefs && prefs.board_background_color) ? prefs.board_background_color : '#2a4a2a';
      }
      if (ballColorPicker) {
        ballColorPicker.value = (prefs && prefs.ball_color) ? prefs.ball_color : '#ff6b35';
      }
    } catch (error) {
      console.error('Failed to load user preferences:', error);
    }
  }

  private async loadOtherUserPreferences(userId: string) {
    if (!this.handlers.getUserPreferences) return;

    try {
      const prefs = await this.handlers.getUserPreferences(userId);
      const bgColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#backgroundColorPicker');
      const ballColorPicker = this.profileRoot.querySelector<HTMLInputElement>('#ballColorPicker');

      if (bgColorPicker) {
        bgColorPicker.value = (prefs && prefs.board_background_color) ? prefs.board_background_color : '#2a4a2a';
      }
      if (ballColorPicker) {
        ballColorPicker.value = (prefs && prefs.ball_color) ? prefs.ball_color : '#ff6b35';
      }
    } catch (error) {
      console.error('Failed to load other user preferences:', error);
    }
  }

  public async loadGamePreferences(hostUserId?: string) {
    if (!this.handlers.getUserPreferences) return;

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

  public getBallColorPreference(): string {
    const ballColorPicker = this.profileRoot?.querySelector<HTMLInputElement>('#ballColorPicker');
    return ballColorPicker?.value || '#ff6b35';
  }

  public getBackgroundColorPreference(): string {
    const bgColorPicker = this.profileRoot?.querySelector<HTMLInputElement>('#backgroundColorPicker');
    return bgColorPicker?.value || '#2a4a2a';
  }

  public destroy() {
    if (this.profileRoot && document.body.contains(this.profileRoot)) {
      document.body.removeChild(this.profileRoot);
    }
  }
}
