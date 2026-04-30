# Side-Scroller Migration Plan

## Implementation Todo (Live Progress Tracker)
- [x] State scaffold + mode switch (`GameState.mode`, boot menu 1/2 keys)
- [x] Stage physics (gravity, collision, jump, camera)
- [x] Stage render (platforms, goals, hazards, win screen)
- [x] Save schema (versioning, migration, mode persistence)
- [x] Persist fix (stage clears merge bestTimes/starRatings/levelUnlocks)
- [x] Unlock gates (level 2 locked until level 1 cleared, enforced in startGame)
- [x] Nav keys (ArrowLeft/Right select level in boot, mode toggle 1/2 keys)
- [x] Floor collision (player no longer falls through; fix by setting `playerOnGround = true` on stage spawn/reset and preserving grounded state when entering stage mode)
- [~] Infinite mode validation (code review pass; update path clean, defaults correct; runtime test needed)
- [ ] Save/load round-trip test (old→new save upgrade, new save persistence)
- [ ] Editor wire-up (stub exists; defer to future if time)

**Status: 8/11 core items done. Both modes boot. Stage playable + unlocks enforced + floor collision fixed. Infinite path code-validated, runtime test needed. ~80% implementation complete.**

## Goal
Change the current infinite runner / survival umbrella game into a side-scrolling platformer while preserving the current visual style, ASCII art aesthetic, and existing game systems where appropriate.

## Progress Tracker
- [x] State and mode scaffold (100%): `GameState.mode`, version fields, platform/camera/goal state, boot menu mode selection (1/2 keys).
- [x] Stage physics and camera (100%): gravity, collision, platform jump, camera follow, level bounds.
- [x] Stage render and win flow (100%): draw platforms/goals/hazards, camera translate, win/lose screens, stage hazard emitters.
- [x] Settings and save schema (100%): `SaveData` struct, versioning, migration helpers, mode persistence, best-time/unlock tracking.
- [~] Progression and persistence (80%): merge fix applied for stage clears (bestTimes/starRatings/levelUnlocks now deep-merge), but unlock unlock gates not fully tested.
- [~] Level select and editor (20%): navigation keys wired (ArrowLeft/Right in boot), UI stubs in place (`menu.ts`, `editor.ts`), visual feedback minimal.
- [ ] Polish legacy mode (0%): infinite mode path intact but not explicitly validated post-refactor.
- [ ] QA and migration checks (0%): save/load migration untested; old-save upgrade path not validated; both modes under load not tested.

**Summary: 4/8 done, 2 ~60% done, 2 pending. Playable: stage mode fully, infinite mode likely functional.**

## Current game state
The current game is a weather survival game with these core features:
- Player is a traveler protected by an umbrella.
- The game is fundamentally an infinite runner / survival game: hazards fall from clouds and the player avoids being hit while score increases over time.
- Gameplay is based on survival time and score, with difficulty ramping through weather types and cloud spawn rates.
- Controls are pointer drag / touch drag for the umbrella and keyboard for boot menu / restart.
- Actor state is already built with physics-like properties for traveler and umbrella positions, but the traveler is currently anchored to ground and automatically jumps as a cosmetic behavior.
- Assets are text-based ASCII glyphs rendered on canvas, including traveler sprites, umbrella art, cloud field, and terrain.
- There are power-ups, scoring, combo text popups, and a HUD.

## Original game intent
The original design was a terminal-themed browser game in the style of `pretext-breaker`, with a terminal boot prompt, rain/snow/hail hazards, and an umbrella mechanic.

## What changed from the original design to the current game
- The game moved from a basic umbrella blocker concept to a more complete hazard-driven survival runner with:
  - dynamic cloud spawning and weather variation
  - multiple hazard types and unlock levels
  - pooled particle effects, umbrella slides, and ground snow accumulation
  - power-up pickups and temporary buffs
  - score / best score persistence and combo system
- Traveler rendering became richer with multiple unlockable sprites and jump animation variants.
- Background rendering was improved with ASCII text wrapping around obstacles and cloud field effects.
- The input model shifted to pointer-based umbrella control rather than direct platformer movement.

