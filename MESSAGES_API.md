# Messages.json API Documentation

## Overview
The `messages.json` file controls all in-game messages displayed during gameplay. This system supports dynamic message selection based on game state, player progression, and specific triggers.

## Message Structure

```typescript
interface Message {
  id: string;                    // Unique identifier
  text: string[];               // Message text (array for multi-part messages)
  type: "general" | "hint" | "multi-part";
  priority?: number;            // Message priority (0-10, higher = more important)
  progression?: ProgressionFilter;
  trigger?: string;             // Event that triggers this message
  triggerValue?: any;          // Value for trigger comparison
  positioning?: PositionConfig; // Visual positioning and styling
}
```

## Message Types

### `general`
- Single message displayed once
- Example: `["Nice roll!"]`

### `hint`
- Instructional messages for players
- Example: `["Hint: to get a skroll, roll a 1, 3, and 5 in one frame."]`

### `story`
- Sequential narrative messages that span multiple turns/rolls
- Can be interrupted by higher priority messages but resume later
- Perfect for building atmosphere and engagement over time

### `multi-part`
Sequential messages with two different timing modes:

**Time-based sequence** (with `positioning.delay`):
- All parts show automatically with timing delays
- Perfect for word-by-word effects like "SCROLL" → "TO" → "ROLL"
- Example: `["SCROLL", "TO", "ROLL"]` with `delay: 600`

**Roll-based sequence** (no `positioning.delay`):
- Next part shows on each subsequent roll/trigger
- Perfect for jokes or conversations
- Example: `["Knock knock...", "Who's there?", "Skeech."]`

## Progression Filtering

Control when messages appear based on player statistics:

```typescript
interface ProgressionFilter {
  minGames?: number;     // Minimum games played
  maxGames?: number;     // Maximum games played
  minRolls?: number;     // Minimum total rolls
  maxRolls?: number;     // Maximum total rolls
  minSkeeches?: number;  // Minimum skeeches achieved
  maxSkeeches?: number;  // Maximum skeeches achieved
}
```

**Examples:**
```json
// Show only after 5+ games
"progression": { "minGames": 5 }

// Show only between games 10-50
"progression": { "minGames": 10, "maxGames": 50 }

// Show only to experienced players
"progression": { "minRolls": 100, "minSkeeches": 3 }
```

## Triggers

Messages can be triggered by specific game events:

| Trigger | Description | TriggerValue |
|---------|-------------|--------------|
| `consecutiveDitches` | Multiple ditches in a row | Number (e.g., 3) |
| `turn_start` | Player's turn begins | Not used |
| `high_velocity` | Ball thrown too hard | Velocity threshold (e.g., -425) |
| `medium_velocity` | Ball thrown moderately hard | Velocity threshold (e.g., -350) |
| `score_1_point` | Player scores 1 point | Not used |
| `score_3_points` | Player scores 3 points | Not used |
| `score_5_points` | Player scores 5 points (bullseye) | Not used |
| `almostSkeech` | Close to achieving skeech | Not used |
| `retribution_failed` | Retribution round failed | Not used |

**Example:**
```json
{
  "trigger": "consecutiveDitches",
  "triggerValue": 3
}
```

## Positioning & Visual Effects

### Positioning Modes

#### `random` (default)
Messages appear at random locations on the board.

#### `fixed`
Messages appear at specific coordinates:
```json
"positioning": {
  "mode": "fixed",
  "startX": 0.5,    // 0.0-1.0 (0.5 = center)
  "startY": 0.4     // 0.0-1.0 (0.0 = top)
}
```

#### `staggered`
Multi-part messages cascade downward with controlled spacing:
```json
"positioning": {
  "mode": "staggered",
  "startX": 0.5,              // Starting X position
  "startY": 0.35,             // Starting Y position
  "verticalSpacing": 0.08,    // Space between words (downward)
  "delay": 600                // Milliseconds between words (enables time-based sequence)
}
```

#### `reverse-stagger`
Multi-part messages cascade upward (opposite of staggered):
```json
"positioning": {
  "mode": "reverse-stagger",
  "startX": 0.5,              // Starting X position
  "startY": 0.65,             // Starting Y position (higher since going up)
  "verticalSpacing": 0.08,    // Space between words (upward)
  "delay": 600                // Milliseconds between words
}
```

#### `reading`
Multi-part messages flow like natural text (left-to-right, then wrap to next line):
```json
"positioning": {
  "mode": "reading",
  "startX": 0.5,                 // Center X position
  "startY": 0.4,                 // Starting Y position
  "wordsPerLine": 2,             // Words per line before wrapping
  "horizontalSpacing": 0.15,     // Space between words on same line
  "lineSpacing": 0.08,           // Space between lines (or uses verticalSpacing)
  "delay": 600                   // Milliseconds between words
}
```

**Important**: The `delay` parameter determines multi-part behavior:
- **With delay**: Time-based sequence (words appear automatically)
- **Without delay**: Roll-based sequence (next word on next roll)

### Visual Properties

```json
"positioning": {
  "duration": 2000,      // How long message stays (ms)
  "color": "amber",      // Text color: "red", "green", "blue", "amber", "orange"
  "fontSize": 28,        // Font size in pixels
  "effect": "glow"       // Animation: "glow", "pulse", "fade"
}
```

### Complete Positioning Example

```json
"positioning": {
  "mode": "staggered",
  "startX": 0.5,
  "startY": 0.35,
  "verticalSpacing": 0.08,
  "delay": 600,
  "duration": 2000,
  "color": "amber",
  "fontSize": 28,
  "effect": "glow"
}
```

## Message Priority System

Messages are prioritized to prevent clutter and ensure relevant feedback:

