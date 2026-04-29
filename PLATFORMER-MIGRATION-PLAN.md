# Platformer Migration Plan

## Goal
Change the current infinite runner / survival umbrella game into a platformer while preserving the current visual style, ASCII art aesthetic, and existing game systems where appropriate.

## Current game state
The current game is a weather survival game with these core features:
- Player is a traveler protected by an umbrella.
- The game is fundamentally an infinite survivor: hazards fall from clouds and the player avoids being hit.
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

## Platformer target design
The new platformer should include:
- Side-scrolling/platform traversal rather than infinite spawn avoidance.
- Level-style platforms, gaps, and hazards in a designed stage or procedural sections.
- The traveler controlled by keyboard movement (left/right/jump) and optionally pointer for umbrella positioning.
- A ground and platform collision system with gravity, jumping, and landing.
- The umbrella reused as a defensive/offensive tool, not just a drag shield.
- Goals such as reaching a destination, collecting items, or surviving a fixed level rather than endless score chase.

## High-level migration tasks
1. Replace infinite runner state with platformer state.
2. Add gravity and platform collision.
3. Convert input and player control scheme.
4. Rework hazards and obstacle spawning into stage hazards.
5. Adapt rendering for platform geometry.
6. Preserve/repurpose existing systems: HUD, power-ups, score, ASCII theme.

## Detailed plan

### 1. State model changes
- Keep `GameState`, but change or add fields:
  - `levelMode: 'infinite' | 'stage'` or simply remove infinite-specific fields.
  - `playerOnGround: boolean`.
  - `playerJumpState` / `jumpBuffered` if needed.
  - `platforms: Platform[]` and optional `levelLayout: LevelSection[]`.
  - `cameraX: number` for side-scrolling.
  - `scrollTargetX: number` / `scrollSpeed`.
  - `goalX: number` or `goalArea` for each stage.
  - `hazards` can remain but change spawn logic to be level-placed instead of cloud-emitted.
- Retain `travelerX`, `travelerY`, `travelerVX`, `travelerVY`, but repurpose for player movement and platform collisions.
- Keep `umbrellaX`, `umbrellaY`, `umbrellaVY` if umbrella remains an active object, but likely make it follow the player or as a deployable shield.
- Remove or repurpose fields specific to timed infinite runner: `spawnTimer`, `spawnInterval`, `clouds`, `groundOffset`, `windX`, `windTargetX`, `windChangeTimer`, `windGustTimer` if they become irrelevant.

### 2. Input model changes
- Add or emphasize keyboard controls for platformer movement:
  - `ArrowLeft` / `a` = move left.
  - `ArrowRight` / `d` = move right.
  - `Space` / `w` / `ArrowUp` = jump.
  - Optional: `Shift` / pointer for umbrella action.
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
  - `interface Platform { x: number; y: number; w: number; h: number; type?: 'solid' | 'moving' | 'hazard'; }`
- Build one or more static level layouts for an introductory stage.
- Optionally create procedural platform generation for replay value.
- Add a `goal` area or end-of-stage marker.

### 5. Hazard adaptation
- Reuse existing hazard types as platformer-level obstacles:
  - falling rain/hail from clouds can still exist as weather hazards, but now they are contextual to stages.
  - spikes, gaps, moving hazards, or cloud-based projectiles can be added.
- Convert cloud system into background decor or stage hazard emitters.
- Retain `powerUpPickups`, `scorePopups`, and `hp` logic with stage goals.

### 6. Rendering changes
- Render platforms as ASCII blocks or ground segments.
- Add camera scrolling logic so the world moves relative to the traveler.
- Keep the current text/wrapping style for background and weather.
- Render the player on platforms with jump/run frames and directional facing.
- Keep the terminal UI and HUD, but change score display to stage progress or level timer.

### 7. Gameplay loop and goals
- Change the win/lose conditions:
  - Win: reach the stage goal, clear a level, or collect a target.
  - Lose: lose all HP from hazards or fall off screen.
- Keep the boot/menu flow and restart logic.
- Add stage progression, if desired, with new level layouts or difficulty ramps.

### 8. Preserve strong existing systems
- Reuse the ASCII art assets and traveler sprite framework.
- Reuse power-up code by re-targeting pickup spawn triggers to platform traversal events.
- Keep the current HUD and settings structure.
- Preserve score persistence for best level performance, or convert it to best time / best stage reached.

## Implementation phases
1. **Prepare state and input**
   - Add platform/camera state.
   - Update keyboard handling and movement keys.
   - Stop treating the traveler as infinite-runner anchored to ground.

2. **Platform physics**
   - Add gravity, ground/platform collision, jump handling.
   - Add player movement and platform definitions.

3. **Level layout and camera**
   - Define initial stage platform geometry.
   - Add side-scrolling camera follow.
   - Update render path to draw platforms and stage bounds.

4. **Hazard and weather conversion**
   - Convert cloud/hazard systems to stage hazards.
   - Add platform-aware hazard placement and triggers.

5. **UI and win/lose flow**
   - Change scoring to stage completion or progress.
   - Implement level goal and win state.
   - Update HUD text and instructions.

6. **Level creator support**
   - Add an editor UI for building platform layouts and hazard placements.
   - Save/load stage definitions as JSON or plain text level data.
   - Support test/play mode from the editor.
   - Keep the editor consistent with the ASCII/terminal aesthetic.

7. **Polish**
   - Add jump/run sprite frames.
   - Retune physics and movement feels.
   - Add platformer-specific power-ups.
   - Keep terminal aesthetic and ASCII styling.

## Level creator plan

### Objectives
- Enable designing platform stages directly inside the game engine.
- Make level data easy to author, reuse, and iterate.
- Preserve the ASCII / terminal styling of the game even in the editor.
- Support both manual placement and data-driven layout.

### Editor features
- Platform placement:
  - draw solid floor segments and floating platforms.
  - define platform dimensions and position with keyboard or pointer.
- Hazard placement:
  - place weather emitters, falling hazards, or static traps.
  - configure hazard type, spawn timing, and behavior.
- Goal placement:
  - position checkpoint or exit markers.
  - optionally place collectibles or power-up pickups.
- Camera / viewport preview:
  - preview the stage as it will appear in the side-scrolling platformer.
  - show grid lines or ASCII block outlines in the editor.
- Save / load:
  - export/import stage definitions as JSON.
  - support a built-in `levels/` folder or a `levelData` asset file.

### Implementation steps
1. Add `LevelEditorState` and a new editor phase (`phase: 'editor' | 'boot' | 'playing' | 'dead'`).
2. Add core level definition types:
   - `Platform` with `x`, `y`, `w`, `h`, `type`, `flags`.
   - `HazardSpawn` or `StageHazard` with `x`, `y`, `type`, `pattern`.
   - `LevelData` containing platforms, hazards, goal, optional metadata.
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

---

This plan keeps the existing game identity intact while shifting the game from endless survival to an authored platformer experience.