## Side-scroller target design
The new side-scrolling platformer should include:
- Side-scrolling/platform traversal rather than infinite spawn avoidance.
- Level-style platforms, gaps, and hazards in a designed stage or procedural sections.
- The traveler controlled by keyboard movement (left/right/jump), with umbrella positioning preserved through mouse click/drag like the original game.
- A ground and platform collision system with gravity, jumping, and landing.
- The umbrella reused as a defensive/offensive tool, not just a drag shield.
- A menu/level select flow so players can choose stages, review objectives, select modes, and launch play sessions.
- Goals such as reaching a destination, collecting items, or surviving a fixed level rather than endless score chase.
- Legacy infinite runner remains available as a selectable mode in the main menu.
- Preserve both gameplay modes by making `GameState.mode` the runtime switch and keeping legacy runner state/logic behind `mode === 'infinite'`.

## High-level migration tasks
1. Replace infinite runner state with side-scroller state.
2. Add gravity and platform collision.
3. Convert input and player control scheme.
4. Rework hazards and obstacle spawning into stage hazards.
5. Add a menu and level select flow for stage selection and restart.
6. Expand settings and options so players can customize controls, audio, visuals, and gameplay.
7. Adapt rendering for platform geometry.
8. Preserve/repurpose existing systems: HUD, power-ups, score, ASCII theme.

## Detailed plan

### 1. State model changes
- Keep `GameState`, but change or add fields:
  - `mode: 'infinite' | 'stage'`
  - `saveVersion: number`
  - `schemaVersion: number`
  - `playerOnGround: boolean`.
  - `playerJumpState` / `jumpBuffered` if needed.
  - `platforms: Platform[]` and optional `levelLayout: LevelSection[]`.
  - `cameraX: number` for side-scrolling.
  - `scrollTargetX: number` / `scrollSpeed`.
  - `goalX: number` or `goalArea` for each stage.
  - `hazards` can remain but change spawn logic to be level-placed instead of cloud-emitted.
- Keep infinite-runner state fields available while `mode === 'infinite'` so the legacy mode survives the migration.
- Retain `travelerX`, `travelerY`, `travelerVX`, `travelerVY`, but repurpose for player movement and platform collisions.
- Keep `umbrellaX`, `umbrellaY`, `umbrellaVY` if umbrella remains an active object, but likely make it follow the player or as a deployable shield.
- Remove or repurpose fields specific to timed infinite runner: `spawnTimer`, `spawnInterval`, `clouds`, `groundOffset`, `windX`, `windTargetX`, `windChangeTimer`, `windGustTimer` if they become irrelevant. Explicitly remove the legacy wind mechanic from the new platformer mode.

### New game state definition
- Define the new `GameState` in code with the following fields:
  - `mode: 'infinite' | 'stage'`
  - `saveVersion: number`
  - `schemaVersion: number`
  - `player: {
      x: number;
      y: number;
      vx: number;
      vy: number;
      onGround: boolean;
      jumpState?: string;
      color?: string;
    }`
  - `umbrella: {
      x: number;
      y: number;
      vy: number;
      active: boolean;
      behavior: 'follow' | 'shield' | 'deploy';
    }`
  - `camera: {
      x: number;
      targetX: number;
      scrollSpeed: number;
      bounds: { minX: number; maxX: number; minY?: number; maxY?: number; };
    }`
  - `platforms: Platform[]`
  - `hazards: Hazard[]`
  - `goal: { x: number; y: number; width: number; height: number; type: string; color?: string; }`
  - `score: { current: number; best: number; time: number; }`
  - `level: { width: number; height: number; theme?: string; }`
  - `editorState?: LevelEditorState`
- Store the state definition in `src/game.ts` or `src/level.ts` and use it as the authoritative runtime model.

### 2. Input model changes
- Add or emphasize keyboard controls for platformer movement:
  - `ArrowLeft` / `a` = move left.
  - `ArrowRight` / `d` = move right.
  - `Space` / `w` / `ArrowUp` = jump.
  - Keep original umbrella click/drag pointer input for shield positioning, separate from keyboard movement.
