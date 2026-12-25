import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Nav } from '../Nav'
import { Content } from '../Content'
import { ContactContext, useContactState } from '../../providers/contextProvider'
import { LanguageProvider } from '../../providers/languageProvider'
import { dayKey, getDays } from '../../utils/calBooking'

// Noon and half past, on the visitor's tomorrow
const tomorrow = getDays(0)[1]
const NOON = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 12).toISOString()
const HALF_PAST = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 12, 30).toISOString()
const tomorrowName = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(tomorrow)

const answer = (status, body) => ({ ok: status < 400, status, json: async () => body })
const slotsAnswer = (...times) =>
  answer(200, { status: 'success', data: times.length ? { [dayKey(tomorrow)]: times.map((start) => ({ start })) } : {} })

// Cal's API: the free times (one answer per request, the last one repeats) and the booking
function fakeCal({ slots = [slotsAnswer(NOON, HALF_PAST)], booking = answer(201, { status: 'success', data: {} }) } = {}) {
  let asked = 0
  global.fetch = jest.fn(async (url) => {
    if (url.includes('/slots?')) return slots[Math.min(asked++, slots.length - 1)]
    if (booking instanceof Error) throw booking
    return booking
  })
}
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
  await waitFor(() => expect(within(dialog).getByRole('group', { name: 'Days' })).toHaveAttribute('aria-busy', 'false'))
  return dialog
}

async function pickNoon(dialog) {
  userEvent.click(within(dialog).getByRole('button', { name: tomorrowName }))
  userEvent.click(within(dialog).getByRole('button', { name: /^12:00/ }))
}

function fillIn(dialog, { name = ' Ana ', email = 'ana@example.com' } = {}) {
  userEvent.type(within(dialog).getByLabelText('Name'), name)
  userEvent.type(within(dialog).getByLabelText('Email'), email)
}

const book = (dialog) => userEvent.click(within(dialog).getByRole('button', { name: 'Book the call' }))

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
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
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
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))

    userEvent.click(screen.getByRole('button', { name: 'Close' }))
    userEvent.click(screen.getByRole('button', { name: /^let's\stalk!$/i }))
    expect(window.umami.track).toHaveBeenLastCalledWith('contact-open', { from: 'cta' })
    expect(window.umami.track).toHaveBeenCalledTimes(4)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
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
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

  expect(cta).toHaveFocus()
})

test('shows the e-mail and LinkedIn, and no fields until a time is picked', async () => {
  const dialog = await openContact()

  expect(within(dialog).getByRole('link', { name: 'oscar@take-me.jp' })).toHaveAttribute('href', 'mailto:oscar@take-me.jp')
  expect(within(dialog).getByRole('link', { name: 'LinkedIn' })).toBeInTheDocument()
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
})

test('offers the days with free times, and the times of the one you pick', async () => {
  const dialog = await openContact()
  const days = within(within(dialog).getByRole('group', { name: 'Days' })).getAllByRole('button')
  expect(days).toHaveLength(7)
  expect(days.filter((day) => !day.disabled)).toHaveLength(1)

  userEvent.click(within(dialog).getByRole('button', { name: tomorrowName }))

  expect(within(dialog).getByRole('button', { name: tomorrowName })).toHaveAttribute('aria-pressed', 'true')
  expect(within(within(dialog).getByRole('group', { name: 'Times' })).getAllByRole('button')).toHaveLength(2)
  const url = new URL(fetch.mock.calls[0][0])
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ username: 'oscar', eventTypeSlug: 'chat', duration: '30' })
})

test('the arrows change the week, never before this one', async () => {
  const dialog = await openContact()
  userEvent.click(within(dialog).getByRole('button', { name: 'Previous week' }))
  expect(fetch).toHaveBeenCalledTimes(1)

  userEvent.click(within(dialog).getByRole('button', { name: 'Next week' }))

  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  expect(new URL(fetch.mock.calls[1][0]).searchParams.get('start')).toBe(getDays(1)[0].toISOString())
  expect(await within(dialog).findByText('Nothing free this week, please try the next one.')).toBeInTheDocument()
})

