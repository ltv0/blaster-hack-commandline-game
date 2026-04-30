import type { PowerUpPickup, PowerUpRuntime, PowerUpType } from './power-ups.ts';
import {
  maybeSpawnComboPowerUp,
  reduceSudoTimer,
  halfOtherTimedPowerUpTimers,
  updatePowerUpPickups,
  updatePowerUpTimers,
} from './power-ups.ts';
import { CAT_GLYPH, DOG_GLYPH, HAZARD_GLYPHS, TRAVELER_SPRITES, UMBRELLA_CANOPY, UMBRELLA_FOOT, UMBRELLA_HANDLE_LINES } from './assets.ts';
import { loadSkyText } from './rendering/background.ts';
import { buildIntroLevel, getStageCatalog } from './level.ts';
import { loadSaveData, updateSaveProgress, type SaveData } from './io.ts';

export { powerUpLabel } from './power-ups.ts';
export { CAT_GLYPH, DOG_GLYPH, HAZARD_GLYPHS } from './assets.ts';

// --- Performance caps ---
const MAX_HAZARDS = 120;
const MAX_PARTICLES = 180;
const HAZARD_POOL_MAX = MAX_HAZARDS * 3;
const PARTICLE_POOL_MAX = MAX_PARTICLES * 4;

const SNOW_UNLOCK_LEVEL = 3;
const HAIL_UNLOCK_LEVEL = 6;
const HIGH_SCORE_STORAGE_KEY = 'blaster-hack-local-best-score';

const hazardPool: Hazard[] = [];
const particlePool: Particle[] = [];

function readLocalBestScore(): number {
  return Math.max(0, Math.floor(loadSaveData().progress.bestScore || 0));
}

function writeLocalBestScore(score: number): void {
  const bestScore = Math.max(0, Math.floor(score));
  updateSaveProgress({ bestScore });
}

function syncLocalBestScore(state: Pick<GameState, 'score' | 'bestScore'>): number {
  const bestScore = Math.max(state.bestScore, Math.floor(state.score));
  if (bestScore !== state.bestScore) {
    writeLocalBestScore(bestScore);
  }
  return bestScore;
}

export interface HudMenuButtonBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function getHudMenuButtonBounds(state: Pick<GameState, 'W' | 'H'>): HudMenuButtonBounds | null {
  if (state.W >= 900) return null;
  const size = Math.max(10, Math.min(14, state.W / 70));
  const barH = size + 42;
  const w = Math.max(120, Math.round(size * 9.5));
  const h = Math.max(24, Math.round(size + 10));
  return {
    x: 14,
    y: barH + 8,
    w,
    h,
  };
}

export interface BootButtons {
  cosmetics: HudMenuButtonBounds;
  settings: HudMenuButtonBounds;
}

export function getBootButtonBounds(state: Pick<GameState, 'W' | 'H' | 'bootLines'>): BootButtons {
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const cx = state.W / 2;
  const lh = clamp(state.H / 24, 20, 28);
  const size = clamp(state.W / 60, 11, 15);
  const startY = state.H * 0.18;
  const panelW = Math.min(640, state.W - 48);
  const panelX = Math.round(cx - panelW / 2);
  const panelY = startY - lh * 2.8;
  const headerH = lh * 1.4;
  const visibleLineCount = Math.max(1, Math.min(state.bootLines ? state.bootLines.length : 0, 5));
  const panelH = headerH + lh * (visibleLineCount + 0.8);

  const btnH = Math.max(28, Math.round(lh * 1.2));
  const btnW = Math.min(220, Math.round(panelW * 0.42));
  const gap = 12;
  const totalW = btnW * 2 + gap;
  const leftX = Math.round(cx - totalW / 2);
  const btnY = Math.round(panelY + panelH + 14);

  return {
    cosmetics: { x: leftX, y: btnY, w: btnW, h: btnH },
    settings: { x: leftX + btnW + gap, y: btnY, w: btnW, h: btnH },
  };
}

function returnToBootMenu(state: GameState): void {
  state.phase = 'boot';
  state.pointerDown = false;
  state.keysHeld.clear();
}

function getUnlockedTravelerIndices(bestScore: number): number[] {
  const unlocked: number[] = [];
  for (let i = 0; i < TRAVELER_SPRITES.length; i++) {
    if (TRAVELER_SPRITES[i]!.unlockScore <= bestScore) unlocked.push(i);
  }
  return unlocked.length > 0 ? unlocked : [0];
}

function normalizeTravelerSelection(state: GameState): void {
  const unlocked = getUnlockedTravelerIndices(state.bestScore);
  if (!unlocked.includes(state.travelerSpriteIndex)) {
    state.travelerSpriteIndex = unlocked[0]!;
  }
}

function clampSelectedLevelIndex(state: GameState): number {
  const catalog = getStageCatalog(state.W, state.H);
  return Math.max(0, Math.min(catalog.length - 1, state.selectedLevelIndex));
}

function isLevelUnlocked(state: GameState): boolean {
  if (state.mode !== 'stage') return true;
  const catalog = getStageCatalog(state.W, state.H);
  const levelIndex = clampSelectedLevelIndex(state);
  const level = catalog[levelIndex];
  if (!level) return false;
  const save = loadSaveData();
  const unlockMap = save.progress.levelUnlocks;
  return unlockMap[level.metadata.name] === true;
}

function cycleTravelerSelection(state: GameState, direction: -1 | 1): void {
  const unlocked = getUnlockedTravelerIndices(state.bestScore);
  const current = unlocked.indexOf(state.travelerSpriteIndex);
  const next = current >= 0 ? (current + direction + unlocked.length) % unlocked.length : 0;
  state.travelerSpriteIndex = unlocked[next]!;
}

function acquireHazard(id: number): Hazard {
  const pooled = hazardPool.pop();
  if (pooled) {
    pooled.id = id;
    pooled.blocked = false;
    return pooled;
  }
  return {
    id,
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    type: 'rain',
    glyph: '|',
    blocked: false,
    size: 1,
  };
}

function releaseHazard(hazard: Hazard): void {
  if (hazardPool.length >= HAZARD_POOL_MAX) return;
  hazardPool.push(hazard);
}

function acquireParticle(id: number): Particle {
  const pooled = particlePool.pop();
  if (pooled) {
    pooled.id = id;
    pooled.fromCloudHit = undefined;
    return pooled;
  }
  return {
    id,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 1,
    maxLife: 1,
    glyph: '.',
    color: COLORS.splash,
    type: 'rain',
    sizeScale: 1,
  };
}

function releaseParticle(particle: Particle): void {
  if (particlePool.length >= PARTICLE_POOL_MAX) return;
  particlePool.push(particle);
}

export type GamePhase = 'boot' | 'cosmetics' | 'playing' | 'dead' | 'won';

export interface Hazard {
  id: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  type: 'rain' | 'snow' | 'hail' | 'purpleRain';
  glyph: string;
  blocked: boolean;
  size: number;
}

export interface Particle {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  glyph: string;
  color: string;
  type: 'rain' | 'snow' | 'hail' | 'purpleRain';
  sizeScale: number;
  // true for secondary particles spawned from cloud impacts to avoid re-trigger loops
  fromCloudHit?: boolean;
}

