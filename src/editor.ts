import type { StageLevelData, StagePlatform, StageGoal } from './level.ts'

export interface LevelEditorState {
  activeTool: 'platform' | 'hazard' | 'goal' | 'select'
  gridSize: number
  selectedIndex: number
  draftPlatform: StagePlatform | null
  draftGoal: StageGoal | null
  jsonText: string
}

export function createEditorState(): LevelEditorState {
  return {
    activeTool: 'platform',
    gridSize: 32,
    selectedIndex: -1,
    draftPlatform: null,
    draftGoal: null,
    jsonText: '',
  }
}

export function serializeLevel(level: StageLevelData): string {
  return JSON.stringify(level, null, 2)
}

export function parseLevel(jsonText: string): StageLevelData | null {
  try {
    const parsed = JSON.parse(jsonText) as StageLevelData
    if (!parsed || typeof parsed !== 'object') return null
    if (typeof parsed.version !== 'number') return null
    if (!parsed.metadata || !parsed.goal || !Array.isArray(parsed.platforms)) return null
    return parsed
  } catch {
    return null
  }
}
