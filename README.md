# Skeech - Multiplayer Skeeball Game

A TypeScript React skeeball game with real-time multiplayer support via Supabase.

## 🎯 Quick Start

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000) to play!

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in the browser.

The page will reload if you make edits.\
You will also see any lint errors in the console.

### `npm test`

Launches the React test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run test:multiplayer` ⭐

**🚨 CRITICAL: Run this before making ANY multiplayer changes!**

Runs comprehensive regression tests for multiplayer game logic, covering:
- Ball reset and physics state management
- Turn transitions between players  
- State synchronization between host/guest
- nextBall/resetBall/endTurn edge cases
- Physics callback routing (active vs passive players)

```bash
npm run test:multiplayer
```

**Expected output:**
```
=== Multiplayer Regression Test Suite ===
...
Passed: 14/14
✅ All multiplayer tests passed!
```

**If tests fail:** 🚨 **DO NOT COMMIT** - fix the regression first!

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can’t go back!**

If you aren’t satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you’re on your own.

You don’t have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn’t feel obligated to use this feature. However we understand that this tool wouldn’t be useful if you couldn’t customize it when you are ready for it.

## 🧪 Testing Strategy

### Multiplayer Regression Testing

The multiplayer game logic is particularly brittle and prone to regressions. We've implemented comprehensive regression tests to catch issues early.

#### When to Run Tests

**ALWAYS run before:**
- Modifying `src/index.tsx` (especially multiplayer logic)
- Changing `nextBall()`, `resetBall()`, `handleTurnTransition()` 
- Updating physics callbacks or state synchronization
- Making any changes to turn/ball/scoring logic

**Command:**
```bash
npm run test:multiplayer
```

#### What the Tests Cover

1. **State Synchronization**: Host/Guest sync scores, ball counts, turn status
2. **Turn Transitions**: Guest→Host and Host→Guest transitions work correctly  
3. **Ball Reset Logic**: Ball size, position, physics state properly reset
4. **Physics Callbacks**: Only active player processes physics events
5. **4-Ball Sequences**: Complete turn cycles without regressions
6. **Edge Cases**: Sink animations, passive player behavior, etc.

#### Test Files

- `multiplayer-regression-tests.js` - Main test suite (14 scenarios)
- `MULTIPLAYER_WORKFLOW.md` - Development workflow guide

#### Adding New Tests

When you find a new bug:

1. **Reproduce** the exact scenario that breaks
2. **Add a test case** to `multiplayer-regression-tests.js`
3. **Verify the test fails** with the current code  
4. **Fix the bug** and ensure the test passes
5. **Run full suite** to ensure no new regressions

Example test case:
```javascript
{
  name: "Your Bug Description",
  description: "Detailed explanation of the scenario",
  type: "nextBall", // or "resetBall", "turnTransition", etc.
  setup: { /* initial state */ },
  expected: { /* expected results */ }
}
```

#### Common Brittle Areas

The following areas are particularly prone to breaking:

- **Ball reset after opponent rolls** (sink animation interference)
- **Turn transition timing** (when to reset ball count)  
- **State sync order** (which state updates happen when)
- **Physics callback routing** (active vs passive player behavior)
- **Multiplayer vs solo mode differences**

### Development Workflow  

See `MULTIPLAYER_WORKFLOW.md` for detailed development guidelines and debugging checklists.

## 🎮 Game Features

- **Solo Mode**: Practice skeeball with realistic physics
- **Multiplayer Mode**: Real-time games via Supabase
- **Physics Engine**: Accurate ball physics with spin, friction, rim behavior
- **Scoring System**: Traditional skeeball scoring with bust protection
- **Responsive Design**: Works on desktop and mobile devices

## 🏗️ Architecture

- **Frontend**: TypeScript + React + HTML5 Canvas
- **Physics**: Custom deterministic physics engine
- **Multiplayer**: Supabase Realtime for state synchronization  
- **State Management**: Centralized game state with authoritative updates
- **Rendering**: Canvas-based 2D graphics with world/screen coordinate systems

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).
