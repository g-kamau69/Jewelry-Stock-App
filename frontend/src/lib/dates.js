const day = (date) => date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/** "today", "tomorrow", "yesterday" or "Fri 8 Jan". */
export function moment(when, now = new Date()) {
  const date = new Date(when)
  const at = (days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toDateString()
  const near = [['yesterday', -1], ['today', 0], ['tomorrow', 1]].find(([, days]) => date.toDateString() === at(days))
  return near ? near[0] : day(date)
}

/** A day as the server writes it: "2027-01-09". Shops count in Kenyan days. */
export function kenyaDay(daysAgo = 0, now = Date.now()) {
  return new Date(now + 3 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10)
}

/** "2027-01-09" -> "Sat 9 Jan". */
export const dayName = (text) => day(new Date(`${text}T12:00:00`))
