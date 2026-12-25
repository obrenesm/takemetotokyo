import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Nav } from '../Nav'
import { Content } from '../Content'
import { ContactContext, useContactState } from '../../providers/contextProvider'
import { LanguageProvider } from '../../providers/languageProvider'
import { dayKey, firstOfMonth } from '../../utils/calBooking'

// Free times next month, so they're always in the future: the 10th at 9:00, 12:00 and 12:30
const nextMonth = firstOfMonth(1)
const on = (day, ...time) => new Date(nextMonth.getFullYear(), nextMonth.getMonth(), day, ...time)
const NINE = on(10, 9).toISOString()
const NOON = on(10, 12).toISOString()
const HALF_PAST = on(10, 12, 30).toISOString()
const format = (date, options) => new Intl.DateTimeFormat('en-US', options).format(date)
const TENTH = format(on(10), { weekday: 'long', month: 'long', day: 'numeric' })
const MONTH = format(nextMonth, { month: 'long', year: 'numeric' })

const answer = (status, body) => ({ ok: status < 400, status, json: async () => body })
const eventAnswer = (changes) =>
  answer(200, { status: 'success', data: [{ lengthInMinutes: 45, lengthInMinutesOptions: [45, 30], bookingFields: [], ...changes }] })
const slotsAnswer = (...times) =>
  answer(200, { status: 'success', data: times.length ? { [dayKey(on(10))]: times.map((start) => ({ start })) } : {} })

// Cal's API: the event, next month's free times (one answer per request, the last one repeats; the
// other months have none) and the booking
function fakeCal({
  event = eventAnswer(),
  slots = [slotsAnswer(NINE, NOON, HALF_PAST)],
  booking = answer(201, { status: 'success', data: { uid: 'abc' } }),
} = {}) {
  let asked = 0
  global.fetch = jest.fn(async (url) => {
    if (url.includes('/event-types?')) return event
    if (url.includes('/slots?')) {
      const isNext = new Date(new URL(url).searchParams.get('end')) - firstOfMonth(2) === -1000
      return isNext ? slots[Math.min(asked++, slots.length - 1)] : slotsAnswer()
    }
    if (booking instanceof Error) throw booking
    return booking
  })
}
const slotRequests = () => fetch.mock.calls.filter(([url]) => url.includes('/slots?')).map(([url]) => new URL(url).searchParams)
const bookingRequests = () => fetch.mock.calls.filter(([url]) => url.endsWith('/bookings'))

// jsdom 16 knows <dialog> but none of its methods: just what the browser does that matters here
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function close() {
    if (!this.hasAttribute('open')) return
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
})

beforeEach(() => {
  process.env.REACT_APP_CAL_EVENT = 'oscar/chat'
  fakeCal()
})

afterEach(() => {
  delete process.env.REACT_APP_CAL_EVENT
  delete global.fetch
  delete navigator.clipboard
  delete document.execCommand
  window.localStorage.clear()
})

// What Home sets up: the contact state, the nav with the dialog, and the scene texts
function ContactHarness({ scene = 0 }) {
  const contact = useContactState()
  return (
    <ContactContext.Provider value={contact}>
      <Nav />
      <Content currentScene={scene} />
    </ContactContext.Provider>
  )
}

const contactButton = () => screen.getByRole('button', { name: 'Contact Me' })

async function openContact() {
  render(<ContactHarness />)
  userEvent.click(contactButton())
  const dialog = screen.getByRole('dialog', { name: "Let's talk!" })
  press(dialog, 'Book a quick call')
  // This month has nothing free, so it goes on to the next one by itself
  await waitFor(() => expect(within(dialog).getByRole('button', { name: TENTH })).toBeEnabled())
  return dialog
}

const press = (dialog, name) => userEvent.click(within(dialog).getByRole('button', { name }))

function pickNoon(dialog) {
  press(dialog, TENTH)
  press(dialog, /^12:00/)
}

