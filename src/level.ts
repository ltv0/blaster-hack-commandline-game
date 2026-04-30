export type PlatformKind = 'solid' | 'floating' | 'wall' | 'moving' | 'cloud' | 'hazard';

export interface StagePlatform {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: PlatformKind;
  style?: string;
  color?: string;
  properties?: Record<string, unknown>;
}

export interface StageGoal {
  x: number;
  y: number;
  width: number;
  height: number;
  type: string;
  color?: string;
}

export interface StageLevelData {
  version: number;
  metadata: {
    name: string;
    author: string;
    width: number;
    height: number;
    theme: string;
    gridSize: number;
    unlocked?: boolean;
  };
  player: {
    startX: number;
    startY: number;
    color: string;
  };
  goal: StageGoal;
  platforms: StagePlatform[];
  hazards: StagePlatform[];
  collectibles: Array<{
    id: string;
    x: number;
    y: number;
    type: string;
    value?: number;
    power?: string;
    color?: string;
  }>;
}

export interface StageLevelSummary {
  id: string;
  name: string;
  objective: string;
  unlocked: boolean;
  bestTime: number;
  starRating: number;
}

export function buildIntroLevel(width: number, height: number): StageLevelData {
  const levelWidth = Math.max(width * 2.5, 2400);
  const levelHeight = height;
  const groundY = Math.round(height * 0.84);
  const platformHeight = Math.max(18, Math.round(height * 0.03));

  return {
    version: 1,
    metadata: {
      name: 'intro-stage-01',
      author: 'system',
      width: levelWidth,
      height: levelHeight,
      theme: 'terminal-platformer',
      gridSize: 32,
      unlocked: true,
    },
    player: {
      startX: 140,
      startY: groundY - 54,
      color: '#6cf280',
    },
    goal: {
      x: Math.round(levelWidth - 180),
      y: groundY - 96,
      width: 96,
      height: 96,
      type: 'exit',
      color: '#8ae9f3',
    },
    platforms: [
      { x: 0, y: groundY, w: levelWidth, h: Math.max(26, platformHeight + 10), kind: 'solid', style: 'ascii-ground', color: '#161b22' },
      { x: Math.round(width * 0.45), y: groundY - 120, w: 220, h: platformHeight, kind: 'floating', style: 'ascii-platform', color: '#21262d' },
      { x: Math.round(width * 0.78), y: groundY - 190, w: 220, h: platformHeight, kind: 'floating', style: 'ascii-platform', color: '#2d3540' },
      { x: Math.round(width * 1.1), y: groundY - 88, w: 180, h: platformHeight, kind: 'cloud', style: 'ascii-cloud', color: '#3a4a5a', properties: { weatherType: 'rain', emitInterval: 1.2, surfaceBehavior: 'floating' } },
      { x: Math.round(width * 1.35), y: groundY - 150, w: 32, h: 150, kind: 'wall', style: 'ascii-wall', color: '#2f80ed' },
      { x: Math.round(width * 1.58), y: groundY - 64, w: 180, h: platformHeight, kind: 'hazard', style: 'ascii-spike', color: '#f44747' },
    ],
    hazards: [
      { x: Math.round(width * 1.58), y: groundY - 64, w: 180, h: platformHeight, kind: 'hazard', style: 'ascii-spike', color: '#f44747' },
    ],
    collectibles: [
      { id: 'intro-star-1', x: Math.round(width * 0.45) + 96, y: groundY - 180, type: 'score', value: 100, color: '#ffc24a' },
      { id: 'intro-shield', x: Math.round(width * 1.03), y: groundY - 240, type: 'powerup', power: 'shield', color: '#6fcf97' },
    ],
  };
}

export function buildSecondLevel(width: number, height: number): StageLevelData {
  const levelWidth = Math.max(width * 3, 3200);
  const levelHeight = height;
  const groundY = Math.round(height * 0.86);
  const platformHeight = Math.max(16, Math.round(height * 0.028));

  return {
    version: 1,
    metadata: {
      name: 'skyline-ascent',
      author: 'system',
      width: levelWidth,
      height: levelHeight,
      theme: 'terminal-skyline',
      gridSize: 32,
      unlocked: false,
    },
    player: {
      startX: 120,
      startY: groundY - 54,
      color: '#6cf280',
    },
    goal: {
      x: Math.round(levelWidth - 220),
      y: groundY - 120,
      width: 110,
      height: 110,
      type: 'exit',
      color: '#8ae9f3',
    },
    platforms: [
      { x: 0, y: groundY, w: levelWidth, h: Math.max(28, platformHeight + 8), kind: 'solid', style: 'ascii-ground', color: '#161b22' },
      { x: Math.round(width * 0.33), y: groundY - 92, w: 180, h: platformHeight, kind: 'floating', style: 'ascii-platform', color: '#21262d' },
      { x: Math.round(width * 0.58), y: groundY - 168, w: 220, h: platformHeight, kind: 'floating', style: 'ascii-platform', color: '#2d3540' },
      { x: Math.round(width * 0.88), y: groundY - 120, w: 180, h: platformHeight, kind: 'cloud', style: 'ascii-cloud', color: '#3a4a5a', properties: { weatherType: 'hail', emitInterval: 0.95, surfaceBehavior: 'floating' } },
      { x: Math.round(width * 1.2), y: groundY - 220, w: 32, h: 220, kind: 'wall', style: 'ascii-wall', color: '#2f80ed' },
      { x: Math.round(width * 1.45), y: groundY - 74, w: 220, h: platformHeight, kind: 'hazard', style: 'ascii-spike', color: '#f44747' },
    ],
    hazards: [
      { x: Math.round(width * 1.45), y: groundY - 74, w: 220, h: platformHeight, kind: 'hazard', style: 'ascii-spike', color: '#f44747' },
    ],
    collectibles: [
      { id: 'skyline-star-1', x: Math.round(width * 0.58) + 64, y: groundY - 228, type: 'score', value: 150, color: '#ffc24a' },
      { id: 'skyline-shield', x: Math.round(width * 1.02), y: groundY - 260, type: 'powerup', power: 'shield', color: '#6fcf97' },
    ],
  };
}

export function getStageCatalog(width: number, height: number): StageLevelData[] {
  return [buildIntroLevel(width, height), buildSecondLevel(width, height)];
}

export function getStageSummary(level: StageLevelData, bestTime = 0, starRating = 0): StageLevelSummary {
  return {
    id: level.metadata.name,
    name: level.metadata.name,
    objective: formatLevelObjective(level),
    unlocked: level.metadata.unlocked !== false,
    bestTime,
    starRating,
  };
}

export function migrateLevelData(input: unknown): StageLevelData {
  if (input && typeof input === 'object') {
    const raw = input as Partial<StageLevelData>;
    if (typeof raw.version === 'number' && Array.isArray(raw.platforms) && raw.goal) {
      return raw as StageLevelData;
    }
  }
  return buildIntroLevel(1280, 720);
}

export function formatLevelObjective(level: StageLevelData): string {
  return `Reach ${level.goal.type} at x=${Math.round(level.goal.x)}`;
}
