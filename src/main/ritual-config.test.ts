import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_RITUAL_CONFIG } from '@shared/ritual'
import { resolveRitualConfig } from './ritual-config'

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('resolveRitualConfig', () => {
  it('uses the default when the variable is unset', () => {
    expect(resolveRitualConfig(false, undefined)).toEqual(DEFAULT_RITUAL_CONFIG)
  })

  it('merges the test lengths over the default in an unpackaged build', () => {
    expect(resolveRitualConfig(false, '{"sunsetMs":1000,"showTimeoutMs":1}')).toEqual({
      ...DEFAULT_RITUAL_CONFIG,
      sunsetMs: 1000,
      showTimeoutMs: 1
    })
  })

  it('ignores the variable in a packaged build', () => {
    expect(resolveRitualConfig(true, '{"sunsetMs":1000}')).toEqual(DEFAULT_RITUAL_CONFIG)
    expect(console.error).not.toHaveBeenCalled()
  })

  it.each([
    'not json',
    '[1,2]',
    'null',
    '{"sunsetMs":0}',
    '{"sunsetMs":-1}',
    '{"sunsetMs":"slow"}',
    '{"sunsetMs":1e999}',
    '{"sunsetMs":1000,"firstReminderMs":null}'
  ])('logs and falls back to the default for %s', (raw) => {
    expect(resolveRitualConfig(false, raw)).toEqual(DEFAULT_RITUAL_CONFIG)
    expect(console.error).toHaveBeenCalledWith(
      '[ritual] ignoring POMODORO_TEST_RITUAL_CONFIG',
      expect.anything()
    )
  })

  it('ignores unknown keys', () => {
    expect(resolveRitualConfig(false, '{"sunsetMs":1000,"turbo":true}')).toEqual({
      ...DEFAULT_RITUAL_CONFIG,
      sunsetMs: 1000
    })
  })
})