- Update `handleKeyDown`, `handleKeyUp` and `handlePointerMove` to support walking and jumping.
- Retain pointer behavior for umbrella aiming if it is still used as a shield.

### 3. Physics and collision
- Add gravity constant and terminal velocity.
- Add platform collision detection and resolution.
- Use `playerOnGround` to allow jump only when grounded.
- Use `travelerBaseY` only as a fallback for initial ground height; not as constant anchor.
- Implement horizontal movement acceleration and friction or immediate velocity.
- Ensure the traveler can land on platforms, fall through gaps, and walk along ground.

### 4. Level / platform data
- Create a platform data type in `game.ts` or a new `level.ts`:
  - `type PlatformKind = 'solid' | 'floating' | 'wall' | 'moving' | 'cloud' | 'hazard';`
  - `interface Platform { x: number; y: number; w: number; h: number; kind: PlatformKind; style?: string; color?: string; properties?: Record<string, any>; }`
  - Define different platform kinds in code so the editor and runtime can distinguish ground, floating ledges, vertical walls, moving platforms, cloud platforms, and hazard surfaces.
  - Allow optional `color` in level data so each platform, cloud, hazard, collectible, and the player can override default palette colors.
  - Treat cloud platforms as first-class level objects with weather properties such as `weatherType`, `emitInterval`, `surfaceBehavior`, and optional `slippery` or `floating` rules.
  - Cloud platforms emit hazard objects, while the level data still keeps `hazards` as separate entities so hazards and emitters remain distinct.
  - Add a `version` field to level JSON and settings JSON so schema migration is possible when format changes.
- Build one or more static level layouts for an introductory stage.
- Optionally create procedural platform generation for replay value.
- Add a `goal` area or end-of-stage marker.

### 5. Hazard adaptation
- Reuse existing hazard types as side-scrolling platform obstacles:
  - falling rain/hail should be emitted from cloud objects placed in the level, with weather tied to stage clouds over platforms.
  - spikes, gaps, moving hazards, or cloud-based projectiles can be added.
- Convert cloud objects into active hazard emitters rather than only background decor.
  - Cloud platforms emit hazard objects, while `hazards` stay as separate runtime entities.

### 6. Rendering changes
- Render platforms as ASCII blocks or ground segments.
- Add camera scrolling logic so the world moves relative to the traveler.
- Clamp the camera to stage bounds, support dead zones/smooth follow, and handle fall-off-screen logic.
- Keep the current text/wrapping style for background and weather.
- Apply color metadata from level objects and player state in the render pipeline so platforms, hazards, clouds, collectibles, and the player can override default colors.
- Render the player on platforms with jump/run frames and directional facing.
- Keep the terminal UI and HUD, but change score display to stage progress or level timer.

### 7. Gameplay loop and goals
- Change the win/lose conditions:
  - Win: reach the stage goal, clear a level, or collect a target.
  - Lose: lose all HP from hazards or fall off screen.
- Define scoring metrics for platformer mode: completion time, collectibles, remaining HP, and optional legacy score-over-time.
- Add stage progression with unlock conditions, level tiers, and optional best-time / star rating systems.
  - Persist progression using `levelMetadata.unlocked`, `progress.bestTime`, `progress.starRating`, and save/load state so unlock conditions survive reloads.

### 8. Settings and options
- Add a settings section in the main menu and/or pause screen for controls, audio, and visual preferences.
- Support remappable keys, sound/music volume, text/particle density, and optional color/palette mode.
- Store settings in persistent local storage or the existing save state so preferences survive reloads.
- Add persistent best time and progress state so level unlocks and performance data carry across sessions.
- Add a legacy-save migration path for old infinite-runner data so legacy progress and settings can be preserved when the player switches modes.
- Add migration helpers such as `migrateSettings(data)` and `migrateLevelData(data)` in `src/settings.ts` or `src/io.ts`, using `schemaVersion` values to upgrade old data on load.

