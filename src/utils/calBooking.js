// Quick calls, booked through Cal.com's public API (https://cal.com/docs/api-reference/v2). Reading
// the free times and booking one of a public event need no key, so there's no server in between: Cal
// checks the calendar, creates the video link and e-mails the invitation.

const API_URL = 'https://api.cal.com/v2'
// Each endpoint has its own version
const SLOTS_VERSION = '2024-09-04'
const BOOKINGS_VERSION = '2026-02-25'

// The shortest length the event offers in Cal (its default is 45)
export const CALL_MINUTES = 30
export const DAYS_PER_PAGE = 7
export const NAME_LIMIT = 100
export const EMAIL_LIMIT = 254

// Something@something.tld: catches typos without rejecting unusual but valid addresses
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/

// The event as in its address, cal.com/<username>/<event>, set at build time (.env.production and
// .env.development). null without it: the dialog then shows only the e-mail and LinkedIn
export function getCalEvent() {
  const [username, eventTypeSlug] = (process.env.REACT_APP_CAL_EVENT || '').split('/')
  if (!username || !eventTypeSlug) return null
  return { username, eventTypeSlug, url: `https://cal.com/${username}/${eventTypeSlug}` }
}

export const getTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

// The visitor's calendar days on a page: page 0 starts today
export function getDays(page) {
  const today = new Date()
  return Array.from({ length: DAYS_PER_PAGE }, (_, index) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + page * DAYS_PER_PAGE + index)
  )
}

// 2026-12-28, the way Cal names the days
export const dayKey = (date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')

async function request(path, options, timeout) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timer = controller && setTimeout(() => controller.abort(), timeout)

  try {
    const response = await fetch(`${API_URL}${path}`, { ...options, signal: controller?.signal })
    const body = await response.json().catch(() => ({}))
    return { ok: response.ok && body.status !== 'error', status: response.status, data: body.data }
  } catch (error) {
    // Network or timeout: there's no telling whether the request got there
    return { ok: false, status: 0 }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// The free times of those days, { '2026-12-28': ['2026-12-28T10:00:00.000+09:00', ...] }, or null
// when they couldn't be loaded
export async function fetchSlots({ username, eventTypeSlug }, days, timeZone) {
  const last = days[days.length - 1]
  const query = new URLSearchParams({
    username,
    eventTypeSlug,
    start: days[0].toISOString(),
    end: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).toISOString(),
    timeZone,
    duration: String(CALL_MINUTES),
  })
  const { ok, data } = await request(`/slots?${query}`, { headers: { 'cal-api-version': SLOTS_VERSION } }, 15000)
  if (!ok || !data) return null

  return Object.fromEntries(Object.entries(data).map(([day, slots]) => [day, slots.map(({ start }) => start)]))
}

// { field: 'required' | 'invalid' } for every field with a problem, {} when it's fine
export function validateAttendee({ name, email }) {
  const errors = {}
  if (!name.trim()) errors.name = 'required'
  if (!email.trim()) errors.email = 'required'
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'invalid'
  return errors
}

// Resolves to { ok: true } or { ok: false, error } where error is
//   'rejected'  Cal said no, nothing was booked (most likely someone took that time)
//   'unknown'   no answer, or a broken one: it may have been booked anyway
export async function bookCall({ username, eventTypeSlug }, { start, name, email, timeZone, language }) {
  const { ok, status } = await request('/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cal-api-version': BOOKINGS_VERSION },
    body: JSON.stringify({
      username,
      eventTypeSlug,
      start: new Date(start).toISOString(),
      lengthInMinutes: CALL_MINUTES,
      attendee: { name: name.trim(), email: email.trim(), timeZone, language },
    }),
  }, 30000)

  if (ok) return { ok: true }
  return { ok: false, error: status >= 400 && status < 500 ? 'rejected' : 'unknown' }
}
