import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useGarden } from '../store/useGarden'
import { localToUtcMs, solarPosition } from '../sun/solar'
import { DAYS_IN_YEAR, WALK_YEAR, dateOf, defaultDay, formatTime } from '../walk/time'
import { DAY_END, DAY_START, STILL_SAMPLES, VIEW_NAMES, createWalk, type TerrainFile, type ViewName, type Walk as WalkScene } from '../walk/scene'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const YEAR = WALK_YEAR

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']

function sunText(m: number, d: number, minutes: number, lat: number, lon: number): string {
  const s = solarPosition(localToUtcMs(YEAR, m, d, minutes / 60), lat, lon)
  if (s.alt <= 0) return 'sun below the horizon'
  return `sun ${s.alt.toFixed(0)}° high in the ${COMPASS[Math.round(s.az / 45) % 8]}`
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return (await res.json()) as T
}

type Phase = { kind: 'loading'; progress: number } | { kind: 'ready' } | { kind: 'error' }

/** The 3D walkthrough: drag to look, pick a view or walk, move the sun with the date and time. */
export function Walk() {
  const navigate = useNavigate()
  const site = useGarden(s => s.static?.site)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const needleRef = useRef<SVGGElement>(null)
  const walkRef = useRef<WalkScene | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'loading', progress: 0 })
  const [doy, setDoy] = useState(() => defaultDay(new Date()))
  const [minutes, setMinutes] = useState(10 * 60)
  const [playing, setPlaying] = useState(false)
  const [view, setView] = useState<ViewName>('overview')
  const [still, setStill] = useState<number | null>(null)
  const [month, day] = dateOf(doy)
  const timeRef = useRef({ month, day, minutes })
  timeRef.current = { month, day, minutes }

  useEffect(() => {
    let live = true
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    Promise.all([getJSON<unknown>('/data/dsm.json'), getJSON<TerrainFile>('/data/terrain.json')]).then(
      ([dsm, terrain]) => {
        if (!live || !canvasRef.current) return
        const walk = createWalk(
          canvasRef.current,
          { dsm, terrain, sceneUrl: '/data/scene.json' },
          {
            onBedClick: id => navigate(`/?bed=${encodeURIComponent(id)}`),
            labels: labelsRef.current ?? undefined,
            needle: needleRef.current ?? undefined,
            onProgress: f => setPhase({ kind: 'loading', progress: f }),
            onLoaded: () => setPhase({ kind: 'ready' }),
            onError: () => setPhase({ kind: 'error' }),
            onTime: m => setMinutes(m),
            onPlayingChange: p => setPlaying(p),
            onStill: n => setStill(n === null ? null : Math.floor(n)),
            reducedMotion,
          },
        )
        const t = timeRef.current
        walk.setTime(YEAR, t.month, t.day, t.minutes)
        walkRef.current = walk
      },
      () => {
        if (live) setPhase({ kind: 'error' })
      },
    )
    return () => {
      live = false
      walkRef.current?.dispose()
      walkRef.current = null
    }
  }, [navigate])

  useEffect(() => {
    walkRef.current?.setTime(YEAR, month, day, minutes)
  }, [month, day, minutes])

  function chooseView(k: ViewName) {
    setView(k)
    walkRef.current?.setView(k)
  }

  function togglePlay() {
    const walk = walkRef.current
    if (!walk) return
    if (playing) walk.stop()
    else walk.play()
  }

  function toggleStill() {
    const walk = walkRef.current
    if (!walk) return
    if (still === null) walk.renderStill()
    else walk.stopStill()
  }

  function saveStill() {
    const canvas = canvasRef.current
    if (!canvas) return
    const t = timeRef.current
    canvas.toBlob(blob => {
      if (!blob) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `garden-${MONTHS[t.month - 1].toLowerCase()}-${t.day}-${formatTime(t.minutes).replace(/[^0-9a-z]+/gi, '')}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }, 'image/png')
  }

  const pct = phase.kind === 'loading' ? Math.round(phase.progress * 100) : 100

  return (
    <div className="walk">
      <section className="walk-stage card" aria-label="3D view of the garden">
        <canvas ref={canvasRef} className="walk-canvas" aria-label="Garden scan. Drag to look around; tap a bed to open it." />
        <div ref={labelsRef} className="walk-labels" />
        <div className="walk-views segmented" role="group" aria-label="Viewpoint">
          {(Object.keys(VIEW_NAMES) as ViewName[]).map(k => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => chooseView(k)}>
              {VIEW_NAMES[k]}
            </button>
          ))}
        </div>
        <div className="walk-compass" aria-hidden="true">
          <svg viewBox="-15 -15 30 30">
            <g ref={needleRef}>
              <path d="M0,-12 L4,2 L0,0 L-4,2 Z" fill="currentColor" />
              <text y="11" textAnchor="middle" fontSize="7">
                S
              </text>
            </g>
          </svg>
        </div>
        {view === 'walk' && (
          <div className="walk-pad" role="group" aria-label="Move">
            <button type="button" className="up" aria-label="Step forward" onClick={() => walkRef.current?.step(1, 0)}>
              <Arrow rotate={0} />
            </button>
            <button type="button" className="left" aria-label="Step left" onClick={() => walkRef.current?.step(0, -1)}>
              <Arrow rotate={-90} />
            </button>
            <button type="button" className="right" aria-label="Step right" onClick={() => walkRef.current?.step(0, 1)}>
              <Arrow rotate={90} />
            </button>
            <button type="button" className="down" aria-label="Step back" onClick={() => walkRef.current?.step(-1, 0)}>
              <Arrow rotate={180} />
            </button>
          </div>
        )}
        {phase.kind === 'ready' && (
          <div className="walk-still">
            <button type="button" className="walk-still-go" aria-pressed={still !== null} onClick={toggleStill}>
              {still === null ? 'Render view' : 'Back to live'}
            </button>
            {still !== null && (
              <>
                <span className="walk-still-status" aria-live="polite">
                  {still >= STILL_SAMPLES ? 'Done' : `Rendering · ${still} / ${STILL_SAMPLES}`}
                </span>
                <button type="button" onClick={saveStill} disabled={still < 1}>
                  Save image
                </button>
              </>
            )}
          </div>
        )}
        {phase.kind === 'loading' && (
          <div className="walk-load">
            <p>Loading the scan · {pct}%</p>
            <div className="walk-progress" role="progressbar" aria-label="Loading the scan" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <i style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}
        {phase.kind === 'error' && (
          <div className="walk-load" role="alert">
            <p>The scan could not load. Reload the page to try again.</p>
          </div>
        )}
      </section>

      <section className="walk-controls card pad" aria-label="Sun">
        <button
          type="button"
          className="icon-button walk-play"
          aria-label={playing ? 'Pause' : 'Play day'}
          aria-pressed={playing}
          onClick={togglePlay}
          disabled={phase.kind !== 'ready'}
        >
          {playing ? (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
            </svg>
          )}
        </button>
        <div className="walk-sliders">
          <label className="walk-slider">
            <span>Date</span>
            <input
              type="range"
              min={1}
              max={DAYS_IN_YEAR}
              step={1}
              value={doy}
              aria-valuetext={`${MONTHS[month - 1]} ${day}`}
              onChange={e => setDoy(Number(e.target.value))}
            />
          </label>
          <label className="walk-slider">
            <span>Time of day</span>
            <input
              type="range"
              min={DAY_START}
              max={DAY_END}
              step={5}
              value={minutes}
              aria-valuetext={formatTime(minutes)}
              onChange={e => {
                walkRef.current?.stop()
                setMinutes(Number(e.target.value))
              }}
            />
          </label>
          <p className="walk-readout" aria-live="polite">
            <b>
              {MONTHS[month - 1]} {day}
            </b>{' '}
            · <b>{formatTime(minutes)}</b> · {sunText(month, day, minutes, site?.latitude ?? 39.93198, site?.longitude ?? -76.28046)}
          </p>
        </div>
      </section>
    </div>
  )
}

function Arrow({ rotate }: { rotate: number }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" style={{ transform: `rotate(${rotate}deg)` }}>
      <path d="M8 3l5 6H3z" fill="currentColor" />
    </svg>
  )
}
