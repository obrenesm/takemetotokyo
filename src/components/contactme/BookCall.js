import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLanguage } from '../../providers/languageProvider'
import { trackEvent } from '../../utils/analytics'
import {
  bookCall,
  CALL_MINUTES,
  dayKey,
  EMAIL_LIMIT,
  fetchSlots,
  getDays,
  getTimeZone,
  NAME_LIMIT,
  validateAttendee,
} from '../../utils/calBooking'
import './BookCall.scss'

const FIELDS = {
  name: { type: 'text', autoComplete: 'name', maxLength: NAME_LIMIT },
  email: { type: 'email', autoComplete: 'email', autoCapitalize: 'off', spellCheck: false, maxLength: EMAIL_LIMIT },
}

const Arrow = ({ back = false }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
    <path d={back ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
)

// Books a call without leaving the page: pick a day, then a time, then leave a name and an e-mail
// for the invitation (Cal asks for both). `event` is what getCalEvent returns
export function BookCall({ open, event }) {
  const { t, language } = useLanguage()
  const timeZone = useMemo(getTimeZone, [])
  const [page, setPage] = useState(0)
  // The free times by day; null while they load
  const [slots, setSlots] = useState(null)
  const [loadFailed, setLoadFailed] = useState(false)
  // Goes up to ask for the free times again
  const [attempt, setAttempt] = useState(0)
  const [day, setDay] = useState(null)
  const [time, setTime] = useState(null)
  const [values, setValues] = useState({ name: '', email: '' })
  const [errors, setErrors] = useState({})
  const [booking, setBooking] = useState(false)
  // 'taken' | 'rejected' | 'unknown'
  const [alert, setAlert] = useState(null)
  // { start, email } once it's booked
  const [booked, setBooked] = useState(null)

  const days = getDays(page)
  const { username, eventTypeSlug } = event
  const nameRef = useRef(null)
  const emailRef = useRef(null)
  const fieldRefs = { name: nameRef, email: emailRef }
  const summaryRef = useRef(null)
  const bookedRef = useRef(null)
  const lastTimeRef = useRef(null)

  // Fresh times each time the dialog opens or the week changes
  useEffect(() => {
    if (!open) return
    let current = true
    setSlots(null)
    setLoadFailed(false)
    fetchSlots({ username, eventTypeSlug }, getDays(page), timeZone).then((found) => {
      if (!current) return
      setSlots(found)
      setLoadFailed(!found)
    })
    return () => { current = false }
  }, [open, page, attempt, username, eventTypeSlug, timeZone])

  // Each opening starts over (closing leaves it as it was, while it fades out). What was typed stays
  useEffect(() => {
    if (!open) return
    setPage(0)
    setDay(null)
    setTime(null)
    setErrors({})
    setAlert(null)
    setBooked(null)
  }, [open])

  // Each step replaces the one before, so the focus goes to its first line
  useEffect(() => {
    if (time) summaryRef.current?.focus()
  }, [time])
  useEffect(() => {
    if (booked) bookedRef.current?.focus()
  }, [booked])

  const format = (date, options) => new Intl.DateTimeFormat(language === 'ja' ? 'ja-JP' : 'en-US', options).format(new Date(date))
  const formatDay = (date) => format(date, { weekday: 'long', month: 'long', day: 'numeric' })
  const formatTime = (date) => format(date, { hour: 'numeric', minute: '2-digit' })

  function goTo(next) {
    setPage(next)
    setDay(null)
    setAlert(null)
  }

  function changeTime() {
    lastTimeRef.current = time
    setTime(null)
    setErrors({})
    setAlert(null)
  }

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
    const result = await bookCall(event, { ...values, start: time, timeZone, language })

    if (result.ok) {
      setBooking(false)
      setBooked({ start: time, email: values.email.trim() })
      setTime(null)
      trackEvent('call-booked')
      return
    }

    if (result.error === 'rejected') {
      // If that time isn't free anymore, back to the times that are
      const fresh = await fetchSlots(event, days, timeZone)
      if (fresh && !(fresh[day] || []).includes(time)) {
        setSlots(fresh)
        setTime(null)
        if (!fresh[day]?.length) setDay(null)
        setBooking(false)
        setAlert('taken')
        return
      }
    }
    setBooking(false)
    setAlert(result.error)
  }

  const calLink = <a href={event.url} target='_blank' rel='noopener noreferrer'>{t('contact.call.calLink')}</a>

  function renderPicker() {
    if (loadFailed) {
      return (
        <p className='call-note'>
          {t('contact.call.loadFailed', { link: calLink })}{' '}
          <button type='button' className='call-link' onClick={() => setAttempt(attempt + 1)}>{t('contact.call.retry')}</button>
        </p>
      )
    }

    const range = { month: 'short', day: 'numeric' }
    const nothingFree = slots && !days.some((date) => slots[dayKey(date)]?.length)

    return (
      <>
        <div className='call-week'>
          <button type='button' className='call-arrow' aria-label={t('contact.call.previousWeek')} aria-disabled={page === 0 || undefined} onClick={() => page > 0 && goTo(page - 1)}>
            <Arrow back />
          </button>
          <span aria-live='polite'>{format(days[0], range)} – {format(days[days.length - 1], range)}</span>
          <button type='button' className='call-arrow' aria-label={t('contact.call.nextWeek')} onClick={() => goTo(page + 1)}>
            <Arrow />
          </button>
        </div>

        <div className='call-days' role='group' aria-label={t('contact.call.days')} aria-busy={!slots}>
          {days.map((date) => {
            const key = dayKey(date)
            return (
              <button
                key={key}
                type='button'
                className='call-option'
                aria-label={formatDay(date)}
                aria-pressed={day === key}
                disabled={!slots?.[key]?.length}
                onClick={() => { setDay(key); setAlert(null) }}
              >
                <span className='call-weekday'>{format(date, { weekday: 'short' })}</span>
                <span>{date.getDate()}</span>
              </button>
            )
          })}
        </div>

        {nothingFree && <p className='call-note' role='status'>{t('contact.call.nothingFree')}</p>}

        {slots && day && (
          <>
            <p className='call-note'>{t('contact.call.timeZone', { timeZone: timeZone.replace(/_/g, ' ') })}</p>
            <div className='call-times' role='group' aria-label={t('contact.call.times')}>
              {(slots[day] || []).map((start) => (
                <button
                  key={start}
                  type='button'
                  className='call-option'
                  // Back from the details, the focus returns to the time that was picked
                  ref={(node) => {
                    if (!node || lastTimeRef.current !== start) return
                    lastTimeRef.current = null
                    node.focus()
                  }}
                  onClick={() => { setTime(start); setAlert(null) }}
                >
                  {formatTime(start)}
                </button>
              ))}
            </div>
          </>
        )}
      </>
    )
  }

  function renderDetails() {
    return (
      <form className='call-form' noValidate onSubmit={handleSubmit}>
        <div className='call-summary'>
          <p ref={summaryRef} tabIndex={-1}>
            <strong>{formatDay(time)}{language === 'ja' ? ' ' : ', '}{formatTime(time)}</strong>
            <span className='call-note'>{t('contact.call.timeZone', { timeZone: timeZone.replace(/_/g, ' ') })}</span>
          </p>
          <button type='button' className='call-link' aria-disabled={booking || undefined} onClick={() => !booking && changeTime()}>{t('contact.call.change')}</button>
        </div>

        {Object.entries(FIELDS).map(([field, props]) => {
          const id = `call-${field}`
          const problem = errors[field]
          return (
            <div className='call-field' key={field}>
              <label htmlFor={id}>{t(`contact.call.${field}`)}</label>
              {problem && <p className='call-error' id={`${id}-error`}>{t(`contact.call.errors.${field}.${problem}`)}</p>}
              <input
                {...props}
                id={id}
                name={field}
                ref={fieldRefs[field]}
                value={values[field]}
                onChange={handleChange}
                required
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? `${id}-error` : undefined}
              />
            </div>
          )
        })}

        {/* aria-disabled instead of disabled: a disabled button would drop the focus */}
        <button type='submit' className='call-submit' aria-disabled={booking || undefined}>
          {booking ? t('contact.call.booking') : t('contact.call.submit')}
        </button>
      </form>
    )
  }

  return (
    <section className='call' aria-labelledby='call-title'>
      {booked ? (
        <>
          <h3 id='call-title' ref={bookedRef} tabIndex={-1}>{t('contact.call.booked.title')}</h3>
          <p>{t('contact.call.booked.text', { day: formatDay(booked.start), time: formatTime(booked.start), email: <span className='call-email'>{booked.email}</span> })}</p>
        </>
      ) : (
        <>
          <h3 id='call-title'>{t('contact.call.title')}</h3>
          <p className='call-about'>{t('contact.call.about', { minutes: CALL_MINUTES })}</p>
          {/* Always in the page, so screen readers announce what shows up in it */}
          <div role='alert'>
            {alert && <p className='call-alert'>{t(`contact.call.alerts.${alert}`, { link: calLink })}</p>}
          </div>
          {time ? renderDetails() : renderPicker()}
        </>
      )}
    </section>
  )
}
