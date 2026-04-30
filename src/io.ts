import { buildIntroLevel, migrateLevelData, type StageLevelData } from './level.ts';

export interface SettingsData {
  version: number;
  backgroundTextOpacity: number;
  mode: 'infinite' | 'stage';
  audioVolume: number;
  textDensity: number;
}

export interface SaveData {
  version: number;
  settings: SettingsData;
  level: StageLevelData;
  progress: {
    bestTime: number;
    bestScore: number;
    starRating: number;
    unlocked: boolean;
    selectedLevelIndex: number;
    bestTimes: Record<string, number>;
    starRatings: Record<string, number>;
    levelUnlocks: Record<string, boolean>;
  };
}

const SAVE_STORAGE_KEY = 'blaster-hack-save-data';
const LEGACY_BEST_SCORE_KEY = 'blaster-hack-local-best-score';

export function migrateSettings(input: unknown): SettingsData {
  if (input && typeof input === 'object') {
    const raw = input as Partial<SettingsData>;
    return {
      version: typeof raw.version === 'number' ? raw.version : 1,
      backgroundTextOpacity: clamp01(raw.backgroundTextOpacity ?? 1),
      mode: raw.mode === 'infinite' ? 'infinite' : 'stage',
      audioVolume: clamp01(raw.audioVolume ?? 1),
      textDensity: Math.max(0, Math.min(100, Math.round(raw.textDensity ?? 100))),
    };
  }
  return {
    version: 1,
    backgroundTextOpacity: 1,
    mode: 'stage',
    audioVolume: 1,
    textDensity: 100,
  };
}

export function createDefaultSaveData(): SaveData {
  return {
    version: 1,
    settings: migrateSettings(undefined),
    level: buildIntroLevel(1280, 720),
    progress: {
      bestTime: 0,
      bestScore: 0,
      starRating: 0,
      unlocked: true,
      selectedLevelIndex: 0,
      bestTimes: {},
      starRatings: {},
      levelUnlocks: { 'intro-stage-01': true, 'skyline-ascent': false },
    },
  };
}

export function loadSaveData(): SaveData {
  if (typeof window === 'undefined' || !window.localStorage) return createDefaultSaveData();
  try {
    const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (raw) return migrateSaveData(JSON.parse(raw));
  } catch {}

  const fallback = createDefaultSaveData();
  const legacyBestScore = readLegacyBestScore();
  if (legacyBestScore > 0) fallback.progress.bestScore = legacyBestScore;
  return fallback;
}

export function saveSaveData(data: SaveData): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    window.localStorage.setItem(LEGACY_BEST_SCORE_KEY, String(Math.max(0, Math.floor(data.progress.bestScore))));
  } catch {}
}

export function updateSaveProgress(patch: Partial<SaveData['progress']>): SaveData {
  const current = loadSaveData();
  const next: SaveData = {
    ...current,
    progress: {
      ...current.progress,
      ...patch,
      bestTimes: patch.bestTimes
        ? { ...current.progress.bestTimes, ...patch.bestTimes }
        : current.progress.bestTimes,
      starRatings: patch.starRatings
        ? { ...current.progress.starRatings, ...patch.starRatings }
        : current.progress.starRatings,
      levelUnlocks: patch.levelUnlocks
        ? { ...current.progress.levelUnlocks, ...patch.levelUnlocks }
        : current.progress.levelUnlocks,
    },
  };
  saveSaveData(next);
  return next;
}

export function updateSaveSettings(patch: Partial<SaveData['settings']>): SaveData {
  const current = loadSaveData();
  const next: SaveData = {
    ...current,
    settings: {
      ...current.settings,
      ...patch,
    },
  };
  saveSaveData(next);
  return next;
}

export function migrateSaveData(input: unknown): SaveData {
  if (input && typeof input === 'object') {
    const raw = input as Partial<SaveData>;
    const defaultData = createDefaultSaveData();
    return {
      version: typeof raw.version === 'number' ? raw.version : 1,
      settings: migrateSettings(raw.settings),
      level: migrateLevelData(raw.level),
      progress: {
        bestTime: Math.max(0, Number(raw.progress?.bestTime ?? 0) || 0),
        bestScore: Math.max(0, Number(raw.progress?.bestScore ?? 0) || 0),
        starRating: Math.max(0, Math.min(3, Math.round(Number(raw.progress?.starRating ?? 0) || 0))),
        unlocked: raw.progress?.unlocked !== false,
        selectedLevelIndex: Math.max(0, Math.floor(Number(raw.progress?.selectedLevelIndex ?? 0) || 0)),
        bestTimes: typeof raw.progress?.bestTimes === 'object' && raw.progress?.bestTimes ? { ...defaultData.progress.bestTimes, ...(raw.progress.bestTimes as Record<string, number>) } : defaultData.progress.bestTimes,
        starRatings: typeof raw.progress?.starRatings === 'object' && raw.progress?.starRatings ? { ...defaultData.progress.starRatings, ...(raw.progress.starRatings as Record<string, number>) } : defaultData.progress.starRatings,
        levelUnlocks: typeof raw.progress?.levelUnlocks === 'object' && raw.progress?.levelUnlocks ? { ...defaultData.progress.levelUnlocks, ...(raw.progress.levelUnlocks as Record<string, boolean>) } : defaultData.progress.levelUnlocks,
      },
    };
  }
  return createDefaultSaveData();
}

function readLegacyBestScore(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = window.localStorage.getItem(LEGACY_BEST_SCORE_KEY);
    const value = raw ? Number(raw) : 0;
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0, Math.min(1, value));
}
