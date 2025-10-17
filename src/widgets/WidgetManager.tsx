// src/widgets/WidgetManager.tsx
import { PanelConfig, WidgetConfig, WIDGET_REGISTRY, WidgetGameState } from "./widgetConfig";
import { WidgetContainer } from "./WidgetContainer";

export class WidgetManager {
    private panelConfig: PanelConfig;
    private rootElement: HTMLElement;
    private widgetContainer: WidgetContainer;
    
    private timedWidgetIndex = 0;
    private timedIntervalId?: number;
    private activeTriggerTimeoutId?: number;

    constructor(panelConfig: PanelConfig, rootElement: HTMLElement) {
        this.panelConfig = panelConfig;
        this.rootElement = rootElement;

        this.widgetContainer = new WidgetContainer();
        this.rootElement.appendChild(this.widgetContainer.element);

        this.showDefaultWidget();
        this.startTimerRotation();
    }

    private async showWidget(widgetId: string, gameState?: WidgetGameState) {
        const widgetConfig = WIDGET_REGISTRY[widgetId];
        if (widgetConfig) {
            await this.widgetContainer.hide();
            await this.widgetContainer.setWidget({ id: widgetId, ...widgetConfig }, gameState);
            this.widgetContainer.show();
        }
    }

    private showDefaultWidget() {
        this.showWidget(this.panelConfig.defaultWidget);
    }

    private showNextTimedWidget() {
        if (this.panelConfig.timedWidgets.length === 0) return;

        const widgetId = this.panelConfig.timedWidgets[this.timedWidgetIndex];
        this.showWidget(widgetId);

        this.timedWidgetIndex = (this.timedWidgetIndex + 1) % this.panelConfig.timedWidgets.length;
    }

    private startTimerRotation() {
        if (this.timedIntervalId) clearInterval(this.timedIntervalId);
        
        this.timedIntervalId = window.setInterval(() => {
            // Don't rotate if a triggered widget is currently active
            if (!this.activeTriggerTimeoutId) {
                this.showNextTimedWidget();
            }
        }, this.panelConfig.timedDuration);
    }

    public updateState(gameState: WidgetGameState) {
        if (!this.panelConfig.triggeredWidgets) return;

        // Sort triggers by priority
        const sortedTriggers = this.panelConfig.triggeredWidgets.sort((a, b) => b.priority - a.priority);

        for (const trigger of sortedTriggers) {
            if (trigger.predicate(gameState)) {
                // If a trigger is met, show the corresponding widget
                this.showTriggeredWidget(trigger.widgetId, trigger.duration, gameState);
                // Stop after the first matching trigger of the highest priority
                return;
            }
        }
    }

    public updateSpeed(speed: number) {
        if (this.widgetContainer.currentWidgetContent && (this.widgetContainer.currentWidgetContent as any).updateSpeed) {
            (this.widgetContainer.currentWidgetContent as any).updateSpeed(speed);
        }
    }

    private showTriggeredWidget(widgetId: string, duration: number, gameState: WidgetGameState) {
        // Clear any existing trigger timeout
        if (this.activeTriggerTimeoutId) {
            clearTimeout(this.activeTriggerTimeoutId);
        }

        this.showWidget(widgetId, gameState);

        // Set a timeout to revert to the default timed rotation
        this.activeTriggerTimeoutId = window.setTimeout(() => {
            this.activeTriggerTimeoutId = undefined;
            this.showNextTimedWidget(); // Go back to the timed loop
        }, duration);
    }

    public cleanup() {
        if (this.timedIntervalId) {
            clearInterval(this.timedIntervalId);
        }
        if (this.activeTriggerTimeoutId) {
            clearTimeout(this.activeTriggerTimeoutId);
        }
        if (this.rootElement.contains(this.widgetContainer.element)) {
            this.rootElement.removeChild(this.widgetContainer.element);
        }
    }
}