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

    constructor(
        private repo: RepoAsync,
        private lobbyElement: HTMLElement,
        handlers: LobbyControllerHandlers
    ) {
        this.handlers = handlers;
        const gamesContainer = lobbyElement.querySelector('#active-games-container') as HTMLElement;
        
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
        // Fetch active games
        const games = await this.repo.listActiveGamesByUser(currentUser.id);

        // Show the display
        this.activeGamesDisplay.show(games, currentUser.id);
    }

    public hide() {
        this.activeGamesDisplay.hide();
    }
}