export interface ScorePopup {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

export interface HeartExplosion {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  glyph: string;
  color: string;
}

/**
 * A raindrop sliding along the umbrella canopy surface.
 * Spawned when rain (not hail/snow) is blocked.
 * Slides laterally toward the nearest umbrella edge, then drips off.
 */
export interface UmbrellaSlide {
  id: number;
  x: number;        // current x position
  y: number;        // current y position
  // normalized distance from canopy center to edge (0 = center, 1 = rim)
  canopyT: number;
  // -1 = sliding left edge, 0 = sliding down the middle, +1 = sliding right edge
  dir: -1 | 0 | 1;
  // x coordinate of the edge it's heading toward
  edgeX: number;
  edgeY: number;    // y at that edge (umbrella surface height at that x)
  phase: 'slide' | 'drip';
  // slide: moves along canopy toward edge
  slideSpeed: number;
  // drip: falls freely after leaving the edge
  vy: number;
  life: number;     // 0..1, counts down
  maxLife: number;
  glyph: string;
  alpha: number;
  type: 'rain' | 'snow';
  color: string;
}

export interface Cloud {
  id: number;
  x: number;          // centre x
  y: number;          // centre y (stays in top strip)
  vx: number;         // horizontal drift speed (px/s)
  vy: number;         // vertical drift speed (px/s)
  type: 'rain' | 'snow' | 'hail' | 'purpleRain';
  // pulsing flash when it emits a hazard
  flashTimer: number;
  // renderer-selected visual style for cloud glyphs
  visualType?: 'rain' | 'snow' | 'hail' | 'purpleRain';
  // per-cloud independent spawn cadence
  spawnTimer: number;
  // current interval between spawns
  spawnInterval: number;
  // width in pixels (written by renderer so spawn x is accurate)
  artW: number;
  // emit points (relative to cloud center) sampled from visible cloud topology
  emitPoints: Array<{ dx: number; dy: number; pType?: 'rain' | 'snow' | 'hail' | 'purpleRain' }>;
}

export type GameMode = 'infinite' | 'stage';

export interface Platform {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'solid' | 'floating' | 'wall' | 'moving' | 'cloud' | 'hazard';
  style?: string;
  color?: string;
  properties?: Record<string, unknown>;
}

export interface LevelGoal {
  x: number;
  y: number;
  width: number;
  height: number;
  type: string;
  color?: string;
}

export interface CameraState {
  x: number;
  targetX: number;
  scrollSpeed: number;
  bounds: { minX: number; maxX: number; minY?: number; maxY?: number };
}

export interface LevelState {
  width: number;
  height: number;
  theme?: string;
}

export type AudioEvent =
  | { kind: 'block'; hazardType: 'rain' | 'snow' | 'hail' | 'purpleRain' }
  | { kind: 'hit' }
  | { kind: 'levelup' }
  | { kind: 'death' }
  | { kind: 'powerup' };

export interface GameState {
  phase: GamePhase;
  mode: GameMode;
  saveVersion: number;
  schemaVersion: number;
  W: number;
  H: number;
  hudBarHeight: number;
  bootLines: string[];
  bootDone: boolean;
  bootTimer: number;
  bootLineIndex: number;
  promptBlink: boolean;
  promptBlinkTimer: number;
  playerOnGround: boolean;
  jumpBuffered: boolean;
  travelerX: number;
  travelerY: number;
  travelerBaseY: number;   // ground-level Y (travelerY rests here when not jumping)
  travelerVX: number;      // current horizontal velocity (px/s)
  travelerVY: number;      // vertical velocity for jumping (px/s, positive = down)
  travelerMaxSpeed: number; // top speed cap (scales with difficulty)
  keysHeld: Set<string>;   // currently pressed movement keys
  jumpTimer: number;       // countdown to next jump (s)
  jumpInterval: number;    // current interval between jumps (s)
  isJumping: boolean;
  umbrellaX: number;
  umbrellaY: number;
  umbrellaVY: number;
  _umbrellaActualY?: number;
  umbrellaW: number;
  umbrellaH: number;
  platforms: Platform[];
  camera: CameraState;
  goal: LevelGoal;
  level: LevelState;
  selectedLevelIndex: number;
  editorState?: LevelEditorState;
  clouds: Cloud[];
  cloudIdCounter: number;
  hazards: Hazard[];
  hazardIdCounter: number;
  spawnTimer: number;
  spawnInterval: number;
  particles: Particle[];
  particleIdCounter: number;
  groundSnow: Array<{ x: number; y: number; life: number }>;
  umbrellaSlides: UmbrellaSlide[];
  umbrellaSlideIdCounter: number;
  scorePopups: ScorePopup[];
  scorePopupIdCounter: number;
  heartExplosions: HeartExplosion[];
  heartExplosionIdCounter: number;
  powerUpPickups: PowerUpPickup[];
  powerUpPickupIdCounter: number;
  groundOffset: number;
  bgStarOffset: number;
  backgroundTextOpacity: number;
  score: number;
  bestScore: number;
  scoreTimer: number;
  combo: number;
  comboTimer: number;
  bestCombo: number;
  hp: number;
  maxHp: number;
  hitCooldown: number;
  activePowerUp: PowerUpType | null;
  powerUpTimer: number;
  powerUpText: string;
  powerUpTextTimer: number;
  powerUpFlashTimer: number;
  shieldActive: boolean;
  shieldInvulnerabilityTimer: number;
  doublePointsActive: boolean;
  slowMotionActive: boolean;
  findBoostActive: boolean;
  speedBoostActive: boolean;
  invincibilityActive: boolean;
  powerUpTimers: Partial<Record<PowerUpType, number>>;
  elapsed: number;
  difficultyLevel: number;
  levelUpTimer: number;
  levelUpText: string;
  windX: number;
  windTargetX: number;
  windChangeTimer: number;
  windGustTimer: number;
  deathFlash: number;
  umbrellaArtStartX: number;
  umbrellaArtWidth: number;
  umbrellaArtStartY: number;
  umbrellaArtLineH: number;
  travelerSpriteIndex: number;
  pointerX: number;
  pointerY: number;
  pointerDown: boolean;
  audioEvents: AudioEvent[];
}

// G��G��G�� Constants G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��G��

// Vertical glyphs and ASCII design assets live in `assest.ts`.
export const BOOT_LINES = [
  'BLASTER HACK OS v2.4.1',
  'Initializing weather subsystem...     OK',
  'Loading hazard profiles [rain][snow][hail]',
  'Calibrating umbrella servo............OK',
  'Scanning for travelers...  FOUND (1)',
  '\u26a0  WARNING: Severe weather incoming.',
  '> Press ENTER or SPACE to deploy _',];

export const COLORS = {
  bg:          '#0d1117',
  green:       '#6cf280',
  dimGreen:    '#3f9d57',
  brightGreen: '#8cff9f',
  amber:       '#ffc24a',
  brightAmber: '#ffd97a',
  cyan:        '#8ae9f3',
  red:         '#f44747',
  brightRed:   '#ff6b6b',
  white:       '#eef5fb',
  dim:         '#9aa8b5',
  dimmer:      '#67737f',
  rain:        '#4fc3f7',
  rainDim:     '#1a5f7a',
  snow:        '#e0f4ffff',
  snowDim:     '#7ab8d4',
  hail:        '#cfd8dc',
  hailDim:     '#78909c',
  umbrella:    '#e6a817',
  umbrellaRim: '#b37d00',
  traveler:    '#39d353',
  ground:      '#161b22',
  groundLine:  '#21262d',
  groundText:  '#5e6a76',
  splash:      '#4fc3f7',
  hailSplash:  '#b0bec5',
  snowSplash:  '#e0f7fa',
  star:        '#21262d',
  comboGold:   '#ffd700',
  cloudRain:   '#2a4a6b',
  cloudSnow:   '#3a4a5a',
  cloudHail:   '#2d3540',
  cloudFlash:  '#56d4e0',
  PURPLE_RAIN: '#bf40ff',
  PURPLE_GLOW: 'rgba(191, 64, 255, 0.8)',
  PURPLE_FLARE: '#ffffff',
};

const GROUND_Y_RATIO = 0.91;
const MAX_HEART_EXPLOSIONS = 120;
const SCORE_POPUP_OVERLOAD_THRESHOLD = 24;
const MAX_SCORE_POPUPS = 40;
const SCORE_POPUP_MERGE_DISTANCE = 44;
const SCORE_POPUP_CLUSTER_X = 80;
const SCORE_POPUP_CLUSTER_Y = 40;
const SCORE_POPUP_STACK_STEP_Y = 14;
const SCORE_POPUP_STACK_OFFSETS = [0, -12, 12, -20, 20, -28, 28];
const SCORE_POPUP_MIN_DISTANCE_X = 54;
const SCORE_POPUP_MIN_DISTANCE_Y = 18;

// ─── Init ─────────────────────────────────────────────────────────────────────

export function createInitialState(W: number, H: number): GameState {
  const travelerSize = Math.max(14, Math.min(22, W / 40));
  const baseY = Math.round(H * GROUND_Y_RATIO) - travelerSize * 2.95;
  const introLevel = buildIntroLevel(W, H);
  const save = loadSaveData();
  return {
    phase: 'boot',
    mode: save.settings.mode,
    saveVersion: 1,
    schemaVersion: 1,
    W, H,
    hudBarHeight: computeLegacyHudBarHeight(W, H),

    bootLines: [],
    bootDone: false,
    bootTimer: 0,
    bootLineIndex: 0,
    promptBlink: true,
    promptBlinkTimer: 0,
    playerOnGround: true,
    jumpBuffered: false,

    travelerX: W * 0.38,
    travelerY: baseY,
    travelerBaseY: baseY,
    travelerVX: 0,
    travelerVY: 0,
    travelerMaxSpeed: 220,
    keysHeld: new Set(),
    jumpTimer: 2.5 + Math.random() * 1.5,
    jumpInterval: 3.0,
    isJumping: false,

    umbrellaX: W * 0.38,
    umbrellaY: H * 0.55,
    umbrellaVY: 0,
    umbrellaW: computeUmbrellaW(W),
    umbrellaH: 14,

    platforms: introLevel.platforms,
    camera: {
      x: 0,
      targetX: 0,
      scrollSpeed: 0,
      bounds: { minX: 0, maxX: Math.max(0, introLevel.metadata.width - W) },
    },
    goal: introLevel.goal,
    level: {
      width: introLevel.metadata.width,
      height: introLevel.metadata.height,
      theme: introLevel.metadata.theme,
    },
    selectedLevelIndex: save.progress.selectedLevelIndex ?? 0,

    clouds: [],
    cloudIdCounter: 0,

    hazards: [],
    hazardIdCounter: 0,
    spawnTimer: -0.8,
    spawnInterval: 1.6,

    particles: [],
    particleIdCounter: 0,

    groundSnow: [],

    umbrellaSlides: [],
    umbrellaSlideIdCounter: 0,

    scorePopups: [],
    scorePopupIdCounter: 0,

    heartExplosions: [],
    heartExplosionIdCounter: 0,

    powerUpPickups: [],
    powerUpPickupIdCounter: 0,

    groundOffset: 0,
    bgStarOffset: 0,
    backgroundTextOpacity: 1.0,

    score: 0,
    bestScore: Math.max(readLocalBestScore(), save.progress.bestScore),
    scoreTimer: 0,
    combo: 0,
    comboTimer: 0,
    bestCombo: 0,

    hp: 5,
    maxHp: 5,
    hitCooldown: 0,

    activePowerUp: null,
    powerUpTimer: 0,
    powerUpText: '',
    powerUpTextTimer: 0,
    powerUpFlashTimer: 0,
    shieldActive: false,
    shieldInvulnerabilityTimer: 0,
    doublePointsActive: false,
    slowMotionActive: false,
    findBoostActive: false,
    speedBoostActive: false,
    invincibilityActive: false,
    powerUpTimers: {},

    elapsed: 0,
    difficultyLevel: 0,

    levelUpTimer: 0,
    levelUpText: '',

    windX: 0,
    windTargetX: 0,
    windChangeTimer: 2.2,
    windGustTimer: 0,

    deathFlash: 0,

    pointerX: W / 2,
    pointerY: H / 2,
    pointerDown: false,

    umbrellaArtStartX: 0,
    umbrellaArtWidth: 0,
    umbrellaArtStartY: 0,
    umbrellaArtLineH: 0,

    travelerSpriteIndex: 0,

    audioEvents: [],
  };
}

function computeUmbrellaW(W: number): number {
  return Math.max(80, Math.min(220, W * 0.18));
}

function computeUmbrellaHalfWidth(state: Pick<GameState, 'W' | 'H' | 'umbrellaW' | 'umbrellaArtWidth'>): number {
  const renderedWidth = state.umbrellaArtWidth > 0
    ? state.umbrellaArtWidth
    : state.umbrellaW * (state.H > state.W ? 2.2 : 1.85);
  const safeWidth = Math.min(Math.max(state.umbrellaW, renderedWidth), Math.max(48, state.W - 12));
  return safeWidth / 2;
}

function computeUmbrellaLineH(W: number): number {
  return Math.round(Math.max(7, Math.min(11, W / 100)) * 1.15);
}

function computeGroundY(state: GameState): number {
  return Math.round(state.H * GROUND_Y_RATIO);
}

function computeTravelerBaseY(state: GameState): number {
  const travelerSize = Math.max(14, Math.min(22, state.W / 40));
  return computeGroundY(state) - travelerSize * 2.95;
}

const UMBRELLA_CANOPY_LINES = UMBRELLA_CANOPY.length;
const UMBRELLA_FOOT_LINES = UMBRELLA_FOOT.length;
const CLOUD_ART_LINES = 4;
// Visual Y-axis trim for pointer tracking so the umbrella sits a touch higher.
const UMBRELLA_POINTER_Y_TRIM = -8;
const CLOUD_RENDER_FONT_SCALE = 1.28;

function computeCloudLineH(W: number): number {
  // Match src/main.ts cloud renderer sizing: baseSize * WEATHER_FONT_SCALE, then line-height multiplier.
  return Math.round(Math.max(9, Math.min(14, W / 75)) * CLOUD_RENDER_FONT_SCALE * 1.35);
}

function computeLegacyHudBarHeight(W: number, H: number): number {
  const size = Math.max(8, Math.min(15, W / 70));
  const lineH = size + 2;
  const topInset = Math.round(lineH * 0.6) + 8 + (H > W ? Math.round(lineH * 0.8) : 0);
  const cmdLineH = Math.max(10, Math.round(size * 1.2));
  return topInset + lineH * 2 + cmdLineH + 18;
}

function getGameHudBarHeight(state: Pick<GameState, 'W' | 'H' | 'hudBarHeight'>): number {
  return Number.isFinite(state.hudBarHeight)
    ? state.hudBarHeight
    : computeLegacyHudBarHeight(state.W, state.H);
}

function computeCloudBottom(state: Pick<GameState, 'W' | 'H' | 'clouds' | 'hudBarHeight'>, cloud: Cloud): number {
  const hudH = getGameHudBarHeight(state);
  const lineH = computeCloudLineH(state.W);
  // Match drawClouds() startY in src/main.ts.
  const startY = Math.max(hudH + 5, cloud.y);
  return startY + CLOUD_ART_LINES * lineH;
}

export function computeUmbrellaYBounds(state: Pick<GameState, 'W' | 'H' | 'clouds' | 'hudBarHeight'>): { minY: number; maxY: number } {
  const umbrellaLineH = computeUmbrellaLineH(state.W);
  const totalUmbrellaLines = UMBRELLA_CANOPY_LINES + UMBRELLA_HANDLE_LINES + UMBRELLA_FOOT_LINES;
  const isPortrait = state.H > state.W;

  let lowestCloudBottom = -Infinity;
  for (const cloud of state.clouds) {
    lowestCloudBottom = Math.max(lowestCloudBottom, computeCloudBottom(state, cloud));
  }

  if (!Number.isFinite(lowestCloudBottom)) {
    lowestCloudBottom = Math.max(0, state.H * (isPortrait ? 0.16 : 0.12));
  }

  const groundY = Math.round(state.H * GROUND_Y_RATIO);
  const visibleCloudGap = Math.max(isPortrait ? 36 : 8, Math.round(umbrellaLineH * (isPortrait ? 3.5 : 1.15)));
  
  // Ensure minimum clearance from top of screen (accounting for HUD)
  const hudH = getGameHudBarHeight(state);
  const minScreenClearance = hudH + (isPortrait ? state.H * 0.18 : state.H * 0.20);
  
  return {
    // umbrellaY maps to one line below the rendered top (startY = umbrellaY - lineH).
    // Stay below the lowest visible cloud with extra portrait clearance, but never too close to top
    minY: Math.max(minScreenClearance, lowestCloudBottom + umbrellaLineH + visibleCloudGap),
    // bottom of the rendered umbrella sits (totalLines - 1) lines below umbrellaY
    maxY: groundY - umbrellaLineH * (totalUmbrellaLines - 2),
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function scheduleWindShift(state: GameState, immediate = false): void {
  const maxWind = Math.min(160, 24 + state.difficultyLevel * 12 + state.elapsed * 0.28);
  const bias = Math.sin(state.elapsed * 0.33 + state.difficultyLevel * 0.7) * 16;
  state.windTargetX = clamp(((Math.random() * 2) - 1) * maxWind + bias, -maxWind, maxWind);
  state.windChangeTimer = immediate ? (1.2 + Math.random() * 1.2) : (2.8 + Math.random() * 3.2);
  state.windGustTimer = 0.8 + Math.random() * 1.4;
}

function updateWind(state: GameState, dt: number): void {
  if (!Number.isFinite(state.windTargetX)) state.windTargetX = state.windX || 0;
  if (!Number.isFinite(state.windGustTimer)) state.windGustTimer = 0;

  state.windChangeTimer -= dt;
  if (state.windChangeTimer <= 0) scheduleWindShift(state);
  if (state.windGustTimer > 0) state.windGustTimer = Math.max(0, state.windGustTimer - dt);

  const gustPhase = state.elapsed * (1.3 + state.difficultyLevel * 0.06);
  const gustBoost = state.windGustTimer > 0 ? Math.sin(gustPhase) * 10 : 0;
  const desiredWind = state.windTargetX + gustBoost;
  const responsiveness = 1.8 + Math.min(0.9, state.difficultyLevel * 0.05);
  state.windX += (desiredWind - state.windX) * Math.min(1, responsiveness * dt);
}

function isHeld(state: GameState, ...keys: string[]): boolean {
  for (const key of keys) {
    if (state.keysHeld.has(key)) return true;
  }
  return false;
}

function getTravelerBody(state: GameState): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const width = Math.max(24, Math.round(state.W / 20));
  const height = Math.max(42, Math.round(state.W / 11));
  return {
    left: state.travelerX - width / 2,
    top: state.travelerY,
    right: state.travelerX + width / 2,
    bottom: state.travelerY + height,
    width,
    height,
  };
}

function rectsOverlap(a: { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function resetStagePlayer(state: GameState): void {
  const catalog = getStageCatalog(state.W, state.H);
  const selected = catalog[clampSelectedLevelIndex(state)] ?? buildIntroLevel(state.W, state.H);
  const start = selected.player;
  state.platforms = selected.platforms;
  state.goal = selected.goal;
  state.level = {
    width: selected.metadata.width,
    height: selected.metadata.height,
    theme: selected.metadata.theme,
  };
  state.travelerX = start.startX;
  state.travelerY = start.startY;
  state.travelerVX = 0;
  state.travelerVY = 0;
  state.playerOnGround = true;
  state.jumpBuffered = false;
  state.camera.x = 0;
  state.camera.targetX = 0;
  state.camera.scrollSpeed = 0;
}

function endStage(state: GameState, won: boolean): void {
  state.phase = won ? 'won' : 'dead';
  state.levelUpText = won ? '// STAGE CLEAR //' : '// STAGE FAILED //';
  state.levelUpTimer = 2.5;
  state.audioEvents.push({ kind: won ? 'levelup' : 'death' });
  if (won) {
    const catalog = getStageCatalog(state.W, state.H);
    const current = catalog[clampSelectedLevelIndex(state)] ?? catalog[0]!;
    const bestTime = Math.max(0, Math.floor(state.elapsed));
    const starRating = bestTime <= 60 ? 3 : bestTime <= 90 ? 2 : 1;
    const nextIndex = Math.min(catalog.length - 1, clampSelectedLevelIndex(state) + 1);
    const nextUnlocks: Record<string, boolean> = {};
    for (let i = 0; i < catalog.length; i++) {
      const level = catalog[i]!;
      nextUnlocks[level.metadata.name] = i <= nextIndex;
    }
    updateSaveProgress({
      bestTime,
      starRating,
      selectedLevelIndex: clampSelectedLevelIndex(state),
      bestTimes: { [current.metadata.name]: bestTime },
      starRatings: { [current.metadata.name]: starRating },
      levelUnlocks: nextUnlocks,
    } as Partial<SaveData['progress']>);
  }
}

function spawnStageHazard(state: GameState, x: number, y: number, type: Hazard['type']): void {
  const hazard = acquireHazard(state.hazardIdCounter++);
  hazard.x = x;
  hazard.y = y;
  hazard.prevX = x;
  hazard.prevY = y;
  hazard.vx = 0;
  hazard.vy = type === 'hail' ? 280 : type === 'snow' ? 140 : 220;
  hazard.type = type;
  hazard.glyph = type === 'hail' ? '*' : type === 'snow' ? '+' : '|';
  hazard.blocked = false;
  hazard.size = type === 'hail' ? 1.2 : 1;
  state.hazards.push(hazard);
}

function updateStageHazards(state: GameState, dt: number): void {
  for (const platform of state.platforms) {
    if (platform.kind !== 'cloud') continue;
    const props = platform.properties ?? (platform.properties = {});
    const weather = props.weatherType === 'hail' ? 'hail' : props.weatherType === 'snow' ? 'snow' : 'rain';
    const interval = typeof props.emitInterval === 'number' && props.emitInterval > 0 ? props.emitInterval : 1.4;
    const timer = typeof props.stageTimer === 'number' ? props.stageTimer + dt : dt;
    props.stageTimer = timer;
    if (timer < interval) continue;
    props.stageTimer = 0;
    spawnStageHazard(state, platform.x + platform.w * 0.5, platform.y + platform.h, weather as Hazard['type']);
  }

  let writeIndex = 0;
  for (let i = 0; i < state.hazards.length; i++) {
    const h = state.hazards[i]!;
    h.prevX = h.x;
    h.prevY = h.y;
    h.y += h.vy * dt;
    h.x += h.vx * dt;

    const player = getTravelerBody(state);
    const hazardRect = { left: h.x - 8, top: h.y - 8, right: h.x + 8, bottom: h.y + 8 };
    if (rectsOverlap(player, hazardRect)) {
      endStage(state, false);
      releaseHazard(h);
      return;
    }

    if (h.y > state.level.height + 64) {
      releaseHazard(h);
      continue;
    }

    state.hazards[writeIndex++] = h;
  }
  state.hazards.length = writeIndex;
}

function updateStagePlaying(state: GameState, dt: number): void {
  state.elapsed += dt;
  updatePowerUpTimers(state, dt);
  updatePowerUpPickups(state, dt, powerUpRuntime);

  const moveLeft = isHeld(state, 'ArrowLeft', 'a', 'A');
  const moveRight = isHeld(state, 'ArrowRight', 'd', 'D');
  const wantsJump = state.jumpBuffered || isHeld(state, 'ArrowUp', 'w', 'W', ' ');

  const body = getTravelerBody(state);
  const prev = { left: body.left, top: body.top, right: body.right, bottom: body.bottom };

  const accel = 1100;
  const maxSpeed = 260 + Math.min(120, state.elapsed * 2);
  const gravity = 1800;
  const friction = 1200;

  if (moveLeft) state.travelerVX -= accel * dt;
  if (moveRight) state.travelerVX += accel * dt;
  if (!moveLeft && !moveRight) {
    const frictionDelta = friction * dt;
    if (Math.abs(state.travelerVX) <= frictionDelta) state.travelerVX = 0;
    else state.travelerVX += state.travelerVX > 0 ? -frictionDelta : frictionDelta;
  }
  state.travelerVX = clamp(state.travelerVX, -maxSpeed, maxSpeed);

  if (wantsJump && state.playerOnGround) {
    state.travelerVY = -660;
    state.playerOnGround = false;
    state.jumpBuffered = false;
  }

  state.travelerVY += gravity * dt;
  state.travelerX += state.travelerVX * dt;
  state.travelerY += state.travelerVY * dt;

  body.left = state.travelerX - body.width / 2;
  body.right = state.travelerX + body.width / 2;
  body.top = state.travelerY;
  body.bottom = state.travelerY + body.height;

  state.playerOnGround = false;
  for (const platform of state.platforms) {
    const platformRect = { left: platform.x, top: platform.y, right: platform.x + platform.w, bottom: platform.y + platform.h };
    if (!rectsOverlap(body, platformRect)) continue;

    if (platform.kind === 'hazard') {
      endStage(state, false);
      return;
    }

    const prevBottom = prev.bottom;
    const prevTop = prev.top;
    const prevLeft = prev.left;
    const prevRight = prev.right;

    if (prevBottom <= platformRect.top && body.bottom >= platformRect.top) {
      state.travelerY = platformRect.top - body.height;
      state.travelerVY = 0;
      state.playerOnGround = true;
      body.top = state.travelerY;
      body.bottom = state.travelerY + body.height;
      continue;
    }

    if (prevTop >= platformRect.bottom && body.top <= platformRect.bottom) {
      state.travelerY = platformRect.bottom;
      state.travelerVY = Math.max(0, state.travelerVY);
      body.top = state.travelerY;
      body.bottom = state.travelerY + body.height;
      continue;
    }

    if (prevRight <= platformRect.left && body.right >= platformRect.left) {
      state.travelerX = platformRect.left - body.width / 2;
      state.travelerVX = 0;
      body.left = state.travelerX - body.width / 2;
      body.right = state.travelerX + body.width / 2;
      continue;
    }

    if (prevLeft >= platformRect.right && body.left <= platformRect.right) {
      state.travelerX = platformRect.right + body.width / 2;
      state.travelerVX = 0;
      body.left = state.travelerX - body.width / 2;
      body.right = state.travelerX + body.width / 2;
    }
  }

  state.camera.targetX = clamp(state.travelerX - state.W * 0.38, state.camera.bounds.minX, state.camera.bounds.maxX);
  state.camera.scrollSpeed = state.camera.targetX - state.camera.x;
  state.camera.x += state.camera.scrollSpeed * Math.min(1, 7 * dt);

  if (state.travelerY > state.level.height + 220) {
    endStage(state, false);
    return;
  }

  updateStageHazards(state, dt);

  const goal = state.goal;
  const playerCenterX = state.travelerX;
  const playerCenterY = state.travelerY + body.height * 0.5;
  if (playerCenterX >= goal.x && playerCenterX <= goal.x + goal.width && playerCenterY >= goal.y && playerCenterY <= goal.y + goal.height) {
    endStage(state, true);
    return;
  }

  state.scoreTimer += dt;
  if (state.scoreTimer >= 1) {
    state.scoreTimer -= 1;
    state.score += 20;
  }
  if (state.combo > 0) {
    state.comboTimer += dt;
    if (state.comboTimer > 3.5) {
      state.combo = 0;
      state.comboTimer = 0;
    }
  }

  if (state.hitCooldown > 0) state.hitCooldown -= dt;
  if (state.deathFlash > 0) state.deathFlash -= dt;
  updateParticles(state, dt);
  updateGroundSnow(state, dt);
  updateScorePopups(state, dt);
  updateUmbrellaSlides(state, dt);
  updateHeartExplosions(state, dt);
  state.bestScore = syncLocalBestScore(state);
}

// ─── Cloud helpers ────────────────────────────────────────────────────────────

function cloudSpawnInterval(level: number, type: 'rain' | 'snow' | 'hail' | 'purpleRain'): number {
  // Rain fires fastest, hail slowest but hits harder
  const base =
    type === 'rain' ? 0.55 :
    type === 'snow' ? 0.75 :
    type === 'purpleRain' ? 0.62 :
    1.1;
  return Math.max(0.18, base - level * 0.04);
}

function spawnCloud(state: GameState, x: number, type: 'rain' | 'snow' | 'hail' | 'purpleRain'): void {
  const { H, difficultyLevel: level } = state;
  const cloudY   = H * 0.07 + Math.random() * H * 0.07;
  // Clouds drift at different speeds by type: rain drifts faster, hail sluggish
  const baseSpeed = type === 'rain' ? 22 : type === 'snow' ? 14 : type === 'purpleRain' ? 20 : 10;
  const speed     = (baseSpeed + Math.random() * 12) * (Math.random() < 0.5 ? 1 : -1);
  const vy        = (Math.random() - 0.5) * 8; // small vertical drift
  state.clouds.push({
    id: state.cloudIdCounter++,
    x,
    y: cloudY,
    vx: speed,
    vy,
    type,
    flashTimer: 0,
    visualType: type,
    spawnTimer: Math.random() * 0.8, // stagger so they don't all fire at once
    spawnInterval: cloudSpawnInterval(level, type),
    artW: 0,
    emitPoints: [],
  });
}

/** Keep 3–6 clouds on screen, scaling with difficulty. Each type is represented. */
function maintainClouds(state: GameState): void {
  const { W, difficultyLevel: level } = state;
  const MAX_CLOUDS = 8; // Hard cap on clouds
  const target = Math.min(MAX_CLOUDS, 3 + Math.floor(level / 2));
  const purpleRatio = level >= 8 ? Math.min(0.20, (level - 6) * 0.01) : 0;

  // --- Profiling ---
  const maintainStart = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  let cloudsAdded = 0;

  // Count existing types
  const typeCounts = { rain: 0, snow: 0, hail: 0, purpleRain: 0 };
  for (const c of state.clouds) typeCounts[c.type]++;

  while (state.clouds.length < target && state.clouds.length < MAX_CLOUDS) {
    let type: 'rain' | 'snow' | 'hail' | 'purpleRain';
    if (level < 1) {
      type = 'rain';
    } else if (level === 1) {
      // Only rain clouds until level 2 / round 3
      type = 'rain';
    } else if (purpleRatio > 0 && Math.random() < purpleRatio) {
      type = 'purpleRain';
    } else {
      // Pick the least-represented type, with snow and hail unlocking later.
      if (typeCounts.hail === 0 && level >= HAIL_UNLOCK_LEVEL) {
        type = 'hail';
      } else if (typeCounts.rain <= typeCounts.snow && typeCounts.rain <= typeCounts.hail) {
        type = 'rain';
      } else if (typeCounts.snow <= typeCounts.hail && level >= SNOW_UNLOCK_LEVEL) {
        type = 'snow';
      } else {
        type = 'rain';
      }
    }
    const x = Math.random() * W;
    spawnCloud(state, x, type);
    typeCounts[type]++;
    cloudsAdded++;
  }

  // Remove excess clouds if above cap
  if (state.clouds.length > MAX_CLOUDS) {
    state.clouds.splice(0, state.clouds.length - MAX_CLOUDS);
  }

  const maintainEnd = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  if (typeof window !== 'undefined' && (window as any).__DEBUG_GAME__ && (cloudsAdded > 0 || (maintainEnd - maintainStart) > 2)) {
    console.log(`[PROFILE] maintainClouds: cloudsAdded=${cloudsAdded}, time=${(maintainEnd - maintainStart).toFixed(2)}ms, totalClouds=${state.clouds.length}`);
  }
}

/** Spawn one hazard from a specific cloud — called per-cloud from updateClouds. */
function spawnHazardFromCloud(state: GameState, cloud: Cloud): void {
  if (!Array.isArray(state.hazards) || !Number.isInteger(state.hazards.length) || state.hazards.length < 0 || state.hazards.length > MAX_HAZARDS * 4) {
    state.hazards = [];
  } else if (state.hazards.length >= MAX_HAZARDS) {
    const overflow = state.hazards.length - (MAX_HAZARDS - 1);
    for (let i = 0; i < overflow; i++) {
      releaseHazard(state.hazards[i]!);
    }
    state.hazards.splice(0, overflow);
  }

  const { difficultyLevel: level, elapsed } = state;
  const emitPoints = Array.isArray(cloud.emitPoints) ? cloud.emitPoints : [];
  if (emitPoints.length === 0) return;

  const p = emitPoints[Math.floor(Math.random() * emitPoints.length)];
  if (!p || !Number.isFinite(p.dx) || !Number.isFinite(p.dy)) return;

  const x = cloud.x + p.dx;
  const y = cloud.y + p.dy;
  const hazardType = p.pType ?? cloud.type;
  let glyph: string;
  if (hazardType === 'rain') {
    // Keep rain glyph selection stable at higher levels without weighted overflows.
    const catDogChance = Math.min(0.9, Math.max(0, 0.2 * (level - 1)));
    const useAnimalGlyph = level >= 2 && Math.random() < catDogChance;
    glyph = useAnimalGlyph
      ? (Math.random() < 0.5 ? CAT_GLYPH : DOG_GLYPH)
      : (Math.random() < 0.5 ? '|' : ':');
  } else if (hazardType === 'purpleRain') {
    glyph = Math.random() < 0.5 ? '!' : '|';
  } else {
    const glyphs = HAZARD_GLYPHS[hazardType];
    if (!glyphs || glyphs.length === 0) return;
    glyph = glyphs[Math.floor(Math.random() * glyphs.length)]!;
  }

  const speedBase = 90 + level * 18 + elapsed * 0.4;
  const vy = speedBase * (0.8 + Math.random() * 0.4);
  const vx = (Math.random() - 0.5) * speedBase * 0.22 + state.windX * 0.5;
  const size = hazardType === 'hail'
    ? 0.9 + Math.random() * 0.4
    : 0.7 + Math.random() * 0.3;

  const hazard = acquireHazard(state.hazardIdCounter++);
  hazard.x = x;
  hazard.y = y;
  hazard.prevX = x;
  hazard.prevY = y;
  hazard.vx = vx;
  hazard.vy = vy;
  hazard.type = hazardType;
  hazard.glyph = glyph;
  hazard.blocked = false;
  hazard.size = size;

  state.hazards.push(hazard);

  if (state.hazards.length > MAX_HAZARDS) {
    const overflow = state.hazards.length - MAX_HAZARDS;
    for (let i = 0; i < overflow; i++) {
      releaseHazard(state.hazards[i]!);
    }
    state.hazards.splice(0, overflow);
  }

  cloud.flashTimer = 0.2;
}

/** Legacy single-hazard spawn used by the batch timer — now just picks a random cloud. */
function spawnSplash(
  state: GameState,
  x: number, y: number,
  type: 'rain' | 'snow' | 'hail' | 'purpleRain',
  isHit = false,
  sizeScale = 1,
  glyphOverride?: string
): void {
  const count = isHit ? 7 : (type === 'hail' ? 7 : type === 'snow' ? 4 : 2);
  let color: string;
  let glyphs: string[];
  if (type === 'hail') {
    color = isHit ? COLORS.brightRed : COLORS.hailSplash;
    glyphs = ['\xb7', '*', '\xb0'];
  } else if (type === 'snow') {
    color = isHit ? COLORS.brightRed : COLORS.snowSplash;
    glyphs = ['\xb7', '\u02d9', '*'];
  } else if (type === 'purpleRain') {
    color = isHit ? COLORS.PURPLE_FLARE : COLORS.PURPLE_RAIN;
    glyphs = [':', '\xb7', '*'];
  } else {
    color = isHit ? COLORS.brightRed : COLORS.splash;
    // Accept a glyph argument for splash (for CAT/DOG)
    if (glyphOverride === CAT_GLYPH) {
      glyphs = ['C', 'A', 'T'];
    } else if (glyphOverride === DOG_GLYPH) {
      glyphs = ['D', 'O', 'G'];
    } else {
      glyphs = ['\xb7', '\u02d9', '\''];
    }
  }
  for (let i = 0; i < count; i++) {
    if (state.particles.length >= MAX_PARTICLES) {
      const oldest = state.particles.shift();
      if (oldest) releaseParticle(oldest);
    }
    const angle = (Math.PI * 2 / count) * i + (Math.random() - 0.5) * 0.9;
    const speed = isHit ? (70 + Math.random() * 110) : (25 + Math.random() * 60);
    const particle = acquireParticle(state.particleIdCounter++);
    particle.x = x;
    particle.y = y;
    particle.vx = Math.cos(angle) * speed;
    particle.vy = Math.sin(angle) * speed - (isHit ? 50 : 12);
    particle.life = 1;
    particle.maxLife = isHit ? (0.5 + Math.random() * 0.35) : (0.28 + Math.random() * 0.2);
    particle.glyph = glyphs[Math.floor(Math.random() * glyphs.length)]!;
    particle.color = color;
    particle.type = type;
    particle.sizeScale = sizeScale;
    particle.fromCloudHit = undefined;
    state.particles.push(particle);
  }
}

function pointHitsAnyCloud(state: GameState, x: number, y: number): boolean {
  if (state.clouds.length === 0) return false;

  const hudH = getGameHudBarHeight(state);
  const lineH = computeCloudLineH(state.W);
  const fallbackArtW = Math.max(80, Math.min(220, state.W * 0.18));

  for (const cloud of state.clouds) {
    const artW = cloud.artW > 0 ? cloud.artW : fallbackArtW;
    const left = cloud.x - artW / 2;
    const right = cloud.x + artW / 2;
    const top = Math.max(hudH + 6, cloud.y);
    const bottom = top + 8 * lineH;
    if (x >= left && x <= right && y >= top && y <= bottom) return true;
  }

  return false;
}

function spawnCloudHitBurst(
  state: GameState,
  x: number,
  y: number,
  type: 'rain' | 'snow' | 'hail' | 'purpleRain',
): void {
  const count = type === 'hail' ? 5 : type === 'snow' ? 4 : type === 'purpleRain' ? 5 : 3;
  const color = type === 'hail'
    ? COLORS.hailSplash
    : type === 'snow'
      ? COLORS.snowSplash
      : type === 'purpleRain'
        ? COLORS.PURPLE_RAIN
        : COLORS.splash;
  const glyphs = type === 'hail'
    ? ['\u00b7', '*', '\u25e6']
    : type === 'snow'
      ? ['\u00b7', '\u02d9', '*']
      : type === 'purpleRain'
        ? ['*', ':', '!']
        : ['\u00b7', '\'', '/'];

  for (let i = 0; i < count; i++) {
    if (state.particles.length >= MAX_PARTICLES) {
      const oldest = state.particles.shift();
      if (oldest) releaseParticle(oldest);
    }
    const angle = Math.PI * (0.25 + Math.random() * 0.5); // mostly downward fan
    const speed = 35 + Math.random() * 55;
    const particle = acquireParticle(state.particleIdCounter++);
    particle.x = x;
    particle.y = y;
    particle.vx = Math.cos(angle) * speed;
    particle.vy = Math.sin(angle) * speed;
    particle.life = 1;
    particle.maxLife = 0.18 + Math.random() * 0.15;
    particle.glyph = glyphs[Math.floor(Math.random() * glyphs.length)]!;
    particle.color = color;
    particle.type = type;
    particle.sizeScale = 0.85;
    particle.fromCloudHit = true;
    state.particles.push(particle);
  }
}

function hazardIntersectsUmbrella(
  state: GameState,
  prevX: number,
  prevY: number,
  x: number,
  y: number,
): boolean {
  if (pointHitsUmbrella(state, x, y) || pointHitsUmbrella(state, prevX, prevY)) return true;

  const dx = x - prevX;
  const dy = y - prevY;
  const dist = Math.hypot(dx, dy);
  const sampleStep = Math.max(3, computeUmbrellaLineH(state.W) * 0.28);
  const steps = Math.max(2, Math.ceil(dist / sampleStep));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = prevX + dx * t;
    const sy = prevY + dy * t;
    if (pointHitsUmbrella(state, sx, sy)) return true;
  }
  return false;
}

function computeUmbrellaImpactPoint(
  state: GameState,
  prevX: number,
  prevY: number,
  x: number,
  y: number,
): { x: number; y: number } {
  const dx = x - prevX;
  const dy = y - prevY;
  const dist = Math.hypot(dx, dy);
  const sampleStep = Math.max(2, computeUmbrellaLineH(state.W) * 0.2);
  const steps = Math.max(3, Math.ceil(dist / sampleStep));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const sx = prevX + dx * t;
    const sy = prevY + dy * t;
    if (pointHitsUmbrella(state, sx, sy)) return { x: sx, y: sy };
  }
  return { x, y };
}

function umbrellaHitGeometry(state: GameState): {
  cx: number;
  halfW: number;
  canopyTop: number;
  canopyBottom: number;
  handleBottom: number;
  sidePad: number;
  handlePad: number;
} {
  const lineH = state.umbrellaArtLineH > 0 ? state.umbrellaArtLineH : computeUmbrellaLineH(state.W);
  const width = state.umbrellaArtWidth > 0 ? state.umbrellaArtWidth : state.umbrellaW;
  const startX = Number.isFinite(state.umbrellaArtStartX) ? state.umbrellaArtStartX : state.umbrellaX - width / 2;
  const startY = Number.isFinite(state.umbrellaArtStartY) ? state.umbrellaArtStartY : state.umbrellaY - lineH;

  const cx = startX + width * 0.5;
  const halfW = Math.max(18, width * 0.5);
  const canopyTop = startY + lineH * 0.35;
  const canopyBottom = startY + UMBRELLA_CANOPY_LINES * lineH;
  const handleBottom = canopyBottom + UMBRELLA_HANDLE_LINES * lineH;
  const sidePad = Math.max(2, Math.min(8, state.W * 0.006));
  const handlePad = Math.max(3, lineH * 0.26);

  return { cx, halfW, canopyTop, canopyBottom, handleBottom, sidePad, handlePad };
}

function pointHitsUmbrella(state: GameState, x: number, y: number): boolean {
  const g = umbrellaHitGeometry(state);

  if (y >= g.canopyTop && y <= g.canopyBottom) {
    const t = (y - g.canopyTop) / Math.max(1, g.canopyBottom - g.canopyTop);
    // Tapered canopy: narrow near peak, full width at rim.
    const widthT = 0.22 + 0.78 * t;
    const halfAtY = g.halfW * widthT + g.sidePad;
    if (Math.abs(x - g.cx) <= halfAtY) return true;
  }

  if (y > g.canopyBottom && y <= g.handleBottom) {
    if (Math.abs(x - g.cx) <= g.handlePad) return true;
  }

  return false;
}

function spawnScorePopup(
  state: GameState,
  x: number, y: number,
  points: number, combo: number
): void {
  const popupColor = combo >= 5 ? COLORS.comboGold : combo >= 3 ? COLORS.brightAmber : COLORS.cyan;
  const popupText = combo > 1 ? `+${points} x${combo}` : `+${points}`;
  const shouldMerge = state.scorePopups.length >= SCORE_POPUP_OVERLOAD_THRESHOLD;

  if (shouldMerge) {
    let nearestIdx = -1;
    let nearestD2 = Number.POSITIVE_INFINITY;
    const maxMergeD2 = SCORE_POPUP_MERGE_DISTANCE * SCORE_POPUP_MERGE_DISTANCE;

    for (let i = 0; i < state.scorePopups.length; i++) {
      const p = state.scorePopups[i]!;
      if (p.life <= 0.2) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < maxMergeD2 && d2 < nearestD2) {
        nearestD2 = d2;
        nearestIdx = i;
      }
    }

    if (nearestIdx >= 0) {
      const existing = state.scorePopups[nearestIdx]!;
      const match = /^\+(\d+)(?: x(\d+))?$/.exec(existing.text);
      const existingPoints = match ? Number(match[1]) : 0;
      const existingCombo = match && match[2] ? Number(match[2]) : 1;
      const mergedPoints = existingPoints + points;
      const mergedCombo = Math.max(existingCombo, combo);

      existing.text = mergedCombo > 1 ? `+${mergedPoints} x${mergedCombo}` : `+${mergedPoints}`;
      existing.color = mergedCombo >= 5 ? COLORS.comboGold : mergedCombo >= 3 ? COLORS.brightAmber : COLORS.cyan;
      existing.life = Math.max(existing.life, 0.95);
      existing.x = (existing.x + x) * 0.5;
      existing.y = Math.min(existing.y, y - 8);
      return;
    }
  }

  let nearbyCount = 0;
  for (let i = 0; i < state.scorePopups.length; i++) {
    const p = state.scorePopups[i]!;
    if (p.life <= 0.2) continue;
    if (Math.abs(p.x - x) <= SCORE_POPUP_CLUSTER_X && Math.abs(p.y - y) <= SCORE_POPUP_CLUSTER_Y) {
      nearbyCount++;
    }
  }

  const stackOffset = SCORE_POPUP_STACK_OFFSETS[nearbyCount % SCORE_POPUP_STACK_OFFSETS.length] ?? 0;
  const layer = Math.floor(nearbyCount / SCORE_POPUP_STACK_OFFSETS.length);
  const spawnX = Math.max(14, Math.min(state.W - 14, x + stackOffset));
  const spawnY = Math.max(26, y - layer * SCORE_POPUP_STACK_STEP_Y);

  if (state.scorePopups.length >= MAX_SCORE_POPUPS) {
    let weakestIdx = 0;
    let weakestLife = Number.POSITIVE_INFINITY;
    for (let i = 0; i < state.scorePopups.length; i++) {
      const p = state.scorePopups[i]!;
      if (p.life < weakestLife) {
        weakestLife = p.life;
        weakestIdx = i;
      }
    }
    const reused = state.scorePopups[weakestIdx]!;
    reused.x = spawnX;
    reused.y = spawnY;
    reused.text = popupText;
    reused.color = popupColor;
    reused.life = 1;
    return;
  }

  state.scorePopups.push({
    id: state.scorePopupIdCounter++,
    x: spawnX,
    y: spawnY,
    text: popupText,
    color: popupColor,
    life: 1,
  });
}

function spawnHeartExplosion(state: GameState, centerX: number, centerY: number, fatalHit = false): void {
  const glyphs = ['♥', '✦', '★', '✢', '●'];
  const count = fatalHit ? 22 : 9;
  const available = Math.max(0, MAX_HEART_EXPLOSIONS - state.heartExplosions.length);
  const burstCount = Math.min(count, available);
  if (burstCount <= 0) return;

  const spreadX = fatalHit ? state.W * 0.9 : 120;
  const spreadY = fatalHit ? state.H * 0.36 : 90;
  const speedBase = fatalHit ? 120 : 85;
  const speedJitter = fatalHit ? 200 : 95;
  
  for (let i = 0; i < burstCount; i++) {
    const spawnX = Math.max(0, Math.min(state.W, centerX + (Math.random() - 0.5) * spreadX));
    const spawnY = Math.max(0, Math.min(state.H * 0.4, centerY + (Math.random() - 0.5) * spreadY));
    
    const angle = Math.random() * Math.PI * 2;
    const speed = speedBase + Math.random() * speedJitter;
    
    state.heartExplosions.push({
      id: state.heartExplosionIdCounter++,
      x: spawnX,
      y: spawnY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed + (Math.random() - 0.5) * 100,
      life: 1,
      maxLife: fatalHit ? (1.0 + Math.random() * 0.5) : (0.55 + Math.random() * 0.35),
      glyph: glyphs[Math.floor(Math.random() * glyphs.length)],
      color: COLORS.brightRed,
    });
  }
}

function clearHazards(state: GameState): void {
  for (let i = 0; i < state.hazards.length; i++) {
    releaseHazard(state.hazards[i]!);
  }
  state.hazards.length = 0;
  // Validate/repair hazards after length assignment
  if (!Array.isArray(state.hazards) || typeof state.hazards.length !== 'number' || state.hazards.length < 0 || !Number.isFinite(state.hazards.length) || !Number.isSafeInteger(state.hazards.length)) {
    if (typeof console !== 'undefined') {
      console.error('[ERROR] state.hazards was invalid after clearHazards, forcibly resetting to []', { hazards: state.hazards, state });
      console.trace('[TRACE] Corruption detected after clearHazards');
    }
    state.hazards = [];
  }
}

function clearNearbyHazards(state: GameState): void {
  const radius = Math.max(130, state.W * 0.17);
  const radiusSq = radius * radius;
  let writeIndex = 0;

  for (let i = 0; i < state.hazards.length; i++) {
    const h = state.hazards[i]!;
    const dx = h.x - state.travelerX;
    const dy = h.y - (state.travelerY + 10);
    if (dx * dx + dy * dy <= radiusSq) {
      releaseHazard(h);
      continue;
    }
    state.hazards[writeIndex++] = h;
  }
  state.hazards.length = writeIndex;
}

function teleportPlayer(state: GameState): void {
  const margin = 20;
  const safeY = state.travelerBaseY;
  const leftX = margin;
  const rightX = state.W - margin;

  let nearest: Hazard | null = null;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < state.hazards.length; i++) {
    const h = state.hazards[i]!;
    const dx = h.x - state.travelerX;
    const dy = h.y - safeY;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      nearest = h;
    }
  }

  if (!nearest) {
    state.travelerX = state.W * 0.5;
    return;
  }

  const distLeft = Math.abs(nearest.x - leftX);
  const distRight = Math.abs(nearest.x - rightX);
  state.travelerX = distLeft > distRight ? leftX : rightX;
}

