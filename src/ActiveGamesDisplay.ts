import { GameRow } from "./data";

// This type represents the shape of the game data returned by our new listActiveGamesByUser method
type GameWithPlayerNames = GameRow & {
    p1: { user_name: string; profile_image_url?: string } | null;
    p2: { user_name: string; profile_image_url?: string } | null;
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

        if (games.length === 0) {
            this.showEmptyState();
            return;
        }

        const list = document.createElement('div');
        list.className = 'active-games-list';

        games.forEach(game => {
            const isPlayer1 = game.p1_user_id === currentUserId;
            const myPlayerIndex = isPlayer1 ? 0 : 1;
            const isMyTurn = game.game_state_json?.currentPlayer === myPlayerIndex;
            const gamePhase = game.game_state_json?.phase;
            const opponent = isPlayer1 ? game.p2 : game.p1;
            const opponentName = opponent?.user_name || 'Unknown';
            const opponentAvatar = opponent?.profile_image_url || 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22%3E%3Ccircle cx=%2250%22 cy=%2250%22 r=%2250%22 fill=%22gray%22/%3E%3Cpath d=%22M50 58c-11 0-20 9-20 20v2h40v-2c0-11-9-20-20-20zM50 24c-8.3 0-15 6.7-15 15s6.7 15 15 15 15-6.7 15-15-6.7-15-15-15z%22 fill=%22white%22/%3E%3C/svg%3E';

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
            opponentDiv.style.display = 'flex';
            opponentDiv.style.alignItems = 'center';
            opponentDiv.style.gap = '10px';

            const avatar = document.createElement('img');
            avatar.src = opponentAvatar;
            avatar.style.width = '32px';
            avatar.style.height = '32px';
            avatar.style.borderRadius = '50%';
            avatar.style.objectFit = 'cover';
            avatar.style.flexShrink = '0';

            const nameSpan = document.createElement('span');
            nameSpan.textContent = `vs ${opponentName}`;

            opponentDiv.appendChild(avatar);
            opponentDiv.appendChild(nameSpan);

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
            <div class="empty-state-message">Start Skrolling!</div>            
            <div class="empty-state-subtext">Challenge a player below</div>
            <div class="empty-state-arrow">&#8681;</div>
        `;

        this.container.appendChild(emptyState);
    }
}