### 9. Preserve strong existing systems
- Reuse the ASCII art assets and traveler sprite framework.
- Reuse power-up code by re-targeting pickup spawn triggers to platform traversal events.
- Keep the current HUD and settings structure.
- Preserve score persistence for best level performance, or convert it to best time / best stage reached.
- Extend the existing persistence model to save user settings, level unlock state, and best times.

## Implementation phases
1. **Prepare state and input**
   - Create scaffolding modules for new platformer systems: `src/level.ts`, `src/menu.ts`, `src/editor.ts`, and optional `src/camera.ts`.
   - Add new `GameState` fields for `levelMode`, `cameraX`, `platforms`, `playerOnGround`, `playerJumpState`, and `goal` in `src/game.ts` or a shared state module.
   - Refactor existing `src/game.ts` by extracting cloud/hazard and input logic into focused helper functions before adding platformer-specific behavior.
   - Move UI-specific bootstrap/menu logic out of update loops and into `src/menu.ts`/`src/ui/*` so state and render remain separate.
   - Update `handleKeyDown`, `handleKeyUp`, and `handlePointerMove` in the input module (`src/input.ts` or `src/game.ts`) to support left/right movement and jumping.
   - Stop treating the traveler as infinite-runner anchored to ground by removing or repurposing `spawnTimer`, `windX`, `windTargetX`, `windChangeTimer`, `windGustTimer`, and `groundOffset` logic in `src/game.ts`; remove the legacy wind mechanic from platformer mode.

2. **Platform physics**
   - Add gravity, terminal velocity, and collision resolution in `src/physics.ts` or `src/game.ts`.
   - Implement ground/platform detection with `Platform` objects and `playerOnGround` state.
   - Add player movement, jump handling, and separate platform type definitions (`solid`, `floating`, `wall`, `moving`, `hazard`) in code.

3. **Level layout and camera**
   - Define initial stage platform geometry in `src/level.ts` or built-in JSON level assets.
   - Add side-scrolling camera follow logic in `src/camera.ts` or `src/game.ts`, using `cameraX` and `scrollTargetX`.
   - Update render path in `src/render.ts` or `src/game.ts` to draw platforms, vertical walls, goal markers, and stage bounds.

4. **Hazard and weather conversion**
   - Convert existing cloud/hazard systems in `src/hazards.ts` to stage-based hazards and emitter definitions.
   - Add platform-aware hazard placement and trigger handling in the level loader or update loop.

5. **UI and win/lose flow**
   - Change scoring logic in `src/hud.ts` / `src/game.ts` to reflect stage completion, progress, or time.
   - Implement a menu and level select screen in `src/menu.ts` or `src/ui.ts`, with transitions into `src/game.ts` play state.
   - Include mode selection in the main menu so players can choose between the new platformer and the legacy infinite runner.
   - Keep separate win/lose and HUD flows for `mode === 'stage'` and `mode === 'infinite'`, while reusing shared UI components where possible.
   - Level select should show level details, objectives, best time, star rating, and unlocked tier/progression state.
   - Add a settings menu in `src/settings.ts` or `src/ui.ts` for controls, audio, visuals, and gameplay toggles.
   - Store and load user settings, best times, and level unlock state with a persisted save model in `src/settings.ts`, `src/save.ts`, or similar.
   - Implement tutorial and control hint screens for platformer mode and mode-switch UI so new players understand movement, jumping, and menu flow.
   - Implement level goal, win state, and lose conditions in `src/game.ts`.
   - Update HUD text and instructions in the UI module to reflect platformer controls and objectives.

6. **Level creator support**
   - Add an editor UI for building platform layouts, vertical walls, hazards, and goals in `src/editor.ts` or `src/ui.ts`.
   - Implement JSON save/load in `src/level.ts` or `src/io.ts` and use the sample level builder schema for serialization.
   - Support test/play mode from the editor.
   - Keep the editor consistent with the ASCII/terminal aesthetic.

7. **Polish**
   - Add jump/run sprite frames.
   - Retune physics and movement feels.
   - Add platformer-specific power-ups.
   - Keep terminal aesthetic and ASCII styling.