function restoreHealth(state: GameState): void {
  const boost = Math.ceil(state.maxHp * 0.5);
  state.hp = Math.min(state.maxHp, state.hp + boost);
}

function scoreWithModifiers(state: GameState, basePoints: number): number {
  return state.doublePointsActive ? basePoints * 2 : basePoints;
}

const powerUpRuntime: PowerUpRuntime = {
  clearHazards,
  clearNearbyHazards,
  teleportPlayer,
  restoreHealth,
  scoreWithModifiers,
  spawnScorePopup,
};

/**
 * The umbrella art rows and their approximate x-offsets (in character columns)
 * for the canopy surface. Row 0 = first line of art ("|").
 * The canopy rim is rows 1-6. We model the surface as the slope from the peak
 * (row 1 centre) down to the left/right tips (row 6 ends).
 *
 * All pixel geometry is computed from state.umbrellaArtStartX/Width/StartY/LineH
 * which the renderer writes each frame before update() is called.
 */
function spawnUmbrellaSlide(state: GameState, hitX: number, hitY: number, type: 'rain' | 'snow' = 'rain'): void {
  const { umbrellaArtStartX, umbrellaArtWidth, umbrellaArtStartY, umbrellaArtLineH } = state;

  // If renderer hasn't written art geometry yet, skip
  if (umbrellaArtWidth === 0) return;

  const artRight = umbrellaArtStartX + umbrellaArtWidth;

  // The canopy surface spans art rows 1-6 (0-indexed).
  // Peak is at row 1 (top of dome), rim/tips are at row 6.
  // Left tip of row 6 art: "'" is the first char at col 0 of that line.
  // Right tip: "'" is the last char. We approximate tips as artLeft and artRight.
  const peakY   = umbrellaArtStartY + 1 * umbrellaArtLineH; // row 1
  const rimY    = umbrellaArtStartY + (UMBRELLA_CANOPY_LINES - 1) * umbrellaArtLineH; // canopy last row (rim)

  // Pick side based on hit position relative to art centre, with a chance to
  // route straight down the middle for a more natural umbrella drip.
  const artCenterX = umbrellaArtStartX + umbrellaArtWidth / 2;
  const halfW = umbrellaArtWidth / 2;
  const xFrac = Math.min(1, Math.abs(hitX - artCenterX) / halfW);
  const centerChance = Math.max(0.12, 0.32 - xFrac * 0.18);
  const dir: -1 | 0 | 1 = Math.random() < centerChance ? 0 : (hitX <= artCenterX ? -1 : 1);

  // Edge x = left or right tip of the canopy art
  const edgeX = dir === 0 ? artCenterX : (dir === -1 ? umbrellaArtStartX : artRight);
  const edgeY = rimY;

  // The surface slope: as x moves from centre to edge, y moves from peakY to rimY.
  // We use this to compute starting y on the surface at hitX.
  const surfaceY = peakY + xFrac * (rimY - peakY);

  let slideGlyphs: string[], color: string;
  if (type === 'snow') {
    slideGlyphs = ['*', '\u2744', '\u2217', '\u2726', '\u204e', '\u00b7'];
    color = COLORS.snowSplash || '#e0f7fa';
  } else {
    slideGlyphs = ['|', '\'', '\u00b7', '\u254e'];
    color = COLORS.rain;
  }
  const glyph = slideGlyphs[Math.floor(Math.random() * slideGlyphs.length)];

  // Slide speed proportional to remaining distance to edge (steeper = faster)
  const distToEdge = Math.abs(hitX - edgeX);
  const slideSpeed = 55 + distToEdge * 1.1 + Math.random() * 25;

  state.umbrellaSlides.push({
    id: state.umbrellaSlideIdCounter++,
    x: dir === 0 ? artCenterX : hitX,
    y: surfaceY,
    canopyT: dir === 0 ? Math.max(0, Math.min(1, (surfaceY - peakY) / (rimY - peakY))) : xFrac,
    dir,
    edgeX,
    edgeY,
    phase: 'slide',
    slideSpeed,
    vy: 0,
    life: 1,
    maxLife: 0.5 + Math.random() * 0.3,
    glyph,
    alpha: 0.9 + Math.random() * 0.1,
    type,
    color,
  });
}

