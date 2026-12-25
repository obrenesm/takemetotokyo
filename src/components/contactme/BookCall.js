import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLanguage } from '../../providers/languageProvider'
import { trackEvent } from '../../utils/analytics'
import {
  bookCall,
  dayFromKey,
  dayKey,
  fetchEvent,
  fetchSlots,
  firstOfMonth,
  getTimeZone,
  LIMITS,
  MONTHS_AHEAD,
  validateAttendee,
} from '../../utils/calBooking'
import './BookCall.scss'

const STAGES = ['day', 'time', 'details']
const EMPTY = { name: '', email: '', notes: '' }
const FIELDS = {
  name: { type: 'text', autoComplete: 'name', required: true },
  email: { type: 'email', autoComplete: 'email', autoCapitalize: 'off', spellCheck: false, required: true },
  notes: { multiline: true, rows: 4 },
}
// A Sunday, to name the days of the week from there
const SUNDAY = new Date(2026, 0, 4)

const Arrow = ({ back = false }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
    <path d={back ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
)

// A button that opens the steps to book a call without leaving the page, one decision at a time:
// day, time and details. Nothing is asked to Cal until it's opened. Under the steps, a summary fills in with what was picked, and each finished stage in it leads back to that stage.
// Lengths, hours and notice are set in Cal and show up here on their own. `event` is what
// getCalEvent returns
export function BookCall({ open, event }) {
  const { t, language } = useLanguage()
  const timeZone = useMemo(getTimeZone, [])
  const { username, eventTypeSlug } = event

  const [expanded, setExpanded] = useState(false)
  // Opened at least once since the dialog opened: from then on the free times load
  const [started, setStarted] = useState(false)
  // What fetchEvent returns, null until then
  const [info, setInfo] = useState(null)
  const [duration, setDuration] = useState(null)
  const [month, setMonth] = useState(0)
  // The month's free times by day; null while they load
  const [slots, setSlots] = useState(null)
  const [loadFailed, setLoadFailed] = useState(false)
  // Goes up to load everything again
  const [attempt, setAttempt] = useState(0)

  // One of STAGES, or 'done'
  const [stage, setStage] = useState('day')
  const [day, setDay] = useState(null)
  const [time, setTime] = useState(null)
  const [values, setValues] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [booking, setBooking] = useState(false)
  // 'taken' | 'rejected' | 'unknown'
  const [alert, setAlert] = useState(null)
  // { start, email, url } once it's booked
  const [booked, setBooked] = useState(null)

  const sectionRef = useRef(null)
  const stageRef = useRef(null)
  const nameRef = useRef(null)
  const emailRef = useRef(null)
  const notesRef = useRef(null)
  const fieldRefs = { name: nameRef, email: emailRef, notes: notesRef }
  // At the start, a month without free times gives way to the next one
  const skipEmptyMonths = useRef(true)
  // Whether the stage changed because of a click in here, and so should take the focus
  const moved = useRef(false)

  function startOver() {
    setMonth(0)
    setSlots(null)
    setStage('day')
    setDay(null)
    setTime(null)
    setErrors({})
    setAlert(null)
    setBooked(null)
    setAttempt((current) => current + 1)
  }

  // Each opening of the dialog starts over, with the steps closed (closing it leaves everything as it
  // was, while it fades out). What was typed stays. During the render rather than in an effect, so
  // the old steps never show up nor load again
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      startOver()
      setExpanded(false)
      setStarted(false)
    }
  }

  function toggle() {
    if (!started) skipEmptyMonths.current = true
    setStarted(true)
    setExpanded(!expanded)
  }

  useEffect(() => {
    if (!started || info) return
    let current = true
    setLoadFailed(false)
    fetchEvent({ username, eventTypeSlug }).then((found) => {
      if (!current) return
      setInfo(found)
      setDuration(found && found.durations[0])
      setLoadFailed(!found)
    })
    return () => { current = false }
  }, [started, attempt, info, username, eventTypeSlug])

  const lengthChoice = info?.choice ? duration : null

  useEffect(() => {
    if (!started || !info) return
    let current = true
    setSlots(null)
    setLoadFailed(false)
    fetchSlots({ username, eventTypeSlug }, { month, duration: lengthChoice, timeZone }).then((found) => {
      if (!current) return
      if (found && !Object.keys(found).length && skipEmptyMonths.current && month < MONTHS_AHEAD) {
        setMonth(month + 1)
        return
      }
      skipEmptyMonths.current = false
      setSlots(found)
      setLoadFailed(!found)
    })
    return () => { current = false }
  }, [started, attempt, info, lengthChoice, month, username, eventTypeSlug, timeZone])

  // Brings the start of the steps into view when it isn't
  function showFromTheTop({ always = false } = {}) {
    const section = sectionRef.current
    const { top } = section.getBoundingClientRect()
    if (always || top < 0) section.scrollIntoView?.({ block: 'start' })
  }

  // The new stage gets the focus: what was picked there before, or its first control
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    const root = stageRef.current
    const target = root.querySelector('[data-picked]') || root.querySelector('[data-first]') || sectionRef.current.querySelector('.call-toggle')
    target.focus({ preventScroll: true })
    showFromTheTop()
  }, [stage])

  function goTo(next) {
    moved.current = true
    setStage(next)
    setAlert(null)
  }

  const locale = language === 'ja' ? 'ja-JP' : 'en-US'
  const format = (date, options) => new Intl.DateTimeFormat(locale, options).format(new Date(date))
  const formatDay = (date) => format(date, { weekday: 'long', month: 'long', day: 'numeric' })
  const formatTime = (date) => format(date, { hour: 'numeric', minute: '2-digit' })
  const minutes = (length) => (language === 'ja' ? `${length}${t('contact.call.minutes')}` : `${length} ${t('contact.call.minutes')}`)

  function handleChange({ target: { name, value } }) {
    const next = { ...values, [name]: value }
    setValues(next)
    // Fixed: the error goes away right away
    if (errors[name] && !validateAttendee(next)[name]) setErrors({ ...errors, [name]: undefined })
  }

  async function handleSubmit(submitEvent) {
    submitEvent.preventDefault()
    if (booking) return

    const found = validateAttendee(values)
    setErrors(found)
    const firstError = Object.keys(FIELDS).find((field) => found[field])
    if (firstError) {
      fieldRefs[firstError].current.focus()
      return
    }

    setBooking(true)
    setAlert(null)
    const result = await bookCall(event, { ...values, start: time, duration: lengthChoice, timeZone, language })

    if (result.ok) {
      setBooking(false)
      setBooked({ start: time, email: values.email.trim(), url: result.url })
      goTo('done')
      setValues({ ...values, notes: '' })
      trackEvent('call-booked')
      return
    }

    if (result.error === 'rejected') {
      // If that time isn't free anymore, back to the ones that are
      const fresh = await fetchSlots(event, { month, duration: lengthChoice, timeZone })
      if (fresh && !(fresh[day] || []).includes(time)) {
        setSlots(fresh)
        setTime(null)
        goTo(fresh[day] ? 'time' : 'day')
        setBooking(false)
        setAlert('taken')
        return
      }
    }
    setBooking(false)
    setAlert(result.error)
  }

  function renderDay() {
    const first = firstOfMonth(month)
    const total = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
    const blanks = first.getDay()
    const cells = Array.from({ length: Math.ceil((blanks + total) / 7) * 7 }, (_, index) => {
      const number = index - blanks + 1
      return number > 0 && number <= total ? new Date(first.getFullYear(), first.getMonth(), number) : null
    })

    return (
      <>
        {info?.choice && (
          <div className='call-lengths' role='group' aria-label={t('contact.call.duration')}>
            {info.durations.map((length) => (
              <button key={length} type='button' className='call-chip' aria-pressed={length === duration} onClick={() => { setDuration(length); setTime(null) }}>
                {minutes(length)}
              </button>
            ))}
          </div>
        )}

        <div className='call-month'>
          <p aria-live='polite'>{format(first, { month: 'long', year: 'numeric' })}</p>
          {/* aria-disabled instead of disabled: a disabled button would drop the focus */}
          <button type='button' className='call-chip' aria-label={t('contact.call.previousMonth')} aria-disabled={month === 0 || undefined} onClick={() => month > 0 && setMonth(month - 1)}>
            <Arrow back />
          </button>
          <button type='button' className='call-chip' aria-label={t('contact.call.nextMonth')} aria-disabled={month === MONTHS_AHEAD || undefined} onClick={() => month < MONTHS_AHEAD && setMonth(month + 1)}>
            <Arrow />
          </button>
        </div>

        <div className='call-calendar' aria-busy={!slots}>
          {Array.from({ length: 7 }, (_, index) => (
            <span key={index} className='call-weekday' aria-hidden='true'>
              {format(new Date(SUNDAY.getFullYear(), 0, SUNDAY.getDate() + index), { weekday: 'short' })}
            </span>
          ))}
          {cells.map((date, index) => {
            const key = date && dayKey(date)
            return (
              <div key={index} className='call-day'>
                {date && (
                  <button
                    type='button'
                    aria-label={formatDay(date)}
                    disabled={!slots?.[key]}
                    data-picked={key === day || undefined}
                    onClick={() => {
                      if (key !== day) setTime(null)
                      setDay(key)
                      goTo('time')
                    }}
                  >
                    {date.getDate()}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </>
    )
  }

  function renderTime() {
    const times = slots?.[day] || []
    const hour = (start) => new Date(start).getHours()
    const parts = [
      ['morning', times.filter((start) => hour(start) < 12)],
      ['afternoon', times.filter((start) => hour(start) >= 12)],
    ].filter(([, list]) => list.length)

    return (
      <>
        {parts.map(([part, list]) => (
          <React.Fragment key={part}>
            <p className='call-part' aria-hidden='true'>{t(`contact.call.${part}`)}</p>
            <div className='call-times' role='group' aria-label={t(`contact.call.${part}`)}>
              {list.map((start) => (
                <button
                  key={start}
                  type='button'
                  className='call-chip'
                  data-first={start === times[0] || undefined}
                  data-picked={start === time || undefined}
                  onClick={() => { setTime(start); goTo('details') }}
                >
                  {formatTime(start)}
                </button>
              ))}
            </div>
          </React.Fragment>
        ))}
        <p className='call-note'>{t('contact.call.timeZone', { city: timeZone.split('/').pop().replace(/_/g, ' ') })}</p>
      </>
    )
  }

  function renderDetails() {
    return (
      <form id='call-form' className='call-form' noValidate onSubmit={handleSubmit}>
        {Object.entries(FIELDS).map(([field, { multiline, ...inputProps }]) => {
          const id = `call-${field}`
          const problem = errors[field]
          const props = {
            ...inputProps,
            id,
            name: field,
            ref: fieldRefs[field],
            value: values[field],
            onChange: handleChange,
            maxLength: LIMITS[field],
            'data-first': field === 'name' || undefined,
            'aria-invalid': problem ? true : undefined,
            'aria-describedby': problem ? `${id}-error` : undefined,
          }
          return (
            <div className='call-field' key={field}>
              <label htmlFor={id}>{t(`contact.call.${field}`)}</label>
              {problem && <p className='call-error' id={`${id}-error`}>{t(`contact.call.errors.${field}.${problem}`)}</p>}
              {multiline ? <textarea {...props} /> : <input {...props} />}
            </div>
          )
        })}
      </form>
    )
  }

  function renderDone() {
    return (
      <>
        <h4 data-first tabIndex={-1}>{t('contact.call.booked.title')}</h4>
        <p>
          {t('contact.call.booked.text', {
            day: formatDay(booked.start),
            time: formatTime(booked.start),
            email: <span className='call-email'>{booked.email}</span>,
          })}
        </p>
        <div className='call-after'>
          {booked.url && <a className='call-chip' href={booked.url} target='_blank' rel='noopener noreferrer'>{t('contact.call.booked.manage')}</a>}
          <button type='button' className='call-chip' onClick={() => { skipEmptyMonths.current = true; startOver(); goTo('day') }}>{t('contact.call.booked.another')}</button>
        </div>
      </>
    )
  }

  function renderSummary() {
    const current = STAGES.indexOf(stage)
    const picked = {
      // 12/27(日) in Japanese: 12月27日(日) doesn't fit on a phone
      day: day && format(dayFromKey(day), { weekday: 'short', month: language === 'ja' ? 'numeric' : 'short', day: 'numeric' }),
      time: time && formatTime(time),
      details: values.name.trim(),
    }

    return (
      <ol className='call-summary' aria-label={t('contact.call.summary')}>
        {STAGES.map((name, index) => {
          const label = t(`contact.call.stages.${name}`) + (name === 'time' && index < current ? ` · ${minutes(duration)}` : '')
          const value = (index < current || name === 'details') && index <= current ? picked[name] : null
          return (
            <li key={name}>
              <button
                type='button'
                className={index <= current ? 'reached' : undefined}
                disabled={index >= current}
                aria-current={index === current ? 'step' : undefined}
                aria-label={index < current ? `${label}: ${value}. ${t('contact.call.change')}` : undefined}
                onClick={() => !booking && goTo(name)}
              >
                <span>{label}</span>
                <strong>{value || '–'}</strong>
              </button>
            </li>
          )
        })}
      </ol>
    )
  }

  function status() {
    if (stage !== 'day' || loadFailed) return null
    if (!slots) return t('contact.call.loading')
    return t(Object.keys(slots).length ? 'contact.call.pickDay' : 'contact.call.nothingFree')
  }

  const stages = { day: renderDay, time: renderTime, details: renderDetails, done: renderDone }
  const showLoadFailed = loadFailed && stage === 'day'

  return (
    <section className='call' aria-labelledby='call-title' ref={sectionRef}>
      <h3 id='call-title'>
        <button type='button' className='call-toggle' aria-expanded={expanded} aria-controls='call-panel' onClick={toggle}>
          <span>{t('contact.call.title')}</span>
          <Arrow />
        </button>
      </h3>

      {/* Once it has grown to its full height, the steps go to the top if they don't fit below */}
      <div
        id='call-panel'
        className='call-panel'
        hidden={!expanded}
        onAnimationEnd={({ target, currentTarget }) => {
          if (target !== currentTarget) return
          const { bottom } = currentTarget.getBoundingClientRect()
          if (bottom > window.innerHeight) showFromTheTop({ always: true })
        }}
      >
        {started && (
          <div className='call-steps'>
            <div className={`call-stage call-stage-${stage}`} key={stage} ref={stageRef}>{stages[stage]()}</div>

            {/* Always in the page, so screen readers announce what shows up in them */}
            <p className='call-note' role='status'>{status()}</p>
            <div role='alert'>
              {(alert || showLoadFailed) && (
                <div className='call-alert'>
                  <p>{t(showLoadFailed ? 'contact.call.loadFailed' : `contact.call.alerts.${alert}`)}</p>
                  {showLoadFailed && <button type='button' onClick={() => setAttempt(attempt + 1)}>{t('contact.call.retry')}</button>}
                  {alert !== 'taken' && <a href={event.url} target='_blank' rel='noopener noreferrer'>{t('contact.call.calLink')}</a>}
                </div>
              )}
            </div>

            {stage !== 'done' && renderSummary()}
            {stage === 'details' && (
              <button type='submit' form='call-form' className='call-submit' aria-disabled={booking || undefined}>
                {booking ? t('contact.call.booking') : t('contact.call.submit')}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