function fillIn(dialog, { name = ' Ana ', email = 'ana@example.com' } = {}) {
  userEvent.type(within(dialog).getByLabelText('Your name'), name)
  userEvent.type(within(dialog).getByLabelText('Your email'), email)
}

const book = (dialog) => press(dialog, 'Book the call')

test('the contact button opens a modal dialog and moves the focus into it', async () => {
  render(<ContactHarness />)
  expect(contactButton()).toHaveAttribute('aria-haspopup', 'dialog')
  expect(contactButton()).toHaveAttribute('aria-expanded', 'false')

  userEvent.click(contactButton())

  const dialog = screen.getByRole('dialog', { name: "Let's talk!" })
  expect(dialog).toHaveAttribute('open')
  expect(within(dialog).getByRole('heading', { level: 2, name: "Let's talk!" })).toHaveFocus()
  expect(contactButton()).toHaveAttribute('aria-expanded', 'true')
  expect(within(dialog).getByRole('button', { name: 'Close' })).toBeInTheDocument()
})

test('each opening of the dialog is counted, with where it was opened from', async () => {
  window.umami = { track: jest.fn() }
  try {
    render(<ContactHarness scene={2} />)

    userEvent.click(contactButton())
    // A view of /contact, as if it were a page of its own
    const pageView = window.umami.track.mock.calls[0][0]
    expect(pageView({ url: '/', title: 'Oscar Brenes', website: 'id' })).toEqual({
      url: '/contact', title: 'Contact', website: 'id',
    })
    expect(window.umami.track).toHaveBeenLastCalledWith('contact-open', { from: 'nav' })

    userEvent.click(screen.getByRole('button', { name: 'Close' }))
    userEvent.click(screen.getByRole('button', { name: /^let's\stalk!$/i }))
    expect(window.umami.track).toHaveBeenLastCalledWith('contact-open', { from: 'cta' })
    expect(window.umami.track).toHaveBeenCalledTimes(4)
  } finally {
    delete window.umami
  }
})

test('Close shuts the dialog and gives the focus back to the contact button', async () => {
  const dialog = await openContact()

  userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

  expect(dialog).not.toHaveAttribute('open')
  expect(contactButton()).toHaveFocus()
  expect(contactButton()).toHaveAttribute('aria-expanded', 'false')
})

test('closing it the browser way (Esc) also gives the focus back', async () => {
  const dialog = await openContact()

  act(() => dialog.close())

  expect(contactButton()).toHaveFocus()
  expect(contactButton()).toHaveAttribute('aria-expanded', 'false')
})

test('"Let\'s talk!" in the text opens the dialog too, and gets the focus back', async () => {
  render(<ContactHarness scene={2} />)
  // A no-break space keeps it on one line
  const cta = screen.getByRole('button', { name: /^let's\stalk!$/i })

  userEvent.click(cta)
  const dialog = screen.getByRole('dialog', { name: "Let's talk!" })
  userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

  expect(cta).toHaveFocus()
})

test('the steps to book stay closed, and nothing is asked to Cal, until the button is pressed', async () => {
  render(<ContactHarness />)
  userEvent.click(contactButton())
  const dialog = screen.getByRole('dialog', { name: "Let's talk!" })
  const toggle = within(dialog).getByRole('button', { name: 'Book a quick call' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(within(dialog).queryByRole('list', { name: 'Your call' })).not.toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()

  userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(within(dialog).getByRole('button', { name: TENTH })).toBeEnabled())
  press(dialog, TENTH)

  // Closing and opening it again keeps the stage; the next time the dialog opens, it starts over
  userEvent.click(toggle)
  expect(within(dialog).queryByRole('group', { name: 'Morning' })).not.toBeInTheDocument()
  userEvent.click(toggle)
  expect(within(dialog).getByRole('group', { name: 'Morning' })).toBeInTheDocument()

  const asked = fetch.mock.calls.length
  press(dialog, 'Close')
  userEvent.click(contactButton())
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(fetch).toHaveBeenCalledTimes(asked)
})

test('shows the e-mail, then the call, and the other links under both', async () => {
  const dialog = await openContact()
  const email = within(dialog).getByRole('link', { name: 'oscar@take-me.jp' })
  const call = within(dialog).getByRole('heading', { name: 'Book a quick call' })
  const linkedin = within(dialog).getByRole('link', { name: 'LinkedIn' })

  expect(email).toHaveAttribute('href', 'mailto:oscar@take-me.jp')
  expect(email.compareDocumentPosition(call)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(call.compareDocumentPosition(linkedin)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
})

test('opens on the first month with free times, and only its free days can be picked', async () => {
  const dialog = await openContact()

  expect(within(dialog).getByText(MONTH)).toBeInTheDocument()
  expect(slotRequests()).toHaveLength(2)
  expect(within(dialog).getByRole('button', { name: format(on(11), { weekday: 'long', month: 'long', day: 'numeric' }) })).toBeDisabled()

  press(dialog, 'Previous month')
  expect(await within(dialog).findByText('No free times left this month.')).toBeInTheDocument()
  press(dialog, 'Previous month')
  expect(slotRequests()).toHaveLength(3)
})

test('offers the lengths set in Cal, the shortest one picked', async () => {
  const dialog = await openContact()
  const lengths = within(within(dialog).getByRole('group', { name: 'Length' })).getAllByRole('button')
  expect(lengths.map((button) => button.textContent)).toEqual(['30 min', '45 min'])
  expect(lengths[0]).toHaveAttribute('aria-pressed', 'true')
  expect(slotRequests()[1].get('duration')).toBe('30')

  userEvent.click(lengths[1])

  await waitFor(() => expect(slotRequests()).toHaveLength(3))
  expect(slotRequests()[2].get('duration')).toBe('45')
})

test('an event with one length asks nothing about it', async () => {
  fakeCal({ event: eventAnswer({ lengthInMinutesOptions: undefined }) })
  const dialog = await openContact()
  expect(within(dialog).queryByRole('group', { name: 'Length' })).not.toBeInTheDocument()
  expect(slotRequests()[1].has('duration')).toBe(false)
})

test('goes stage by stage, and the summary fills in and leads back', async () => {
  const dialog = await openContact()
  const summary = within(within(dialog).getByRole('list', { name: 'Your call' }))

  press(dialog, TENTH)
  expect(within(within(dialog).getByRole('group', { name: 'Morning' })).getAllByRole('button')).toHaveLength(1)
  expect(within(within(dialog).getByRole('group', { name: 'Afternoon' })).getAllByRole('button')).toHaveLength(2)
  expect(within(dialog).getByRole('button', { name: /^9:00/ })).toHaveFocus()

  press(dialog, /^12:00/)
  expect(within(dialog).getByLabelText('Your name')).toHaveFocus()
  userEvent.type(within(dialog).getByLabelText('Your name'), 'Ana')
  expect(summary.getAllByRole('button')[2]).toHaveTextContent('DetailsAna')

  userEvent.click(summary.getByRole('button', { name: /^Time · 30 min: 12:00.*Change$/ }))
  expect(within(dialog).getByRole('button', { name: /^12:00/ })).toHaveFocus()

  userEvent.click(summary.getByRole('button', { name: /^Day: .*Change$/ }))
  expect(within(dialog).getByRole('button', { name: TENTH })).toHaveFocus()
})

test('books the call and offers to change it or book another', async () => {
  window.umami = { track: jest.fn() }
  try {
    const dialog = await openContact()
    pickNoon(dialog)
    fillIn(dialog)
    userEvent.type(within(dialog).getByLabelText(/^What would you like/), 'A site')

    book(dialog)

    expect(await within(dialog).findByRole('heading', { name: 'Done, talk soon!' })).toHaveFocus()
    expect(within(dialog).getByText('ana@example.com')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Change or cancel' })).toHaveAttribute('href', 'https://cal.com/booking/abc')
    expect(within(dialog).queryByRole('list', { name: 'Your call' })).not.toBeInTheDocument()
    expect(bookingRequests()).toHaveLength(1)
    expect(JSON.parse(bookingRequests()[0][1].body)).toEqual({
      username: 'oscar',
      eventTypeSlug: 'chat',
      start: NOON,
      lengthInMinutes: 30,
      attendee: { name: 'Ana', email: 'ana@example.com', timeZone: expect.any(String), language: 'en' },
      bookingFieldsResponses: { notes: 'A site' },
    })
    expect(window.umami.track).toHaveBeenLastCalledWith('call-booked', undefined)

    press(dialog, 'Book another')
    expect(within(dialog).getByRole('button', { name: 'Book a quick call' })).toHaveFocus()
    await waitFor(() => expect(within(dialog).getByRole('button', { name: TENTH })).toBeEnabled())
  } finally {
    delete window.umami
  }
})

test('does not book without a name and a valid e-mail', async () => {
  const dialog = await openContact()
  pickNoon(dialog)
  userEvent.type(within(dialog).getByLabelText('Your email'), 'ana@example')

  book(dialog)

  expect(within(dialog).getByLabelText('Your name')).toHaveFocus()
  expect(within(dialog).getByLabelText('Your name')).toHaveAccessibleDescription('Please tell me your name.')
  expect(within(dialog).getByLabelText('Your email')).toHaveAccessibleDescription(/doesn't look right/)
  expect(bookingRequests()).toHaveLength(0)

  userEvent.type(within(dialog).getByLabelText('Your name'), 'Ana')
  expect(within(dialog).getByLabelText('Your name')).not.toHaveAttribute('aria-invalid')
})

test('when someone took the time meanwhile, it goes back to the ones left and keeps the details', async () => {
  fakeCal({ slots: [slotsAnswer(NOON, HALF_PAST), slotsAnswer(HALF_PAST)], booking: answer(400, { status: 'error' }) })
  const dialog = await openContact()
  pickNoon(dialog)
  fillIn(dialog)

  book(dialog)

  await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('That time was just taken.'))
  expect(within(dialog).queryByRole('button', { name: /^12:00/ })).not.toBeInTheDocument()
  press(dialog, /^12:30/)
  expect(within(dialog).getByLabelText('Your email')).toHaveValue('ana@example.com')
})

test('a booking Cal rejects for another reason offers its page', async () => {
  fakeCal({ booking: answer(400, { status: 'error' }) })
  const dialog = await openContact()
  pickNoon(dialog)
  fillIn(dialog)

  book(dialog)

  await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent("the call couldn't be booked"))
  expect(within(dialog).getByRole('link', { name: 'Book on Cal.com' })).toHaveAttribute('href', 'https://cal.com/oscar/chat')
  expect(within(dialog).getByLabelText('Your email')).toHaveValue('ana@example.com')
})

test('without an answer it does not claim that the booking failed', async () => {
  fakeCal({ booking: new TypeError('network') })
  const dialog = await openContact()
  pickNoon(dialog)
  fillIn(dialog)

  book(dialog)

  await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('the invitation may already be there'))
})

test('when the times cannot be loaded it links to Cal, and can try again', async () => {
  fakeCal({ slots: [answer(500, {}), slotsAnswer(NOON)] })
  render(<ContactHarness />)
  userEvent.click(contactButton())
  const dialog = screen.getByRole('dialog', { name: "Let's talk!" })
  press(dialog, 'Book a quick call')

  expect(await within(dialog).findByRole('link', { name: 'Book on Cal.com' })).toBeInTheDocument()
  press(dialog, 'Try again')

  await waitFor(() => expect(within(dialog).getByRole('button', { name: TENTH })).toBeEnabled())
})

test('an event that asks something the form does not know is booked on Cal', async () => {
  fakeCal({ event: eventAnswer({ bookingFields: [{ slug: 'company', required: true }] }) })
  render(<ContactHarness />)
  userEvent.click(contactButton())
  press(screen.getByRole('dialog'), 'Book a quick call')
  expect(await screen.findByRole('link', { name: 'Book on Cal.com' })).toBeInTheDocument()
})

test('the button next to the e-mail copies it, and says so', async () => {
  const writeText = jest.fn().mockResolvedValue()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const dialog = await openContact()

  userEvent.click(within(dialog).getByRole('button', { name: 'Copy email address' }))

  const result = await within(dialog).findByText('Copied!')
  expect(result).toHaveAttribute('aria-live', 'polite')
  expect(writeText).toHaveBeenCalledWith('oscar@take-me.jp')
})

test('without clipboard permission it copies the old way, keeping the focus on the button', async () => {
  const writeText = jest.fn().mockRejectedValue(new Error('Write permission denied'))
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  let selected = null
  document.execCommand = jest.fn(() => {
    selected = document.activeElement.value
    return true
  })
  const dialog = await openContact()
  const button = within(dialog).getByRole('button', { name: 'Copy email address' })

  userEvent.click(button)

  expect(await within(dialog).findByText('Copied!')).toBeInTheDocument()
  expect(document.execCommand).toHaveBeenCalledWith('copy')
  expect(selected).toBe('oscar@take-me.jp')
  expect(button).toHaveFocus()
  // The hidden field is gone
  expect(dialog.querySelector('textarea[readonly]')).not.toBeInTheDocument()
})

test('says so when the e-mail could not be copied', async () => {
  // jsdom has neither the Clipboard API nor the copy command
  const dialog = await openContact()

  userEvent.click(within(dialog).getByRole('button', { name: 'Copy email address' }))

  expect(await within(dialog).findByText("Couldn't copy")).toBeInTheDocument()
})

test('the language can be switched without losing the time picked or what was typed', async () => {
  render(
    <LanguageProvider>
      <ContactHarness />
    </LanguageProvider>
  )
  userEvent.click(contactButton())
  const dialog = screen.getByRole('dialog', { name: "Let's talk!" })
  press(dialog, 'Book a quick call')
  await waitFor(() => expect(within(dialog).getByRole('button', { name: TENTH })).toBeEnabled())
  pickNoon(dialog)
  userEvent.type(within(dialog).getByLabelText('Your name'), 'Ana')

  userEvent.click(within(dialog).getByRole('button', { name: '日本語で表示' }))

  expect(screen.getByRole('dialog', { name: /お気軽に/ })).toBe(dialog)
  expect(within(dialog).getByRole('button', { name: 'View in English' })).toHaveFocus()
  expect(within(dialog).getByLabelText('お名前')).toHaveValue('Ana')
})

test('without a Cal event in the build it shows just the e-mail and LinkedIn', () => {
  delete process.env.REACT_APP_CAL_EVENT
  render(<ContactHarness />)

  userEvent.click(contactButton())

  const dialog = screen.getByRole('dialog', { name: "Let's talk!" })
  expect(within(dialog).getByRole('link', { name: 'oscar@take-me.jp' })).toBeInTheDocument()
  expect(within(dialog).queryByRole('heading', { name: 'Book a quick call' })).not.toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
})

test('a link opens the journey timeline in a new tab', async () => {
  const dialog = await openContact()
  const link = within(dialog).getByRole('link', { name: 'journey timeline' })
  expect(link).toHaveAttribute('href', '/journey')
  expect(link).toHaveAttribute('target', '_blank')
})

test('the credits link says where it goes instead of "click here"', async () => {
  const dialog = await openContact()
  expect(within(dialog).getByRole('link', { name: 'credits for the 3D models' })).toHaveAttribute('href', '/credits')
})