// ─── Update ───────────────────────────────────────────────────────────────────

export function update(state: GameState, dt: number): void {
    // Global hazards array validation/repair at start of update
    if (!Array.isArray(state.hazards) || typeof state.hazards.length !== 'number' || state.hazards.length < 0 || !Number.isFinite(state.hazards.length) || !Number.isSafeInteger(state.hazards.length)) {
      if (typeof console !== 'undefined') {
        console.error('[ERROR] state.hazards was invalid at start of update, forcibly resetting to []', { hazards: state.hazards, state });
        console.trace('[TRACE] Corruption detected at start of update');
      }
      state.hazards = [];
    }
  state.audioEvents = [];
  if (state.phase === 'boot') { updateBoot(state, dt); return; }
    if (state.phase === 'cosmetics') { return; }
  if (state.phase === 'dead') { updateDead(state, dt); return; }
  if (state.phase === 'won') { updateWon(state, dt); return; }
  updatePlaying(state, dt);
}

function updateBoot(state: GameState, dt: number): void {
  state.bootTimer += dt;
  const lineInterval = 0.28; // Increased interval for slower boot
  const targetIndex = Math.min(
    Math.floor(state.bootTimer / lineInterval),
    BOOT_LINES.length
  );
  while (state.bootLineIndex < targetIndex) {
    state.bootLines.push(BOOT_LINES[state.bootLineIndex]);
    state.bootLineIndex++;
  }
  if (state.bootLineIndex >= BOOT_LINES.length) {
    state.bootDone = true;
    state.promptBlinkTimer += dt;
    if (state.promptBlinkTimer > 0.48) {
      state.promptBlinkTimer = 0;
      state.promptBlink = !state.promptBlink;
    }
  }
}

