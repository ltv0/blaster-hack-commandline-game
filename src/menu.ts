import { buildIntroLevel, getStageCatalog, type StageLevelData } from './level.ts'

export function getModeLabel(mode: 'infinite' | 'stage'): string {
  return mode === 'stage' ? 'STAGE PLATFORMER' : 'INFINITE RUNNER'
}

export function getBootHelpLine(): string {
  return '1 = INFINITE  |  2 = STAGE  |  ARROWS = LEVEL  |  ENTER = START  |  C = SPRITES  |  S = SETTINGS'
}

export function getStageObjectiveLine(level: StageLevelData): string {
  return `OBJECTIVE: ${level.metadata.name}  //  REACH EXIT AT X=${Math.round(level.goal.x)}`
}

export function getStageMenuLine(width: number, height: number, selectedIndex: number): string {
  const catalog = getStageCatalog(width, height)
  const selected = catalog[Math.max(0, Math.min(catalog.length - 1, selectedIndex))] ?? buildIntroLevel(width, height)
  const unlockedText = selected.metadata.unlocked === false ? 'LOCKED' : 'READY'
  return `LEVEL ${Math.max(0, Math.min(catalog.length - 1, selectedIndex)) + 1}/${catalog.length}  //  ${selected.metadata.name}  //  ${unlockedText}`
}

export function getStageDetailsLine(width: number, height: number, selectedIndex: number, bestTime: number, starRating: number): string {
  const catalog = getStageCatalog(width, height)
  const selected = catalog[Math.max(0, Math.min(catalog.length - 1, selectedIndex))] ?? buildIntroLevel(width, height)
  return `${getStageMenuLine(width, height, selectedIndex)}  //  ${selected.metadata.name}  //  BEST ${bestTime}s  //  STARS ${starRating}`
}