8. **Quality and validation**
   - Add QA/test validation for both platformer and legacy infinite modes, including mode switching, save/load, and schema migration.
   - Add automated or manual regression checks for old infinite-runner state when the new platformer is active.
   - Validate exported/imported JSON level files in the editor and preserve level asset metadata in the manifest.
   - Ensure unhandled `GameState.mode` values fallback safely and recover to a default playable mode.

## Code impact and file map
- `src/game.ts`
  - Central state model: add `mode`, `saveVersion`, `schemaVersion`, `platforms`, `camera`, `goal`, progression metadata, `editorState`.
  - `createInitialState()`: initialize platformer fields, preserve existing runner state only as legacy/infinite mode.
  - Input handlers: extend `handleKeyDown`, `handleKeyUp`, `handlePointerMove`, `handlePointerDown`, `handlePointerUp` for keyboard movement + mouse umbrella control + menu/level select interactions.
  - Update loop: replace infinite-runner spawn/update logic with gravity, platform collision, stage goal/win/lose, and hazard emitter support.
  - Cloud/hazard systems: convert `Cloud` into stage emitter metadata while retaining `hazards` as runtime objects.
  - Persistence helpers: expand from best-score only to settings/progress save/load and schema migration.
- `src/main.ts`
  - Rendering: camera follow, platform drawing, vertical walls, goals, HUD updates, score/time/best-time display.
  - Boot/menu flow: adapt existing boot and game-over render paths for stage selection and menu transitions.
  - Existing cloud/background rendering remains but must become camera-aware.
- `src/rendering/input.ts`
  - Event binding for mouse/touch umbrella click-drag, keyboard movement, and in-game UI button interaction.
- `src/ui/settings.ts`
  - Expand settings overlay from single opacity slider to full control/audio/visual options.
  - Persist settings to localStorage or save state and implement `migrateSettings(data)`.
- `src/power-ups.ts`
  - Preserve power-up pickup, runtime, and combo logic while adapting spawn triggers to platform/level events.
- `src/assets.ts`
  - Add platform glyph/style definitions, cloud emitter visuals, goal markers, and collectible icons.
  - Track any new level/editor assets or JSON export files in the project manifest or asset registry.
- `src/rendering/background.ts`
  - Adapt ASCII background layering to side-scrolling camera and new obstacle occluders.
- `src/style.css`
  - Add styles for menu screens, settings overlay, level select UI, and editor panels.
- `src/rendering/canvas.ts`
  - Minor viewport/camera coordinate adjustments for side-scrolling mode.
- `src/main.ts`, `src/ui/settings.ts`, and `src/rendering/background.ts`
  - Contain existing bootstrap/input/render coupling that should be refactored into smaller helpers for readability.

- New or expanded modules:
  - `src/level.ts` for level schema, platform/hazard definitions, cloud emitter metadata, and versioned JSON.
  - `src/menu.ts` for menu/level select flow, stage detail panels, objectives, and unlock tier display.
  - `src/io.ts` or `src/save.ts` for save/load persistence, migration helpers, settings/progress serialization.
  - `src/editor.ts` for level editor UI, JSON export/import, and test/play integration.
  - Optional `src/camera.ts` for camera follow and bounds logic.

> Note: repository currently does not contain `src/level.ts`, `src/menu.ts`, or `src/editor.ts`; these are new modules required for migration.

