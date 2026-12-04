const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>()

export function formatDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (!Number.isFinite(date.getTime())) return 'unknown date'

  const parts = localDateTimeFormatter().formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}:${part('second')}`
}

function localDateTimeFormatter(): Intl.DateTimeFormat {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  let formatter = dateTimeFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('sv-SE', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZone,
    })
    dateTimeFormatters.set(timeZone, formatter)
  }
  return formatter
}
