// Quick calls, booked through Cal.com's public API (https://cal.com/docs/api-reference/v2). Reading
// the free times and booking one of a public event need no key, so there's no server in between: Cal
// checks the calendar, creates the video link and e-mails the invitation.

const API_URL = 'https://api.cal.com/v2'
// Each endpoint has its own version
const EVENT_TYPES_VERSION = '2024-06-14'
const SLOTS_VERSION = '2024-09-04'
const BOOKINGS_VERSION = '2026-02-25'

// How many months after this one can be seen
export const MONTHS_AHEAD = 3
export const LIMITS = { name: 100, email: 254, notes: 1000 }

// What the form knows how to answer. If the event gets another required question in Cal, it's
// booked there instead
const KNOWN_FIELDS = ['name', 'email', 'location', 'notes', 'guests', 'title', 'rescheduleReason']

// Something@something.tld: catches typos without rejecting unusual but valid addresses
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/

// The event as in its address, cal.com/<username>/<event>, set at build time (.env.production and
// .env.development). null without it: the dialog then shows only the e-mail and the links
export function getCalEvent() {
  const [username, eventTypeSlug] = (process.env.REACT_APP_CAL_EVENT || '').split('/')
  if (!username || !eventTypeSlug) return null
  return { username, eventTypeSlug, url: `https://cal.com/${username}/${eventTypeSlug}` }
}

export const getTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

// The first day of a month, counted from this one
export function firstOfMonth(offset) {
  const today = new Date()
  return new Date(today.getFullYear(), today.getMonth() + offset, 1)
}

// 2026-12-28, the way Cal names the days
export const dayKey = (date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')

export function dayFromKey(key) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

async function request(path, version, { body, timeout = 15000 } = {}) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timer = controller && setTimeout(() => controller.abort(), timeout)

  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'cal-api-version': version, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: controller?.signal,
    })
    const answer = await response.json().catch(() => ({}))
    return { ok: response.ok && answer.status !== 'error', status: response.status, data: answer.data }
  } catch (error) {
    // Network or timeout: there's no telling whether the request got there
    return { ok: false, status: 0 }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// The lengths the event offers, shortest first, as { durations, choice }: choice says whether Cal
// lets you choose. null when it couldn't be loaded, or when it has to be booked on Cal's page
export async function fetchEvent({ username, eventTypeSlug }) {
  const query = new URLSearchParams({ username, eventSlug: eventTypeSlug })
  const { ok, data } = await request(`/event-types?${query}`, EVENT_TYPES_VERSION)
  const event = ok && data?.[0]
  if (!event) return null

  const unknownField = (event.bookingFields || []).some(
    ({ slug, required, hidden }) => required && !hidden && !KNOWN_FIELDS.includes(slug)
  )
  if (event.price > 0 || event.requiresBookerEmailVerification || event.bookingRequiresAuthentication || unknownField) return null

  const options = event.lengthInMinutesOptions || []
  const choice = options.length > 1
  return { choice, durations: choice ? [...options].sort((a, b) => a - b) : [event.lengthInMinutes] }
}

// The free times of a month, { '2026-12-28': ['2026-12-28T10:00:00.000+09:00', ...] }, or null when
// they couldn't be loaded
export async function fetchSlots({ username, eventTypeSlug }, { month, duration, timeZone }) {
  const query = new URLSearchParams({
    username,
    eventTypeSlug,
    start: (month ? firstOfMonth(month) : new Date()).toISOString(),
    end: new Date(firstOfMonth(month + 1) - 1000).toISOString(),
    timeZone,
    // Only for events with several lengths
    ...(duration && { duration }),
  })
  const { ok, data } = await request(`/slots?${query}`, SLOTS_VERSION)
  if (!ok || !data) return null

  return Object.fromEntries(
    Object.entries(data).filter(([, slots]) => slots.length).map(([day, slots]) => [day, slots.map(({ start }) => start)])
  )
}

// { field: 'required' | 'invalid' } for every field with a problem, {} when it's fine
export function validateAttendee({ name, email }) {
  const errors = {}
  if (!name.trim()) errors.name = 'required'
  if (!email.trim()) errors.email = 'required'
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'invalid'
  return errors
}

// Resolves to { ok: true, url } (url is Cal's page to change or cancel it) or { ok: false, error }
// where error is
//   'rejected'  Cal said no, nothing was booked (most likely someone took that time)
//   'unknown'   no answer, or a broken one: it may have been booked anyway
export async function bookCall({ username, eventTypeSlug }, { start, duration, name, email, notes, timeZone, language }) {
  const { ok, status, data } = await request('/bookings', BOOKINGS_VERSION, {
    timeout: 30000,
    body: {
      username,
      eventTypeSlug,
      start: new Date(start).toISOString(),
      ...(duration && { lengthInMinutes: duration }),
      attendee: { name: name.trim(), email: email.trim(), timeZone, language },
      ...(notes.trim() && { bookingFieldsResponses: { notes: notes.trim() } }),
    },
  })

  if (ok) return { ok: true, url: data?.uid ? `https://cal.com/booking/${data.uid}` : null }
  return { ok: false, error: status >= 400 && status < 500 ? 'rejected' : 'unknown' }
}
