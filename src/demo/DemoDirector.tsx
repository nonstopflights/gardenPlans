import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { makeFocus } from '../screens/plan/focus'
import { useGarden } from '../store/useGarden'
import { demoBus } from './bus'
import { CHAPTERS, type Stage } from './script'

/** Ask the director to start (the menu's "Present demo"). */
export const START_DEMO = 'garden:start-demo'

class Moved extends Error {}

const NON_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'])
function typing(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && !NON_TEXT.has(el.type)
}

/**
 * Presenter mode: a scripted tour through the live Walkthrough and Plan › Sun.
 * Start with ?demo in the URL or Menu › Present demo.
 * Keys: Space / → / PageDown next, ← / PageUp back, A autoplay, H hide captions, Esc end.
 * Clickers send PageUp / PageDown, so a slide remote works.
 */
export function DemoDirector() {
  const navigate = useNavigate()
  const location = useLocation()
  const [active, setActive] = useState(() => new URLSearchParams(location.search).has('demo'))
  const [index, setIndex] = useState(0)
  const [autoplay, setAutoplay] = useState(() => new URLSearchParams(location.search).get('demo') === 'auto')
  const [hidden, setHidden] = useState(false)
  // Per chapter: 'moving' while its script runs, then 'holding' (autoplay counts down here).
  const [step, setStep] = useState<'moving' | 'holding'>('moving')

  const data = useGarden(s => s.static)
  const planting = useGarden(s => s.planting)
  const seeds = useGarden(s => s.seeds)
  // Show off a bed with something planned in June, the sunniest of those.
  const bed = useMemo(() => {
    if (!data) return 'A4'
    const focus = makeFocus(data, planting, seeds)
    const score = (b: string) => (focus.items(b, 6).length > 0 ? 100 : 0) + focus.hours(b, 6)
    return [...data.beds.map(b => b.id)].sort((a, b) => score(b) - score(a))[0] ?? 'A4'
  }, [data, planting, seeds])

  const navRef = useRef(navigate)
  navRef.current = navigate
  const pathRef = useRef(location.pathname + location.search)
  pathRef.current = location.pathname + location.search

  const total = CHAPTERS.length
  const next = useCallback(() => setIndex(i => Math.min(total - 1, i + 1)), [total])
  const prev = useCallback(() => setIndex(i => Math.max(0, i - 1)), [])
  const end = useCallback(() => {
    setActive(false)
    demoBus.cue({ orbit: 0, play: false })
    demoBus.reset()
  }, [])

  useEffect(() => {
    function start() {
      setIndex(0)
      setActive(true)
    }
    window.addEventListener(START_DEMO, start)
    return () => window.removeEventListener(START_DEMO, start)
  }, [])

  // Run the chapter. Moving to another one aborts it, so repeated presses settle on the latest.
  useEffect(() => {
    if (!active) return
    const ctrl = new AbortController()
    const chapter = CHAPTERS[index]
    const stage: Stage = {
      bed,
      go(path) {
        if (ctrl.signal.aborted) return
        // Month steps replace the history entry; screen changes push one, so Back still works after.
        const samePage = path.split('?')[0] === pathRef.current.split('?')[0]
        if (path !== pathRef.current) navRef.current(path, { replace: samePage })
      },
      walk(cue) {
        if (!ctrl.signal.aborted) demoBus.cue(cue)
      },
      show(selector) {
        if (ctrl.signal.aborted) return
        const el = document.querySelector(selector)
        if (!el) return
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
        el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
      },
      wait(ms) {
        return new Promise((resolve, reject) => {
          if (ctrl.signal.aborted) return reject(new Moved())
          const t = setTimeout(resolve, ms)
          ctrl.signal.addEventListener('abort', () => {
            clearTimeout(t)
            reject(new Moved())
          })
        })
      },
    }
    setStep('moving')
    window.scrollTo({ top: 0 })
    chapter.run(stage).then(
      () => {
        if (!ctrl.signal.aborted) setStep('holding')
      },
      e => {
        if (!(e instanceof Moved)) throw e
      },
    )
    return () => ctrl.abort()
  }, [active, index, bed])

  // The caption takes the top bar's place, so nothing on screen sits under it.
  useEffect(() => {
    if (!active) return
    document.documentElement.classList.add('demo-on')
    return () => document.documentElement.classList.remove('demo-on')
  }, [active])

  // Autoplay: once a chapter has finished moving, wait its hold, then go on.
  useEffect(() => {
    if (!active || !autoplay || step !== 'holding' || index >= total - 1) return
    const t = setTimeout(next, CHAPTERS[index].hold)
    return () => clearTimeout(t)
  }, [active, autoplay, step, index, total, next])

  // Presenter keys win over the screens' own (← → also step the month scrubber).
  useEffect(() => {
    if (!active) return
    function key(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return
      const k = e.key
      let handled = true
      if (k === ' ' || k === 'ArrowRight' || k === 'PageDown') next()
      else if (k === 'ArrowLeft' || k === 'PageUp') prev()
      else if (k === 'Escape') end()
      else if (k === 'a' || k === 'A') setAutoplay(a => !a)
      else if (k === 'h' || k === 'H') setHidden(h => !h)
      else handled = false
      if (handled) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    window.addEventListener('keydown', key, { capture: true })
    return () => window.removeEventListener('keydown', key, { capture: true })
  }, [active, next, prev, end])

  if (!active) return null
  const chapter = CHAPTERS[index]
  const counting = autoplay && step === 'holding' && index < total - 1

  return (
    <div className="demo" data-chapter={chapter.id}>
      {chapter.card && !hidden && (
        <div className="demo-card" key={`card-${index}`} role="presentation">
          <div className="demo-card-inner">
            <p className="demo-kicker">{chapter.kicker}</p>
            <h2 className="demo-card-title">{chapter.title}</h2>
            {chapter.line && <p className="demo-card-line">{chapter.line}</p>}
            {index === 0 && <p className="demo-hint">Press space to begin</p>}
          </div>
        </div>
      )}

      <div className="demo-band">
        {!chapter.card && !hidden && (
          <div className="demo-caption" key={`cap-${index}`} aria-live="polite">
            <p className="demo-kicker">
              {chapter.kicker}{' '}
              <span className="demo-count">
                {index + 1} / {total}
              </span>
            </p>
            <p className="demo-title">{chapter.title}</p>
            {chapter.line && <p className="demo-line">{chapter.line}</p>}
            {counting && (
              <span
                className="demo-timer"
                key={`t-${index}`}
                style={{ animationDuration: `${chapter.hold}ms` }}
                aria-hidden="true"
              />
            )}
          </div>
        )}
        <div className="demo-controls" role="toolbar" aria-label="Demo">
          <button
            type="button"
            className="demo-btn"
            onClick={prev}
            disabled={index === 0}
            aria-label="Previous chapter"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <ol className="demo-dots" aria-label="Chapters">
            {CHAPTERS.map((c, i) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-label={`${i + 1}. ${c.title}`}
                  aria-current={i === index ? 'step' : undefined}
                  className={i < index ? 'done' : undefined}
                  onClick={() => setIndex(i)}
                />
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="demo-btn"
            onClick={next}
            disabled={index === total - 1}
            aria-label="Next chapter"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
          <button
            type="button"
            className="demo-btn demo-auto"
            aria-pressed={autoplay}
            onClick={() => setAutoplay(a => !a)}
            title="Autoplay (A)"
          >
            Auto
          </button>
          <button type="button" className="demo-btn" onClick={end} aria-label="End demo" title="End (Esc)">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
