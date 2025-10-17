// src/widgets/widgetConfig.ts

import { SpecialMessageWidget } from "./SpecialMessageWidget";
import { JokeWidget } from "./JokeWidget";
import { UserStatsWidget } from "./UserStatsWidget";
import { SpeedGunWidget } from "./SpeedGunWidget";

/**
 * Represents the current state of the game, passed to widget predicates.
 */
export interface WidgetGameState {
    round: number;
    roll: number; // The current ball number in the turn (e.g., 1, 2, 3)
    turnHits: number[]; // Points scored in the current turn
    scores: number[];
    currentPlayerId: string;
    // Add other relevant game state properties here
}

/**
 * A function that determines if a widget should be shown based on game state.
 * @param gameState The current state of the game.
 * @returns {boolean} True if the widget should be shown.
 */
export type WidgetPredicate = (gameState: WidgetGameState) => boolean;

/**
 * Configuration for a single widget, whether timed or triggered.
 */
export interface WidgetConfig {
    id: string;
    component: (data?: any) => HTMLElement;
    title: string;
    fetchData?: (gameState: WidgetGameState) => Promise<any>;
}

/**
 * Configuration for a widget that is shown based on specific game state conditions.
 */
export interface TriggeredWidget {
    widgetId: string;
    predicate: WidgetPredicate;
    duration: number; // How long to show the widget for in ms
    priority: number; // Higher priority widgets are checked first
}

/**
 * Defines the complete configuration for a side panel's widget display.
 */
export interface PanelConfig {
    /** The list of widget IDs to cycle through by default on a timer. */
    timedWidgets: string[];
    /** The time in milliseconds to display each timed widget. */
    timedDuration: number;
    /** The widget to show when no other widgets are active. */
    defaultWidget: string;
    /** Widgets that are shown based on specific game state conditions. */
    triggeredWidgets?: TriggeredWidget[];
}

// --- Widget Registry ---
// All available widgets must be registered here.
export const WIDGET_REGISTRY: { [id: string]: Omit<WidgetConfig, 'id'> } = {
    jokes: {
        component: JokeWidget,
        title: "Random Joke",
    },
    userStats: {
        component: UserStatsWidget,
        title: "User Stats",
    },
    specialMessage: {
        component: SpecialMessageWidget,
        title: "Pro Tip",
    },
    speedGun: {
        component: SpeedGunWidget,
        title: "Ball Speed",
    },
};


// --- Panel Configurations ---
// This is where you customize the behavior of the left and right panels.

export const sidePanelConfig = {
    leftPanel: {
        timedWidgets: ['speedGun'],
        timedDuration: 99999999, // Effectively disable rotation
        defaultWidget: 'speedGun',
        triggeredWidgets: [
            {
                widgetId: 'specialMessage',
                // Example predicate: show on the 3rd round, 2nd roll
                predicate: (gameState) => gameState.round === 3 && gameState.roll === 2,
                duration: 5000, // Show for 5 seconds
                priority: 10,
            },
        ],
    } as PanelConfig,
    rightPanel: {
        timedWidgets: ['jokes'],
        timedDuration: 15000, // 15 seconds
        defaultWidget: 'jokes',
    } as PanelConfig,
};