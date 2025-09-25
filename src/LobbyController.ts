import { RepoAsync } from "./repoToggle";
import { IUser } from "./IUser";
import { ActiveGamesDisplay } from "./ActiveGamesDisplay";

type LobbyControllerHandlers = {
    loadGame: (gameId: string) => void;
    forfeitGame: (gameId: string, isMyTurn: boolean, updatedAt: string) => void;
}

export class LobbyController {
    private activeGamesDisplay: ActiveGamesDisplay;
    private handlers: LobbyControllerHandlers;
    private lastSeenTime: number;
    private isShowingArchived = false;
    private allGames: any[] = [];
    private currentUser: IUser | null = null;

    constructor(
        private repo: RepoAsync,
        private lobbyElement: HTMLElement,
        handlers: LobbyControllerHandlers,
        lastSeenTime: number
    ) {
        this.handlers = handlers;
        this.lastSeenTime = lastSeenTime;
        const gamesContainer = lobbyElement.querySelector('#active-games-container') as HTMLElement;

        const enclosingContainer = document.createElement('div');
        enclosingContainer.className = 'lobby-toggle-enclosing-container';
        enclosingContainer.style.display = 'flex';
        enclosingContainer.style.alignItems = 'center';
        enclosingContainer.style.justifyContent = 'space-between';

        const gamesTitle = document.createElement('h3');
        gamesTitle.textContent = 'Games';
        gamesTitle.className = 'skeech-lobby-section-title';

        const toggleSwitchAssembly = document.createElement('div');
        toggleSwitchAssembly.style.display = 'flex';
        toggleSwitchAssembly.style.alignItems = 'center';

        const activeLabel = document.createElement('span');
        activeLabel.textContent = 'Active';
        activeLabel.className = 'lobby-toggle-label';

        const toggleContainer = document.createElement('div');
        toggleContainer.className = 'lobby-toggle-container';
        toggleContainer.style.display = 'flex';


        const activeToggle = document.createElement('div');
        activeToggle.className = 'lobby-toggle selected';

        const archivedToggle = document.createElement('div');
        archivedToggle.className = 'lobby-toggle';

        const archivedLabel = document.createElement('span');
        archivedLabel.textContent = 'Archived';
        archivedLabel.className = 'lobby-toggle-label';

        toggleContainer.appendChild(activeToggle);
        toggleContainer.appendChild(archivedToggle);

        toggleSwitchAssembly.appendChild(activeLabel);
        toggleSwitchAssembly.appendChild(toggleContainer);
        toggleSwitchAssembly.appendChild(archivedLabel);

        enclosingContainer.appendChild(gamesTitle);
        enclosingContainer.appendChild(toggleSwitchAssembly);

        gamesContainer.before(enclosingContainer);

        activeToggle.onclick = () => {
            if (this.isShowingArchived) {
                this.isShowingArchived = false;
                activeToggle.classList.add('selected');
                archivedToggle.classList.remove('selected');
                this.renderGames();
            }
        };

        archivedToggle.onclick = () => {
            if (!this.isShowingArchived) {
                this.isShowingArchived = true;
                archivedToggle.classList.add('selected');
                activeToggle.classList.remove('selected');
                this.renderGames();
            }
        };
        
        this.activeGamesDisplay = new ActiveGamesDisplay(
            gamesContainer,
            (gameId) => {
                this.handlers.loadGame(gameId);
            },
            (gameId, isMyTurn, updatedAt) => {
                this.handlers.forfeitGame(gameId, isMyTurn, updatedAt);
            }
        );
    }

    public async enterLobby(currentUser: IUser) {
        this.currentUser = currentUser;
        // Fetch active games
        this.allGames = await this.repo.listActiveGamesByUser(currentUser.id);
        this.renderGames();
    }

    private renderGames() {
        if (!this.currentUser) return;
        const gamesToShow = this.allGames.filter(game => {
            const isArchived = game.status === 'completed' || game.status === 'forfeited';
            return this.isShowingArchived ? isArchived : !isArchived;
        });

        // Show the display
        this.activeGamesDisplay.show(gamesToShow, this.currentUser.id, this.lastSeenTime);
    }

    public hide() {
        this.activeGamesDisplay.hide();
    }
}