function updateDead(state: GameState, dt: number): void {
  state.deathFlash = Math.max(0, state.deathFlash - dt);
  updateParticles(state, dt);
  updateScorePopups(state, dt);
  updateUmbrellaSlides(state, dt);
}

function updateWon(state: GameState, dt: number): void {
  state.levelUpTimer = Math.max(0, state.levelUpTimer - dt);
  updateParticles(state, dt);
  updateScorePopups(state, dt);
  updateUmbrellaSlides(state, dt);
  updateHeartExplosions(state, dt);
}

function updatePlaying(state: GameState, dt: number): void {
    // Global hazards array validation/repair at start of frame
    if (!Array.isArray(state.hazards) || typeof state.hazards.length !== 'number' || state.hazards.length < 0 || !Number.isFinite(state.hazards.length) || !Number.isSafeInteger(state.hazards.length)) {
      if (typeof console !== 'undefined') {
        console.error('[ERROR] state.hazards was invalid at start of updatePlaying, forcibly resetting to []', { hazards: state.hazards, state });
        console.trace('[TRACE] Corruption detected at start of updatePlaying');
      }
      state.hazards = [];
    }
  if (state.mode === 'stage') {
    updateStagePlaying(state, dt);
    return;
  }
  state.elapsed += dt;
  updatePowerUpTimers(state, dt);

  // Keep traveler's standing position pinned to the top of static ground.
  state.travelerBaseY = computeTravelerBaseY(state);
  if (!state.isJumping) {
    state.travelerY = state.travelerBaseY;
    state.travelerVY = 0;
  }

  // Difficulty ramp every 8s
  const newLevel = Math.floor(state.elapsed / 8);
  if (newLevel > state.difficultyLevel) {
    state.difficultyLevel = newLevel;
    state.spawnInterval = Math.max(0.22, 1.6 - newLevel * 0.13);
    state.levelUpTimer = 2.5;
    state.levelUpText = `// LEVEL ${newLevel + 1} STORM INTENSIFYING //`;
    state.audioEvents.push({ kind: 'levelup' });
    // Rebuild the particle field and update cloud visuals for the new level
    // Clear and respawn clouds to match new level data
    state.clouds = [];
    state.cloudIdCounter = 0;
    maintainClouds(state);
    if (typeof window !== 'undefined') {
      if (typeof (window as any).initParticleSystem === 'function') {
        (window as any).initParticleSystem(state);
      }
      if (typeof (window as any).updateCloudEmitPoints === 'function') {
        (window as any).updateCloudEmitPoints(state);
      }
      if (typeof (window as any).rebuildStars === 'function') {
        (window as any).rebuildStars(state.W, state.H);
      }
    }
  }
  if (state.levelUpTimer > 0) state.levelUpTimer -= dt;

  // Score per second
  state.scoreTimer += dt;
  if (state.scoreTimer >= 1.0) {
    state.scoreTimer -= 1.0;
    state.score += scoreWithModifiers(state, 10 + state.difficultyLevel * 2);
  }

  // Combo decay
  if (state.combo > 0) {
    state.comboTimer += dt;
    if (state.comboTimer > 3.5) { state.combo = 0; state.comboTimer = 0; }
  }

  // Wind
  updateWind(state, dt);

  // Parallax
  state.groundOffset = (state.groundOffset + 55 * dt) % 120;
  state.bgStarOffset = (state.bgStarOffset + 10 * dt) % Math.max(1, state.H);

  // Traveler automatic left-right movement — ramps with both level and elapsed time
  const levelSpeed = 120 + Math.sqrt(state.difficultyLevel) * 24;
  const timeSpeedBoost = Math.min(140, state.elapsed * 2.2);
  const speedBoostFactor = state.speedBoostActive ? 1.5 : 1;
  // Scale speed based on screen width to maintain consistent feel across devices
  const screenWidthScale = Math.max(0.6, Math.min(1.2, state.W / 800));
  const maxSpeed = Math.min(420, (levelSpeed + timeSpeedBoost) * speedBoostFactor * screenWidthScale);
  state.travelerMaxSpeed = maxSpeed;
  if (state.travelerVX === 0) state.travelerVX = maxSpeed; // start moving on game begin

  const margin = 20;
  state.travelerX += state.travelerVX * dt;
  if (state.travelerX >= state.W - margin) {
    state.travelerX = state.W - margin;
    state.travelerVX = -maxSpeed;
  } else if (state.travelerX <= margin) {
    state.travelerX = margin;
    state.travelerVX = maxSpeed;
  }
  // Keep speed magnitude current even mid-traverse (difficulty ramp)
  state.travelerVX = Math.sign(state.travelerVX) * maxSpeed;

  const travelerWindFactor = state.isJumping ? 0.16 : 0.045;
  state.travelerX = clamp(state.travelerX + state.windX * travelerWindFactor * dt, margin, state.W - margin);

  // Traveler jumping — fires at random intervals that shrink with difficulty
  // Interval range: starts ~2–4s, tightens to ~0.6–1.4s at high levels
  const jumpIntervalMin = Math.max(0.5,  2.0 - state.difficultyLevel * 0.18);
  const jumpIntervalMax = Math.max(1.2,  4.2 - state.difficultyLevel * 0.28);
  const gravity = 900; // px/s²

  state.jumpTimer -= dt;
  if (state.jumpTimer <= 0 && !state.isJumping) {
    // Raise jump ceiling over time while keeping early jumps readable.
    const jumpMinRatio = 0.10;
    const jumpMaxRatio = Math.min(0.75, 0.20 + state.difficultyLevel * 0.015 + state.elapsed * 0.0008);
    const jumpH = state.H * (jumpMinRatio + Math.random() * (jumpMaxRatio - jumpMinRatio));
    state.travelerVY = -Math.sqrt(2 * gravity * jumpH); // v = sqrt(2gh)
    state.isJumping = true;
    state.jumpTimer = jumpIntervalMin + Math.random() * (jumpIntervalMax - jumpIntervalMin);
  }

  if (state.isJumping) {
    state.travelerVY += gravity * dt;
    state.travelerY  += state.travelerVY * dt;

    if (state.travelerY >= state.travelerBaseY) {
      state.travelerY  = state.travelerBaseY;
      state.travelerVY = 0;
      state.isJumping  = false;
    }
  }
  const lerpSpeed = 20;
  const umbrellaLineH = computeUmbrellaLineH(state.W);
  const handleAnchorOffset = umbrellaLineH * (UMBRELLA_CANOPY_LINES - 1 + UMBRELLA_HANDLE_LINES) + UMBRELLA_POINTER_Y_TRIM;
  if (state.keysHeld.has('Shift')) {
    state.pointerX = state.travelerX;
    state.pointerY = state.travelerY + handleAnchorOffset;
  }
  state.umbrellaX += (state.pointerX - state.umbrellaX) * Math.min(1, lerpSpeed * dt);
  state.umbrellaY += ((state.pointerY - handleAnchorOffset) - state.umbrellaY) * Math.min(1, lerpSpeed * dt);
  const halfVisibleUmbrellaW = computeUmbrellaHalfWidth(state);
  const sidePad = state.H > state.W ? 8 : 6;
  const minX = halfVisibleUmbrellaW + sidePad;
  const maxX = Math.max(minX, state.W - halfVisibleUmbrellaW - sidePad);
  state.umbrellaX = Math.max(minX, Math.min(maxX, state.umbrellaX));
  const umbrellaBounds = computeUmbrellaYBounds(state);
  state.umbrellaY = Math.max(umbrellaBounds.minY, Math.min(umbrellaBounds.maxY, state.umbrellaY));
  
  // Clouds — maintain count, update drift, fire per-cloud
  maintainClouds(state);
  updateClouds(state, dt);

  // Update hazards
  updatePowerUpPickups(state, dt, powerUpRuntime);
  const groundY = computeGroundY(state);
  const hazardSpeedFactor = state.slowMotionActive ? 0.5 : 1;
  let hazardWriteIndex = 0;
  for (let i = 0; i < state.hazards.length; i++) {
    const h = state.hazards[i]!;
    let removeHazard = false;

    h.prevX = h.x;
    h.prevY = h.y;

    const windInfluence = h.type === 'snow' ? 1.05 : h.type === 'rain' || h.type === 'purpleRain' ? 0.72 : 0.48;
    h.vx += (state.windX * windInfluence - h.vx * 0.12) * dt;
    h.x += h.vx * dt * hazardSpeedFactor;
    h.y += h.vy * dt * hazardSpeedFactor;

    // Umbrella collision - no score/combo on direct hit, particles handle scoring
    if (!h.blocked) {
      if (hazardIntersectsUmbrella(state, h.prevX, h.prevY, h.x, h.y)) {
        h.blocked = true;
        const impact = computeUmbrellaImpactPoint(state, h.prevX, h.prevY, h.x, h.y);

        // Always spawn splash particles regardless of hazard type
        const umbrellaImpactScale = h.type === 'snow' ? 1.7 : h.type === 'hail' ? 1.3 : 1.35;
        spawnSplash(state, impact.x, impact.y, h.type, false, umbrellaImpactScale, h.glyph);

        // Additional logic for rain slides
        if (h.type === 'rain') {
          const slideCount = Math.random() < 0.55 ? 2 : 1;
          for (let s = 0; s < slideCount; s++) {
            const jitter = (Math.random() - 0.5) * 14;
            const { umbrellaArtStartX, umbrellaArtWidth, umbrellaArtStartY, umbrellaArtLineH } = state;
            const artCenterX = umbrellaArtStartX + umbrellaArtWidth / 2;
            const halfW = umbrellaArtWidth / 2;
            const peakY = umbrellaArtStartY + 1 * umbrellaArtLineH;
            const rimY = umbrellaArtStartY + (UMBRELLA_CANOPY_LINES - 1) * umbrellaArtLineH;
            const hitX = impact.x + jitter;
            const xFrac = Math.min(1, Math.abs(hitX - artCenterX) / halfW);
            const surfaceY = peakY + xFrac * (rimY - peakY);
            spawnUmbrellaSlide(state, hitX, surfaceY, h.type);
          }
        }

        // No score/combo increment here - particles handle scoring when they hit umbrella
        state.audioEvents.push({ kind: 'block', hazardType: h.type });
        removeHazard = true;
      }
    }

    // Traveler hit
    if (!removeHazard && !h.blocked) {
      const dx = Math.abs(h.x - state.travelerX);
      if (dx < 22 && h.y >= state.travelerY - 8 && h.y <= state.travelerY + 38) {
        if (h.type === 'purpleRain') {
          // Only drain SUDO when invincibility is active and no shield is active
          if (state.invincibilityActive && !state.shieldActive) {
            reduceSudoTimer(state, 0.5);
            halfOtherTimedPowerUpTimers(state);
          }
        }
        if (!state.invincibilityActive && state.hitCooldown <= 0) {
          let damage = 1;
          if (h.type === 'hail') damage = 2;

          if (state.shieldActive) {
            state.shieldActive = false;
            damage = 0;
            state.powerUpText = 'SHIELD BROKEN!';
            state.powerUpTextTimer = Math.max(state.powerUpTextTimer, 1.5);
            if ((state.powerUpTimers.shield ?? 0) > 0) {
              delete state.powerUpTimers.shield;
            }
            if (state.activePowerUp === 'shield') {
              state.activePowerUp = null;
            }
            state.powerUpTimer = Math.max(0, ...Object.values(state.powerUpTimers));
          }

          const willDie = state.hp - damage <= 0;
          state.hp = Math.max(0, state.hp - damage);
          state.hitCooldown = 1.5; // longer post-hit invulnerability
          state.deathFlash = 1.2;
          state.combo = 0;
          state.comboTimer = 0;
          spawnSplash(state, h.x, h.y, h.type, true, 1, h.glyph);
          spawnHeartExplosion(state, h.x, h.y - 12, willDie);
          state.audioEvents.push({ kind: 'hit' });
          if (state.hp <= 0) {
            state.phase = 'dead';
            state.deathFlash = 1.0;
            state.audioEvents.push({ kind: 'death' });
          }
        }
        removeHazard = true;
      }
    }

    // Ground collision — spawn splash before removing (no score)
    if (!removeHazard && h.y > groundY) {
      // Only spawn if not already blocked (umbrella hit)
      if (!h.blocked) {
        // Missing hazards does not break combo; combo decay is timer-based.
        spawnSplash(state, h.x, h.y, h.type, false, 1, h.glyph);
      }
      removeHazard = true;
    }

    if (!removeHazard) {
      state.hazards[hazardWriteIndex++] = h;
    } else {
      releaseHazard(h);
    }
  }
  // Clamp hazardWriteIndex to a valid integer before assigning
  let safeHazardWriteIndex = Number.isFinite(hazardWriteIndex) && hazardWriteIndex >= 0 ? Math.floor(hazardWriteIndex) : 0;
  if (safeHazardWriteIndex !== hazardWriteIndex) {
    if (typeof console !== 'undefined') {
      console.error('[ERROR] Clamped invalid hazardWriteIndex in updatePlaying', { hazardWriteIndex, safeHazardWriteIndex, hazards: state.hazards, state });
    }
  }
  state.hazards.length = safeHazardWriteIndex;
  // Repair hazards array if its length is invalid before pushing
  if (!Array.isArray(state.hazards) || typeof state.hazards.length !== 'number' || state.hazards.length < 0 || !Number.isFinite(state.hazards.length)) {
    if (typeof console !== 'undefined') {
      console.error('[ERROR] state.hazards was invalid before push, forcibly resetting to []', { hazards: state.hazards, state });
    }
    state.hazards = [];
  }

  if (state.hitCooldown > 0) state.hitCooldown -= dt;
  if (state.shieldInvulnerabilityTimer > 0) state.shieldInvulnerabilityTimer -= dt;
  if (state.deathFlash > 0) state.deathFlash -= dt;

  updateParticles(state, dt);
  updateGroundSnow(state, dt);
  maybeSpawnComboPowerUp(state);
  updateScorePopups(state, dt);
  updateUmbrellaSlides(state, dt);
  updateHeartExplosions(state, dt);
  state.bestScore = syncLocalBestScore(state);
}

