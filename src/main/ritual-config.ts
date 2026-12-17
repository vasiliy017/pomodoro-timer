import { DEFAULT_RITUAL_CONFIG, type RitualConfig } from '@shared/ritual'

const KEYS = Object.keys(DEFAULT_RITUAL_CONFIG) as (keyof RitualConfig)[]

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/**
 * The ritual config main runs with, under the same rules as `resolveTimerConfig`: an unpackaged
 * build may shorten the ritual through `POMODORO_TEST_RITUAL_CONFIG`, a JSON object of lengths in
 * ms; the packaged app always uses the default.
 */
export function resolveRitualConfig(isPackaged: boolean, raw: string | undefined): RitualConfig {
  if (isPackaged || raw === undefined) return DEFAULT_RITUAL_CONFIG
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('not a JSON object')
    }
    const config = { ...DEFAULT_RITUAL_CONFIG }
    for (const key of KEYS) {
      if (!(key in parsed)) continue
      const value = (parsed as Record<string, unknown>)[key]
      if (!isPositiveNumber(value)) throw new Error(`${key} must be a positive number`)
      config[key] = value
    }
    return config
  } catch (error) {
    console.error('[ritual] ignoring POMODORO_TEST_RITUAL_CONFIG', error)
    return DEFAULT_RITUAL_CONFIG
  }
}
