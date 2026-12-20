import { describe, expect, it } from 'vitest'
import { formatWeekRange, startOfWeek, toIsoDate } from './date'

describe('test environment', () => {
  it('runs in Europe/Warsaw so DST cases are meaningful', () => {
    expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-120)
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-60)
  })
})

describe('startOfWeek', () => {
  it('starts weeks on Monday, including when today is Sunday', () => {
    expect(toIsoDate(startOfWeek(new Date(2026, 11, 20)))).toBe('2026-12-14') // Sunday
    expect(toIsoDate(startOfWeek(new Date(2026, 11, 14)))).toBe('2026-12-14') // Monday
    expect(toIsoDate(startOfWeek(new Date(2026, 11, 16, 23, 30)))).toBe('2026-12-14')
  })

  it('crosses year boundaries', () => {
    expect(toIsoDate(startOfWeek(new Date(2027, 0, 2)))).toBe('2026-12-28')
  })
})

describe('formatWeekRange', () => {
  it('shortens ranges inside one month', () => {
    expect(formatWeekRange(new Date(2026, 11, 14), new Date(2026, 11, 20))).toBe('14–20 Dec 2026')
  })

  it('names both months and years when needed', () => {
    expect(formatWeekRange(new Date(2026, 10, 30), new Date(2026, 11, 6))).toBe('30 Nov – 6 Dec 2026')
    expect(formatWeekRange(new Date(2026, 11, 28), new Date(2027, 0, 3))).toBe('28 Dec 2026 – 3 Jan 2027')
  })
})