function updateParticles(state: GameState, dt: number): void {
  const groundY = computeGroundY(state);
  let particleWriteIndex = 0;
  for (let i = 0; i < state.particles.length; i++) {
    const p = state.particles[i]!;
    let removeParticle = false;
    const windInfluence = p.type === 'snow' ? 1.25 : p.type === 'rain' ? 0.8 : 0.5;
    p.vx += (state.windX * windInfluence - p.vx * 0.08) * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.type === 'hail' ? 170 : 140) * dt;
    p.life -= dt / p.maxLife;
    
    // Check if particle hit the umbrella
    if (pointHitsUmbrella(state, p.x, p.y)) {
      // Particle hit the umbrella - increment score/combo
      state.combo++;
      state.comboTimer = 0;
      if (state.combo > state.bestCombo) state.bestCombo = state.combo;
      const basePts = (p.type === 'hail' ? 15 : p.type === 'snow' ? 8 : 5) * Math.max(1, state.combo);
      const pts = scoreWithModifiers(state, basePts);
      state.score += pts;
      const popupX = p.x + (Math.random() - 0.5) * 36;
      const popupY = Math.max(24, state.umbrellaY - 34);
      spawnScorePopup(state, popupX, popupY, pts, state.combo);
      state.audioEvents.push({ kind: 'block', hazardType: p.type });
      // Remove particle on hit
      removeParticle = true;
    }

    // Upward-moving splash particles can strike cloud bodies and create a small burst.
    if (!removeParticle && !p.fromCloudHit && p.vy < 0 && pointHitsAnyCloud(state, p.x, p.y)) {
      spawnCloudHitBurst(state, p.x, p.y, p.type);
      removeParticle = true;
    }

    // Check if snow particle hit the ground
    if (!removeParticle && p.type === 'snow' && p.y >= groundY) {
      state.groundSnow.push({ x: p.x, y: groundY, life: 4 + Math.random() * 3 }); // persist 4-7 seconds
      removeParticle = true;
    }

    if (!removeParticle && p.life <= 0) {
      removeParticle = true;
    }

    if (!removeParticle) {
      state.particles[particleWriteIndex++] = p;
    } else {
      releaseParticle(p);
    }
  }
  state.particles.length = particleWriteIndex;
}

