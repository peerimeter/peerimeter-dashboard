import { describe, expect, it } from 'vitest'
import { formatDateTime } from './datetime'

describe('formatDateTime', () => {
  it('uses the shared 24-hour date and time format', () => {
    const value = new Date(2026, 11, 4, 9, 8, 7)
    const year = value.getFullYear().toString().padStart(4, '0')
    const month = (value.getMonth() + 1).toString().padStart(2, '0')
    const day = value.getDate().toString().padStart(2, '0')

    expect(formatDateTime(value)).toBe(`${year}-${month}-${day} 09:08:07`)
  })

  it('uses 00 for midnight and rejects invalid dates', () => {
    const midnight = new Date(2026, 0, 2, 0, 0, 0)
    expect(formatDateTime(midnight)).toMatch(/ 00:00:00$/)
    expect(formatDateTime('invalid')).toBe('unknown date')
  })
})