| Priority Level | Description | Examples |
|---------------|-------------|----------|
| **10** | Critical gameplay events | Score feedback, collisions |
| **8** | Important warnings | "TOO FAST!", velocity warnings |
| **6** | Achievement notifications | "BULLSEYE!", "SKEECH!" |
| **4** | Helpful hints and tips | Coaching messages, techniques |
| **2** | General encouragement | "Nice roll!", "Keep it up!" |
| **0** | Fun/random messages | "The rim gremlin is watching" |

**Queue Rules:**
- Only one message displays at a time
- Higher priority messages interrupt lower priority ones
- Roll-specific triggers (velocity, score) don't queue for future rolls
- Random messages only appear when no triggered messages are pending

## Message Frequency Control

Control how often random messages appear:

```typescript
// Adjust frequency (0.0 = never, 1.0 = every roll)
messageManager.setMessageFrequency(0.3); // 30% chance per roll

// Current settings
messageManager.messageFrequency = 0.3;           // 30% chance
messageManager.minTimeBetweenRandom = 5000;      // 5 seconds minimum gap
```

**Story Messages:**
- Have priority 1 (between triggered and random messages)
- Can be interrupted by higher priority events
- Resume automatically when slot becomes available
- Reset if too many rolls pass between parts (`maxGapRolls`)

## Message Selection Logic

1. **Priority Check**: Only show if no higher priority message is active
2. **Triggered Messages**: Check for event-triggered messages first
3. **Multi-part Continuation**: If a multi-part message is active, continue sequence
4. **Queue Management**: Roll-specific messages expire immediately, general messages can queue
5. **Filtered Messages**: Apply progression filters to available messages
6. **Random Selection**: Choose randomly from qualifying messages

## Complete Examples

### Basic Encouragement Message
```json
{
  "id": "keep_rolling",
  "text": ["Keep it up!"],
  "type": "general"
}
```

### Progression-Based Hint
```json
{
  "id": "advanced_tip",
  "text": ["Pro tip: aim for the corners!"],
  "type": "hint",
  "progression": {
    "minGames": 10,
    "minSkeeches": 2
  }
}
```

### Time-Based Multi-part Message
```json
{
  "id": "velocity_warning",
  "text": ["SLOW", "DOWN", "THERE!"],
  "type": "multi-part",
  "trigger": "high_velocity",
  "triggerValue": -400,
  "positioning": {
    "mode": "staggered",
    "startX": 0.5,
    "startY": 0.3,
    "verticalSpacing": 0.06,
    "delay": 400,              // ← Time-based: words appear automatically
    "duration": 1800,
    "color": "red",
    "fontSize": 26,
    "effect": "pulse"
  }
}
```

### Roll-Based Multi-part Message
```json
{
  "id": "knock_knock_joke",
  "text": ["Knock knock...", "Who's there?", "Skeech.", "Skeech who?", "Skeech you later!"],
  "type": "multi-part",
  "progression": { "minGames": 20 }
  // ← No positioning.delay = roll-based sequence
}
```

### Reading Mode Example
```json
{
  "id": "keep_calm_message",
  "text": ["Keep", "calm", "play", "more", "skeech!"],
  "type": "multi-part",
  "positioning": {
    "mode": "reading",
    "startX": 0.5,
    "startY": 0.4,
    "wordsPerLine": 2,
    "horizontalSpacing": 0.15,
    "lineSpacing": 0.08,
    "delay": 800,
    "duration": 1500,
    "color": "green",
    "fontSize": 22,
    "effect": "glow"
  }
}
```
**Result**: "Keep calm" (line 1) → "play more" (line 2) → "skeech!" (line 3)

### Story Message Example
```json
{
  "id": "mystery_story_1",
  "text": ["A mysterious figure enters the arcade..."],
  "type": "story",
  "story": {
    "sequence": 1,
    "storyId": "arcade_mystery",
    "maxGapRolls": 15
  },
  "progression": { "minGames": 3 },
  "positioning": {
    "mode": "fixed",
    "startX": 0.5,
    "startY": 0.65,
    "color": "blue",
    "fontSize": 18,
    "effect": "fade",
    "duration": 3000
  }
},
{
  "id": "mystery_story_2",
  "text": ["They approach your machine..."],
  "type": "story",
  "story": {
    "sequence": 2,
    "storyId": "arcade_mystery",
    "maxGapRolls": 15
  },
  "positioning": {
    "mode": "fixed",
    "startX": 0.5,
    "startY": 0.65,
    "color": "blue",
    "fontSize": 18,
    "effect": "fade",
    "duration": 3000
  }
}
```
**Result**: Story unfolds over multiple turns, can be interrupted by "SLOW DOWN!" but resumes later

### Score-Based Celebration
```json
{
  "id": "amazing_shot",
  "text": ["INCREDIBLE!"],
  "type": "general",
  "trigger": "score_5_points",
  "positioning": {
    "mode": "fixed",
    "startX": 0.5,
    "startY": 0.4,
    "color": "green",
    "fontSize": 32,
    "effect": "pulse",
    "duration": 3000
  }
}
```

## Tips for Creating Message Variety

1. **Use progression filtering** to create player journey
2. **Vary positioning** to avoid predictable placement
3. **Mix message types** (single, multi-part, hints)
4. **Create trigger-specific variations** for same events
5. **Use different visual effects** for different message tones
6. **Consider message timing** with duration and delay settings

## Color Reference
- `red`: Warnings, failures
- `orange`: Cautions, moderate alerts
- `amber`: Neutral, instructions
- `green`: Success, achievements
- `blue`: Information, turn notifications

## Effect Reference
- `glow`: Soft highlight effect
- `pulse`: Rhythmic size/opacity changes
- `fade`: Gentle appear/disappear