function updateGroundSnow(state: GameState, dt: number): void {
  let writeIndex = 0;
  for (let i = 0; i < state.groundSnow.length; i++) {
    const snow = state.groundSnow[i]!;
    snow.life -= dt;
    if (snow.life > 0) {
      state.groundSnow[writeIndex++] = snow;
    }
  }
  state.groundSnow.length = writeIndex;
}

function updateHeartExplosions(state: GameState, dt: number): void {
  let writeIndex = 0;
  for (let i = 0; i < state.heartExplosions.length; i++) {
    const h = state.heartExplosions[i]!;
    h.x += h.vx * dt;
    h.y += h.vy * dt;
    h.vy += 200 * dt; // gravity
    h.life -= dt / h.maxLife;

    if (h.life > 0) {
      state.heartExplosions[writeIndex++] = h;
    }
  }
  state.heartExplosions.length = writeIndex;
}

function updateScorePopups(state: GameState, dt: number): void {
  let writeIndex = 0;
  for (let i = 0; i < state.scorePopups.length; i++) {
    const p = state.scorePopups[i]!;
    const riseSpeed = 26 + (1 - p.life) * 18;
    p.y -= riseSpeed * dt;
    p.life -= dt * 1.6;
    if (p.life > 0) {
      state.scorePopups[writeIndex++] = p;
    }
  }
  state.scorePopups.length = writeIndex;

  // Keep nearby popup labels readable by gently separating overlapping entries.
  for (let i = 0; i < writeIndex; i++) {
    const a = state.scorePopups[i]!;
    for (let j = i + 1; j < writeIndex; j++) {
      const b = state.scorePopups[j]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const overlapX = SCORE_POPUP_MIN_DISTANCE_X - Math.abs(dx);
      const overlapY = SCORE_POPUP_MIN_DISTANCE_Y - Math.abs(dy);
      if (overlapX <= 0 || overlapY <= 0) continue;

      const pushX = overlapX * 0.5;
      const pushY = overlapY * 0.5;
      const dirX = dx >= 0 ? 1 : -1;
      const dirY = dy >= 0 ? 1 : -1;

      a.x -= dirX * pushX;
      b.x += dirX * pushX;
      // Bias the separation upward so labels naturally stack.
      a.y -= Math.max(1, pushY * 0.55);
      b.y += dirY * Math.max(1, pushY * 0.45);
    }

    a.x = Math.max(10, Math.min(state.W - 10, a.x));
    a.y = Math.max(18, a.y);
  }
}