test('books the time with a name and an e-mail, and says so', async () => {
  window.umami = { track: jest.fn() }
  try {
    const dialog = await openContact()
    await pickNoon(dialog)
    fillIn(dialog)

    book(dialog)

    expect(await within(dialog).findByRole('heading', { name: 'Your call is booked!' })).toHaveFocus()
    expect(within(dialog).getByText('ana@example.com')).toBeInTheDocument()
    expect(bookingRequests()).toHaveLength(1)
    expect(JSON.parse(bookingRequests()[0][1].body)).toEqual({
      username: 'oscar',
      eventTypeSlug: 'chat',
      start: NOON,
      lengthInMinutes: 30,
      attendee: { name: 'Ana', email: 'ana@example.com', timeZone: expect.any(String), language: 'en' },
    })
    expect(window.umami.track).toHaveBeenLastCalledWith('call-booked', undefined)
  } finally {
    delete window.umami
  }
})

test('does not book without a name and a valid e-mail', async () => {
  const dialog = await openContact()
  await pickNoon(dialog)
  userEvent.type(within(dialog).getByLabelText('Email'), 'ana@example')

  book(dialog)

  expect(within(dialog).getByLabelText('Name')).toHaveFocus()
  expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Please tell me your name.')
  expect(within(dialog).getByLabelText('Email')).toHaveAccessibleDescription(/doesn't look right/)
  expect(bookingRequests()).toHaveLength(0)

  userEvent.type(within(dialog).getByLabelText('Name'), 'Ana')
  expect(within(dialog).getByLabelText('Name')).not.toHaveAttribute('aria-invalid')
})

test('Change goes back to the times, with the focus on the one picked before', async () => {
  const dialog = await openContact()
  await pickNoon(dialog)

  userEvent.click(within(dialog).getByRole('button', { name: 'Change' }))

  expect(within(dialog).getByRole('button', { name: /^12:00/ })).toHaveFocus()
})

test('when someone took the time meanwhile, it goes back to the ones left', async () => {
  fakeCal({ slots: [slotsAnswer(NOON, HALF_PAST), slotsAnswer(HALF_PAST)], booking: answer(400, { status: 'error' }) })
  const dialog = await openContact()
  await pickNoon(dialog)
  fillIn(dialog)

  book(dialog)

  await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('That time was just taken.'))
  expect(within(dialog).queryByRole('button', { name: /^12:00/ })).not.toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: /^12:30/ })).toBeInTheDocument()
})

test('a booking Cal rejects for another reason offers its page', async () => {
  fakeCal({ booking: answer(400, { status: 'error' }) })
  const dialog = await openContact()
  await pickNoon(dialog)
  fillIn(dialog)

  book(dialog)

  await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent("the call couldn't be booked"))
  expect(within(dialog).getByRole('link', { name: 'on Cal.com' })).toHaveAttribute('href', 'https://cal.com/oscar/chat')
  expect(within(dialog).getByLabelText('Email')).toHaveValue('ana@example.com')
})

test('without an answer it does not claim that the booking failed', async () => {
  fakeCal({ booking: new TypeError('network') })
  const dialog = await openContact()
  await pickNoon(dialog)
  fillIn(dialog)

  book(dialog)

  await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('the invitation may already be there'))
})

test('when the times cannot be loaded it links to Cal, and can try again', async () => {
  fakeCal({ slots: [answer(500, {}), slotsAnswer(NOON)] })
  render(<ContactHarness />)
  userEvent.click(contactButton())
  const dialog = screen.getByRole('dialog', { name: "Let's talk!" })

  expect(await within(dialog).findByRole('link', { name: 'on Cal.com' })).toBeInTheDocument()
  userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))

  await waitFor(() => expect(within(dialog).getByRole('button', { name: tomorrowName })).toBeEnabled())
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
  await waitFor(() => expect(within(dialog).getByRole('button', { name: tomorrowName })).toBeEnabled())
  await pickNoon(dialog)
  userEvent.type(within(dialog).getByLabelText('Name'), 'Ana')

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
