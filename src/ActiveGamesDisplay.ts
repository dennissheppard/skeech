import { GameRow } from "./data";

// This type represents the shape of the game data returned by our new listActiveGamesByUser method
type GameWithPlayerNames = GameRow & {
    p1: { user_name: string } | null;
    p2: { user_name: string } | null;
};

export class ActiveGamesDisplay {
    private onGameSelected: (gameId: string) => void;
    private onForfeitRequested: (gameId: string, isMyTurn: boolean, updatedAt: string) => void;

    constructor(
        private container: HTMLElement,
        onGameSelected: (gameId: string) => void,
        onForfeitRequested: (gameId: string, isMyTurn: boolean, updatedAt: string) => void
    ) {
        this.onGameSelected = onGameSelected;
        this.onForfeitRequested = onForfeitRequested;
    }

    public show(games: GameWithPlayerNames[], currentUserId: string, lastSeenTime: number) {
        this.container.innerHTML = ''; // Clear previous content
        this.container.style.display = 'flex';

        const filteredGames = games.filter(game => {
            if (game.status === 'forfeited') {
                const gameForfeitTime = new Date(game.updated_at).getTime();
                const twoHours = 2 * 60 * 60 * 1000; // 2 hours in milliseconds
                return gameForfeitTime > (lastSeenTime - twoHours);
            }
            return true; // Keep all other games
        });

        if (filteredGames.length === 0) {
            this.showEmptyState();
            return;
        }

        const title = document.createElement('h3');
        title.textContent = 'Your Active Games';
        title.style.margin = '0 0 8px 0';
        title.style.fontSize = '16px';
        title.style.fontWeight = '600';
        this.container.appendChild(title);

        const list = document.createElement('div');
        list.className = 'active-games-list';

        filteredGames.forEach(game => {
            const isPlayer1 = game.p1_user_id === currentUserId;
            const myPlayerIndex = isPlayer1 ? 0 : 1;
            const isMyTurn = game.game_state_json?.currentPlayer === myPlayerIndex;
            const gamePhase = game.game_state_json?.phase;
            const opponent = isPlayer1 ? game.p2 : game.p1;
            const opponentName = opponent?.user_name || 'Unknown';
            
            let score = '0 - 0';
            if (gamePhase === 'sudden_death' && game.game_state_json?.suddenDeathScores) {
                score = `${game.game_state_json.suddenDeathScores[0]} - ${game.game_state_json.suddenDeathScores[1]}`;
            } else if (game.game_state_json?.scores) {
                score = `${game.game_state_json.scores[0]} - ${game.game_state_json.scores[1]}`;
            }

            const gameCard = document.createElement('div');
            gameCard.className = 'skeech-card game-card';
            if (isMyTurn && game.status !== 'forfeited') {
                gameCard.classList.add('my-turn');
            }

            if (game.status === 'forfeited') {
                gameCard.classList.add('forfeited');
                const forfeitStamp = document.createElement('div');
                forfeitStamp.className = 'forfeit-stamp';
                forfeitStamp.textContent = 'OPPONENT FORFEIT';
                gameCard.appendChild(forfeitStamp);
            } else {
                // --- Gesture Handling ---
                let pressTimer: number;

                const showForfeitConfirmation = () => {
                    this.onForfeitRequested(game.id, isMyTurn, game.updated_at);
                    
                    // Clean up listeners on this card to prevent memory leaks
                    gameCard.removeEventListener('pointerup', onPointerUp);
                    gameCard.removeEventListener('pointerleave', onPointerUp);
                    gameCard.removeEventListener('pointerdown', onPointerDown);
                    gameCard.removeEventListener('contextmenu', onContextMenu);
                };

                const onPointerUp = () => {
                    clearTimeout(pressTimer);
                };

                const onPointerDown = (e: PointerEvent) => {
                    // Only trigger for left-click/touch
                    if (e.button !== 0) return;
                    pressTimer = window.setTimeout(() => {
                        showForfeitConfirmation();
                    }, 500); // 500ms for long press
                };

                const onContextMenu = (e: MouseEvent) => {
                    e.preventDefault();
                    showForfeitConfirmation();
                };

                // Regular click to enter the game
                gameCard.onclick = () => this.onGameSelected(game.id);

                // Add gesture event listeners
                gameCard.addEventListener('pointerdown', onPointerDown);
                gameCard.addEventListener('pointerup', onPointerUp);
                gameCard.addEventListener('pointerleave', onPointerUp); // Cancel on leave
                gameCard.addEventListener('contextmenu', onContextMenu);
            }

            // --- Element Creation ---
            const opponentDiv = document.createElement('div');
            opponentDiv.style.fontWeight = '600';
            opponentDiv.textContent = `vs ${opponentName}`;

            const scoreLine = document.createElement('div');
            scoreLine.style.fontSize = '12px';
            scoreLine.style.opacity = '0.8';
            scoreLine.innerHTML = `Score: ${score}`;

            if (gamePhase === 'retribution') {
                const retributionIndicator = document.createElement('span');
                retributionIndicator.className = 'retribution-indicator dancing';
                retributionIndicator.textContent = '🔪';
                scoreLine.appendChild(document.createTextNode(' '));
                scoreLine.appendChild(retributionIndicator);
            } else if (gamePhase === 'sudden_death') {
                const suddenDeathIndicator = document.createElement('span');
                suddenDeathIndicator.className = 'sudden-death-indicator dancing';
                suddenDeathIndicator.textContent = '💀';
                scoreLine.appendChild(document.createTextNode(' '));
                scoreLine.appendChild(suddenDeathIndicator);
            }

            const roundDiv = document.createElement('div');
            roundDiv.style.fontSize = '12px';
            roundDiv.style.opacity = '0.8';
            roundDiv.textContent = `Round: ${game.game_state_json?.round || 1}`;

            const turnDiv = document.createElement('div');
            turnDiv.style.marginTop = '8px';
            turnDiv.style.fontWeight = 'bold';
            turnDiv.style.color = isMyTurn ? '#4CAF50' : '#ccc';
            turnDiv.textContent = isMyTurn ? 'Your Turn' : "Opponent's Turn";

            if (game.status === 'forfeited') {
                turnDiv.style.display = 'none';
            }

            gameCard.appendChild(opponentDiv);
            gameCard.appendChild(scoreLine);
            gameCard.appendChild(roundDiv);
            gameCard.appendChild(turnDiv);
            list.appendChild(gameCard);
        });

        this.container.appendChild(list);
    }

    public hide() {
        this.container.style.display = 'none';
    }

    private showEmptyState() {
        const emptyState = document.createElement('div');
        emptyState.className = 'active-games-empty-state';

        emptyState.innerHTML = `
            <div class="empty-state-message">Start Skeeching!</div>            
            <div class="empty-state-subtext">Challenge a player below</div>
            <div class="empty-state-arrow">&#8681;</div>
        `;

        this.container.appendChild(emptyState);
    }
}