function updateUmbrellaSlides(state: GameState, dt: number): void {
  const { umbrellaArtStartX, umbrellaArtWidth, umbrellaArtStartY, umbrellaArtLineH } = state;

  const artCenterX = umbrellaArtStartX + umbrellaArtWidth / 2;
  const halfW      = umbrellaArtWidth / 2;
  const peakY      = umbrellaArtStartY + 1 * umbrellaArtLineH;
  const rimY       = umbrellaArtStartY + (UMBRELLA_CANOPY_LINES - 1) * umbrellaArtLineH;

  let writeIndex = 0;
  for (let i = 0; i < state.umbrellaSlides.length; i++) {
    const s = state.umbrellaSlides[i]!;
    s.life -= dt / s.maxLife;
    if (s.life <= 0) continue;

    if (s.phase === 'slide') {
      if (halfW > 0) {
        // Move in canopy-local space so drops remain attached as umbrella moves.
        if (s.dir === 0) {
          s.y = Math.min(rimY, s.y + s.slideSpeed * dt * 0.75);
          s.canopyT = Math.min(1, Math.max(0, (s.y - peakY) / (rimY - peakY)));
          s.x = artCenterX;
        } else {
          s.canopyT = Math.min(1, s.canopyT + (s.slideSpeed * dt) / halfW);
          s.x = artCenterX + s.dir * s.canopyT * halfW;
          s.y = peakY + s.canopyT * (rimY - peakY);
        }
      }

      const pastEdge = s.canopyT >= 1;
      if (pastEdge) {
        s.edgeX = s.dir === 0 ? artCenterX : (s.dir === -1 ? umbrellaArtStartX : umbrellaArtStartX + umbrellaArtWidth);
        s.edgeY = rimY;
        s.x = s.edgeX;
        s.y = s.edgeY;
        s.phase = 'drip';
        s.vy = 80 + Math.random() * 50;
        s.life = Math.max(s.life, 0.6);
        s.maxLife = Math.max(s.maxLife, 0.35);
      }
    } else {
      // Drip: fall freely with gravity and get pushed by gusts.
      s.vy += 260 * dt;
      s.y  += s.vy * dt;
      s.x  += (s.dir * 10 + state.windX * 0.16) * dt;
    }

    state.umbrellaSlides[writeIndex++] = s;
  }
  state.umbrellaSlides.length = writeIndex;
}

function updateClouds(state: GameState, dt: number): void {
  const { W, H, difficultyLevel: level } = state;
  const minCloudY = H * 0.05;
  const maxCloudY = H * 0.15;
  const updateStart = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  let totalBursts = 0;
  let totalHazardsSpawned = 0;
  const respawns: Array<{ spawnX: number; type: Cloud['type'] }> = [];
  let writeIndex = 0;

  for (let i = 0; i < state.clouds.length; i++) {
    const c = state.clouds[i]!;
    const windPush = state.windX * (c.type === 'snow' ? 0.2 : c.type === 'rain' || c.type === 'purpleRain' ? 0.15 : 0.1);
    c.x += (c.vx + windPush) * dt;
    c.y += c.vy * dt;
    c.y = Math.max(minCloudY, Math.min(maxCloudY, c.y));
    const pad = 140;
    const exitedRight = c.vx > 0 && c.x > W + pad;
    const exitedLeft = c.vx < 0 && c.x < -pad;
    if (exitedRight || exitedLeft) {
      const spawnX = exitedRight ? -pad : W + pad;
      respawns.push({ spawnX, type: c.type });
      continue;
    }
    if (c.flashTimer > 0) c.flashTimer = Math.max(0, c.flashTimer - dt);

    // Per-cloud independent spawn — each cloud fires on its own cadence
    c.spawnTimer += dt;
    // Update interval in case difficulty changed
    c.spawnInterval = cloudSpawnInterval(level, c.type);
    if (c.spawnTimer >= c.spawnInterval) {
      c.spawnTimer -= c.spawnInterval;
      // Burst: rain fires 1-2 drops, snow 1, hail 1 (but hail is bigger)
      const burst = c.type === 'rain' && level >= 3 ? 2 : 1;
      totalBursts++;
      for (let b = 0; b < burst; b++) {
        spawnHazardFromCloud(state, c);
        totalHazardsSpawned++;
      }
    }

    state.clouds[writeIndex++] = c;
  }

  state.clouds.length = writeIndex;
  for (let i = 0; i < respawns.length; i++) {
    const respawn = respawns[i]!;
    spawnCloud(state, respawn.spawnX, respawn.type);
  }
  const updateEnd = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  if (typeof window !== 'undefined' && (window as any).__DEBUG_GAME__ && ((updateEnd - updateStart) > 2 || totalBursts > 0)) {
    console.log(`[PROFILE] updateClouds: clouds=${state.clouds.length}, bursts=${totalBursts}, hazardsSpawned=${totalHazardsSpawned}, time=${(updateEnd - updateStart).toFixed(2)}ms`);
  }
}

// ─── Input handlers ───────────────────────────────────────────────────────────

export function handleKeyDown(state: GameState, key: string): void {
  if (key === 'Escape') {
    returnToBootMenu(state);
    return;
  }
  if (state.phase === 'boot' && state.bootDone) {
    if (key === '1') {
      state.mode = 'infinite';
      return;
    }
    if (key === '2') {
      state.mode = 'stage';
      return;
    }
    if (state.mode === 'stage' && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      const catalog = getStageCatalog(state.W, state.H);
      state.selectedLevelIndex = Math.max(0, Math.min(catalog.length - 1, state.selectedLevelIndex + (key === 'ArrowRight' ? 1 : -1)));
      return;
    }
    if (key === 'Enter' || key === ' ') startGame(state);
    if (key === 'c' || key === 'C') {
      state.phase = 'cosmetics';
      normalizeTravelerSelection(state);
    }
  } else if (state.phase === 'cosmetics') {
    if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
      cycleTravelerSelection(state, -1);
    } else if (key === 'ArrowRight' || key === 'd' || key === 'D') {
      cycleTravelerSelection(state, 1);
    } else if (key === 'Enter' || key === ' ') {
      startGame(state);
    } else if (key === 'Escape' || key === 'Backspace') {
      returnToBootMenu(state);
    }
  }
  if (state.phase === 'dead' || state.phase === 'won') {
    if (key === 'r' || key === 'R' || key === 'Enter' || key === ' ') restartGame(state);
  }
  // Track movement keys during play
  if (state.phase === 'playing') {
    if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'a' || key === 'A' || key === 'd' || key === 'D' || key === 'w' || key === 'W' || key === ' ' || key === 'Shift') {
      state.keysHeld.add(key);
    }
    if (state.mode === 'stage' && (key === 'ArrowUp' || key === 'w' || key === 'W' || key === ' ')) {
      state.jumpBuffered = true;
    }
  }
}

export function handleKeyUp(state: GameState, key: string): void {
  state.keysHeld.delete(key);
}

export function handlePointerMove(state: GameState, x: number, y: number): void {
  // Click-drag behavior: only update target while pointer is held down.
  if (!state.pointerDown) return;
  state.pointerX = x;
  state.pointerY = y;
}

export function handlePointerDown(state: GameState, x: number, y: number): void {
  if (state.phase === 'boot' && state.bootDone) {
    // Check for infinite runner button click
    const infiniteButtonX = Math.max(40, Math.min(state.W - 40, state.W * 0.25));
    const infiniteButtonY = Math.round(state.H * 0.28);
    const infiniteButtonW = 140;
    const infiniteButtonH = 40;
    if (x >= infiniteButtonX - infiniteButtonW / 2 && x <= infiniteButtonX + infiniteButtonW / 2 &&
        y >= infiniteButtonY && y <= infiniteButtonY + infiniteButtonH) {
      state.mode = 'infinite';
      return;
    }
    // Check for stage button click
    const stageButtonX = Math.max(40, Math.min(state.W - 40, state.W * 0.75));
    const stageButtonY = Math.round(state.H * 0.28);
    const stageButtonW = 140;
    const stageButtonH = 40;
    if (x >= stageButtonX - stageButtonW / 2 && x <= stageButtonX + stageButtonW / 2 &&
        y >= stageButtonY && y <= stageButtonY + stageButtonH) {
      state.mode = 'stage';
      return;
    }
  }
  if (state.phase === 'playing') {
    const menuButton = getHudMenuButtonBounds(state);
    if (menuButton && x >= menuButton.x && x <= menuButton.x + menuButton.w && y >= menuButton.y && y <= menuButton.y + menuButton.h) {
      returnToBootMenu(state);
      return;
    }
  }

  state.pointerDown = true;
  state.pointerX = x;
  state.pointerY = y;
  if (state.phase === 'boot' && state.bootDone) startGame(state);
  if (state.phase === 'dead') restartGame(state);
}

export function handlePointerUp(state: GameState): void {
  state.pointerDown = false;
}

function startGame(state: GameState): void {
  // Prevent starting locked levels in stage mode
  if (state.mode === 'stage' && !isLevelUnlocked(state)) {
    return;
  }
  state.phase = 'playing';
  state.umbrellaVY = 0;
  state._umbrellaActualY = state.umbrellaY;
  state.jumpBuffered = false;
  if (state.mode === 'stage') resetStagePlayer(state);
  scheduleWindShift(state, true);
  if (typeof window !== 'undefined' && typeof (window as any).initParticleSystem === 'function') {
    (window as any).initParticleSystem(state);
  }
  if (typeof window !== 'undefined' && typeof (window as any).buildAsciiBackground === 'function') {
    (window as any).buildAsciiBackground();
  }
  if (typeof window !== 'undefined' && typeof (window as any).updateCloudEmitPoints === 'function') {
    (window as any).updateCloudEmitPoints(state);
  }
  if (typeof window !== 'undefined' && typeof (window as any).rebuildStars === 'function') {
    (window as any).rebuildStars(state.W, state.H);
  }
}

function restartGame(state: GameState): void {
  const { W, H } = state;
  const fresh = createInitialState(W, H);
  fresh.phase = 'playing';
  fresh.bootDone = true;
  fresh.mode = state.mode;
  fresh.selectedLevelIndex = state.selectedLevelIndex;
  fresh.travelerSpriteIndex = state.travelerSpriteIndex;
  fresh.keysHeld = state.keysHeld; // preserve live key state across restart
  fresh.keysHeld.clear();
  Object.assign(state, fresh);
  state.umbrellaVY = 0;
  state._umbrellaActualY = state.umbrellaY;
  void loadSkyText();
  scheduleWindShift(state, true);
  if (typeof window !== 'undefined' && typeof (window as any).buildAsciiBackground === 'function') {
    (window as any).buildAsciiBackground();
  }
  if (typeof window !== 'undefined' && typeof (window as any).initParticleSystem === 'function') {
    (window as any).initParticleSystem(state);
  }
  if (typeof window !== 'undefined' && typeof (window as any).updateCloudEmitPoints === 'function') {
    (window as any).updateCloudEmitPoints(state);
  }
  if (typeof window !== 'undefined' && typeof (window as any).rebuildStars === 'function') {
    (window as any).rebuildStars(state.W, state.H);
  }
}