### Refactor and readability notes
- Keep state mutations centralized in `src/game.ts`; avoid spreading core gameplay state across many modules.
- Extract reusable platform/collision types into `src/level.ts` or `src/types.ts` so the editor, renderer, and game logic share a single schema.
- Move camera and stage-bounds math into a dedicated helper (`src/camera.ts`) to avoid mixing scroll logic with rendering and input.
- Keep cloud emitter logic separate from rendered cloud visuals: `src/game.ts` handles runtime hazard emission, while `src/main.ts` / `src/rendering/background.ts` handle drawing.
- Split large update loops in `src/game.ts` into phase-specific functions (`updatePlaying`, `updateClouds`, `updateHazards`, `updatePhysics`) to reduce cognitive load.
- Extract existing cloud and hazard code from `src/game.ts` into dedicated helpers or modules before changing behavior to stage-based emitters.
- Refactor `src/main.ts` draw code into small renderer functions for platforms, hazards, HUD, and background so each concern is obvious.
- Separate UI state from render state by keeping settings/menu model data in `src/ui/settings.ts` and avoiding direct DOM logic inside game update loops.
- Refactor the input event pipeline so `src/rendering/input.ts` only maps raw events to state actions, leaving game logic in `src/game.ts`.
- Keep save/load and migration logic in `src/io.ts` / `src/save.ts` with pure conversion helpers and no direct rendering dependencies.
- Favor plain JSON schema and small conversion utilities for `migrateSettings()` / `migrateLevelData()` rather than one large parser.
- Use descriptive state field names and document legacy fields to make future cleanup easier.
- Prefer composition over inheritance for editor, menu, and game modes so adding `editorState`/`levelState` is low-friction.

This code impact section reflects the current source layout and where the migration changes must be implemented.

## Level creator plan

### Objectives
- Enable designing platform stages directly inside the game engine.
- Make level data easy to author, reuse, and iterate.
- Preserve the ASCII / terminal styling of the game even in the editor.
- Support both manual placement and data-driven layout.

### Editor features
- Platform placement:
  - draw solid floor segments, floating platforms, vertical walls, and cloud platforms.
  - define platform dimensions and position with keyboard or pointer.
  - support orthogonal shapes so designers can lay down vertical walls and stair-like structures.
  - support cloud-object placement as a first-class platform tool, with weather type and emission interval settings.
- Hazard placement:
  - place weather emitters, falling hazards, or static traps.
  - configure hazard type, spawn timing, and behavior.
- Goal placement:
  - position checkpoint or exit markers.
  - optionally place collectibles or power-up pickups.
- Input/editor UX:
  - support grid snapping, object selection, drag-to-draw placement, undo/redo, and a “playtest current level” shortcut.
  - support mobile/touch fallback for level editing and player movement if needed.
  - add object/player color selection in the editor so designers can choose colors per platform, cloud, hazard, collectible, and player sprite.
- Camera / viewport preview:
  - preview the stage as it will appear in the side-scrolling platformer.
  - show grid lines or ASCII block outlines in the editor.
- Save / load:
  - export/import stage definitions as JSON.
  - support a built-in `levels/` folder or a `levelData` asset file.

### Implementation steps
1. Add `LevelEditorState` and a new editor phase (`phase: 'editor' | 'boot' | 'playing' | 'dead'`).
2. Add core level definition types:
   - `Platform` with `x`, `y`, `w`, `h`, `type`, `color`, `flags`.
   - `HazardSpawn` or `StageHazard` with `x`, `y`, `type`, `pattern`, `color`.
   - `LevelData` containing platforms, hazards, goal, optional metadata and palette/color overrides.
3. Build a lightweight editor in the UI:
   - use existing canvas rendering and input handling.
   - support pointer drag to draw platforms and click to place hazards.
   - add keyboard shortcuts for grid snapping and undo/redo.
4. Add a test-play workflow:
   - switch from editor to play mode preserving the current level data.
   - add a fast “play level” button and `Esc` to return to editor.
5. Store stage definitions:
   - JSON export/import as the canonical level format.
   - optionally add a `.ts`-level loader that converts level JSON into game state.
6. Add one or two sample built-in levels to validate the editor.

### Sample level builder JSON
A canonical JSON structure for authored levels should support metadata, player start, goal, platforms, vertical walls, hazards, and collectibles.

