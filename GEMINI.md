# Gemini Project: Skeech - Multiplayer Skeeball Game

## Project Overview

This is a real-time multiplayer skeeball game built with TypeScript and React. The game features a realistic physics engine, a canvas-based renderer, and multiplayer functionality powered by Supabase.

**Key Technologies:**

*   **Frontend:** TypeScript, React
*   **Real-time Multiplayer:** Supabase
*   **Physics:** Custom 2D physics engine
*   **Rendering:** HTML5 Canvas

**Architecture:**

The application is structured around a main `Skeech` class in `src/index.tsx` which controls the game logic, state, and user interactions. Other key components include:

*   `BoardModel.tsx`: Defines the geometry and layout of the skeeball board.
*   `PhysicsEngine.tsx`: Simulates the ball's movement, collisions, and physics.
*   `Renderer.tsx`: Handles all rendering to the HTML5 canvas, including the board, ball, and UI elements.
*   `LobbyManager.ts` and `MultiPlayerModel.ts`: Manage the real-time multiplayer communication with Supabase.

## Building and Running

The project uses `npm` for dependency management and running scripts.

**1. Installation:**

```bash
npm install
```

**2. Running the Development Server:**

```bash
npm start
```

This will start the development server and open the game in your browser at [http://localhost:3000](http://localhost:3000).

**3. Running Tests:**

The project has two test scripts:

*   **Unit Tests:**
    ```bash
    npm test
    ```
*   **Multiplayer Regression Tests:**
    ```bash
    npm run test:multiplayer
    ```
    **IMPORTANT:** These tests are critical and must be run before and after making any changes to the multiplayer logic.

**4. Building for Production:**

```bash
npm run build
```

This will create a production-ready build in the `build` directory.

## Development Conventions

*   **Multiplayer Development:** All multiplayer development must follow the workflow outlined in `MULTIPLAYER_WORKFLOW.md`. This includes running the multiplayer regression tests before and after any changes.
*   **State Management:** The core game state is managed within the `Skeech` class. For multiplayer games, the state is synchronized with Supabase.
*   **Code Style:** The project uses TypeScript and follows standard React conventions. The code is generally well-structured, with clear separation of concerns between the game logic, physics, and rendering.
*   **Testing:** There is a strong emphasis on testing, particularly for the complex multiplayer logic. The `multiplayer-regression-tests.js` file contains a suite of tests to prevent regressions.
