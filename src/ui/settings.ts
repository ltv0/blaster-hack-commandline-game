import type { GameState } from '../game.ts'
import { loadSaveData, updateSaveSettings } from '../io.ts'

let overlay: HTMLDivElement | null = null
let rangeEl: HTMLInputElement | null = null
let valueEl: HTMLElement | null = null
let modeEl: HTMLSelectElement | null = null
let volumeEl: HTMLInputElement | null = null
let stateRef: GameState | null = null

interface StoredSettings {
  version: number
  backgroundTextOpacity: number
  mode: 'infinite' | 'stage'
  audioVolume: number
  textDensity: number
}

function readStoredSettings(): StoredSettings {
  const save = loadSaveData()
  return save.settings
}

export function initSettings(state: GameState): void {
  stateRef = state
  overlay = document.getElementById('settings-overlay') as HTMLDivElement | null
  if (!overlay) {
    overlay = document.createElement('div')
    overlay.id = 'settings-overlay'
    overlay.style.display = 'none'
    overlay.innerHTML = `
      <div class="settings-panel">
        <div class="settings-title">Settings</div>
        <label class="settings-label">Mode</label>
        <select id="settings-mode">
          <option value="infinite">Infinite runner</option>
          <option value="stage">Stage platformer</option>
        </select>
        <label class="settings-label">Background text opacity: <span id="bg-opacity-value"></span></label>
        <input id="bg-opacity-range" type="range" min="0" max="100" step="1" />
        <label class="settings-label">Audio volume: <span id="audio-volume-value"></span></label>
        <input id="audio-volume-range" type="range" min="0" max="100" step="1" />
        <div class="settings-note">Use the Settings button below the terminal to open this panel.</div>
      </div>
    `
    document.body.appendChild(overlay)
  }

  rangeEl = overlay.querySelector('#bg-opacity-range') as HTMLInputElement | null
  valueEl = overlay.querySelector('#bg-opacity-value') as HTMLElement | null
  modeEl = overlay.querySelector('#settings-mode') as HTMLSelectElement | null
  volumeEl = overlay.querySelector('#audio-volume-range') as HTMLInputElement | null
  const volumeValueEl = overlay.querySelector('#audio-volume-value') as HTMLElement | null

  const stored = readStoredSettings()
  if (stateRef) {
    stateRef.backgroundTextOpacity = isFinite(stored.backgroundTextOpacity) ? stored.backgroundTextOpacity : 1.0
    stateRef.mode = stored.mode
  }

  if (rangeEl && stateRef) {
    rangeEl.value = String(Math.round(stateRef.backgroundTextOpacity * 100))
    rangeEl.addEventListener('input', (ev) => {
      const v = Number((ev.target as HTMLInputElement).value) / 100
      if (stateRef) {
        stateRef.backgroundTextOpacity = isFinite(v) ? v : 1.0
        if (valueEl) valueEl.textContent = `${Math.round(stateRef.backgroundTextOpacity * 100)}%`
        updateSaveSettings({ backgroundTextOpacity: stateRef.backgroundTextOpacity, mode: stateRef.mode, audioVolume: volumeEl ? Number(volumeEl.value) / 100 : 1, textDensity: 100 })
      }
    })
  }
  if (valueEl && stateRef) valueEl.textContent = `${Math.round(stateRef.backgroundTextOpacity * 100)}%`

  if (modeEl && stateRef) {
    modeEl.value = stateRef.mode
    modeEl.addEventListener('change', (ev) => {
      const v = (ev.target as HTMLSelectElement).value === 'stage' ? 'stage' : 'infinite'
      if (stateRef) {
        stateRef.mode = v
        updateSaveSettings({ backgroundTextOpacity: stateRef.backgroundTextOpacity, mode: stateRef.mode, audioVolume: volumeEl ? Number(volumeEl.value) / 100 : 1, textDensity: 100 })
      }
    })
  }

  if (volumeEl) {
    volumeEl.value = String(Math.round(stored.audioVolume * 100))
    if (volumeValueEl) volumeValueEl.textContent = `${Math.round(stored.audioVolume * 100)}%`
    volumeEl.addEventListener('input', (ev) => {
      const v = Number((ev.target as HTMLInputElement).value) / 100
      if (volumeValueEl) volumeValueEl.textContent = `${Math.round(v * 100)}%`
      updateSaveSettings({ backgroundTextOpacity: stateRef?.backgroundTextOpacity ?? stored.backgroundTextOpacity, mode: stateRef?.mode ?? stored.mode, audioVolume: isFinite(v) ? v : 1, textDensity: 100 })
    })
  }

  // Toggle with S
  window.addEventListener('keydown', (e) => {
    if (e.key === 's' || e.key === 'S') toggleSettingsAt()
  })

  // Close when clicking/tapping outside the overlay
  document.addEventListener('pointerdown', (ev) => {
    try {
      if (!overlay || overlay.style.display !== 'block') return
      const target = ev.target as Node
      if (overlay.contains(target)) return
      // clicked outside -> close
      closeSettings()
    } catch {}
  }, { passive: true })
}

export function openSettingsAt(pageTop?: number): void {
  if (!overlay) return
  overlay.style.display = 'block'
  if (typeof pageTop === 'number') overlay.style.top = `${pageTop}px`
  else overlay.style.top = ''
  const r = overlay.querySelector('#bg-opacity-range') as HTMLInputElement | null
  if (r) r.focus()
}

export function toggleSettingsAt(pageTop?: number): void {
  if (!overlay) return
  const isOpen = overlay.style.display === 'block'
  if (isOpen) closeSettings()
  else openSettingsAt(pageTop)
}

export function closeSettings(): void {
  if (!overlay) return
  overlay.style.display = 'none'
}

export function isSettingsOpen(): boolean {
  return !!(overlay && overlay.style.display === 'block')
}

export default {
  initSettings,
  openSettingsAt,
  toggleSettingsAt,
  closeSettings,
  isSettingsOpen,
}