```json
{
  "metadata": {
    "name": "intro-stage-01",
    "author": "designer",
    "width": 3200,
    "height": 720,
    "gridSize": 32,
    "theme": "terminal-platformer"
  },
  "player": {
    "startX": 128,
    "startY": 544,
    "color": "#f2c94c"
  },
  "goal": {
    "x": 3000,
    "y": 528,
    "width": 128,
    "height": 128,
    "type": "exit",
    "color": "#56ccf2"
  },
  "platforms": [
    {
      "id": "ground-1",
      "x": 0,
      "y": 640,
      "width": 3200,
      "height": 80,
      "type": "solid",
      "style": "ascii-ground",
      "color": "#4a4a4a"
    },
    {
      "id": "floating-1",
      "x": 800,
      "y": 480,
      "width": 256,
      "height": 32,
      "type": "floating",
      "style": "ascii-platform",
      "color": "#7b8a8b"
    },
    {
      "id": "wall-1",
      "x": 1200,
      "y": 360,
      "width": 32,
      "height": 256,
      "type": "wall",
      "style": "ascii-wall",
      "color": "#2f80ed"
    },
    {
      "id": "cloud-1",
      "x": 950,
      "y": 64,
      "width": 192,
      "height": 64,
      "type": "cloud",
      "style": "ascii-cloud",
      "weather": "rain",
      "interval": 1200,
      "surfaceBehavior": "floating",
      "color": "#9b51e0"
    },
    {
      "id": "cloud-2",
      "x": 1400,
      "y": 80,
      "width": 160,
      "height": 56,
      "type": "cloud",
      "style": "ascii-cloud",
      "weather": "hail",
      "interval": 900,
      "surfaceBehavior": "slippery",
      "color": "#56ccf2"
    }
  ],
  "hazards": [
    {
      "id": "spike-1",
      "x": 1500,
      "y": 608,
      "width": 64,
      "height": 32,
      "type": "static-spike"
    }
  ],
  "collectibles": [
    {
      "id": "star-1",
      "x": 820,
      "y": 432,
      "type": "score",
      "value": 100,
      "color": "#f2994a"
    },
    {
      "id": "powerup-umbrella",
      "x": 2280,
      "y": 496,
      "type": "powerup",
      "power": "shield",
      "color": "#6fcf97"
    }
  ]
}
```

### Integration notes
- Editor design should reuse current rendering and input modules where possible.
- Keep level data simple enough that it can be edited manually; avoid binary serialization.
- Use the current ASCII art quality as a selling point: the editor should feel like building a text-based terminal world.

## Risks and notes
- The current codebase is already built around a vertically stacked hazard world. Platform collision will require significant state and update changes in `src/game.ts`.
- Some infinite-runner cleanup is needed to avoid carrying unused cloud/hazard timers into the platformer.
- Because rendering is ASCII-based, platform design should favor horizontal blocks and simple glyph outlines.

## Suggested first commits
1. `feat: add platformer state and keyboard movement`.
2. `feat: implement gravity, ground collision, and jump support`.
3. `feat: add platform layout and camera scrolling`.
4. `feat: convert hazard spawns to platformer obstacles`.
5. `chore: preserve ASCII HUD and power-up systems for platformer mode`.

## Final game state
The new game state is now a stage-based side-scrolling platformer that retains the original ASCII terminal aesthetic.
- `mode` is primarily `stage` with optional `infinite` support for replay or bonus modes.
- `player` is fully mobile with `x`, `y`, `vx`, `vy`, `onGround`, `jumpState`, and optional `color` for palette customization.
- `umbrella` is an active object with follow/shield/deploy behavior and can interact with weather hazards.
- `camera` follows the player horizontally, clamps to level bounds, and supports smooth transitions.
- `platforms` are typed objects (`solid`, `floating`, `wall`, `cloud`, `moving`, `hazard`) and may include `color`, `style`, and weather/emitter properties.
- `cloud` platforms are now first-class level objects that can emit rain, hail, or other weather effects over stage areas.
- `hazards`, `collectibles`, and `goal` all support metadata and optional color overrides for designer-driven visuals.
- `score` can track stage completion time, collectible count, and legacy time-based score for continuity with the original game.
- `level` stores dimension, theme, and palette metadata, while `editorState` optionally holds in-progress design state.

This final game state definition is intended to be the authoritative runtime model in `src/game.ts` or `src/level.ts`, with JSON-driven level data serialized through the editor.

---

This plan keeps the existing game identity intact while shifting the game from endless survival to an authored platformer experience.
