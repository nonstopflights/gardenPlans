import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  Pause,
  Play,
  SkipForward,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { MonthStrip } from '@/components/MonthStrip'
import { demoBus, type WalkCue } from '../demo/bus'
import { useGarden } from '../store/useGarden'
import { dayTimes } from '../sun/solar'
import { WALK_YEAR, dateOf, defaultDay, formatTime } from '../walk/time'
import { rememberMonth, storedMonth } from './plan/month'
import {
  HOUR_STEPS,
  MONTH_FULL,
  MONTH_SHORT,
  SEASON_MONTHS,
  altitudeColor,
  compassName,
  formatDuration,
  hourStepIndex,
  moveToMonth,
  noonHeight,
  sunAt,
} from '../walk/sunDisplay'
import {
  STILL_SAMPLES,
  VIEW_NAMES,
  createWalk,
  type TerrainFile,
  type ViewName,
  type Walk as WalkScene,
} from '../walk/scene'

const YEAR = WALK_YEAR
const DEFAULT_LAT = 39.93198
const DEFAULT_LON = -76.28046
/** The garden splat, if any, best first: a compressed or photo-trained one (scripts/scan/align_splat.py)
 *  before the mesh-made test (scripts/scan/splat.py). The server 404s the ones that are missing. */
const SPLAT_URLS = ['/data/scan.ksplat', '/data/scan.ply', '/data/scan.splat']

async function findSplat(): Promise<string | undefined> {
  for (const url of SPLAT_URLS) {
    const ok = await fetch(url, { method: 'HEAD' }).then(r => r.ok, () => false)
    if (ok) return url
  }
  return undefined
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return (await res.json()) as T
}

type Phase = { kind: 'loading'; progress: number } | { kind: 'ready' } | { kind: 'error' }

/** "6a", "12p", "8p". */
function hourLabel(minutes: number): string {
  const h = Math.floor(minutes / 60)
  return `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`
}

/** The 3D walkthrough: drag to look, pick a view or walk, scrub the sun through the season and the day. */
export function Walk() {
  const navigate = useNavigate()
  const site = useGarden(s => s.static?.site)
  const lat = site?.latitude ?? DEFAULT_LAT
  const lon = site?.longitude ?? DEFAULT_LON
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const needleRef = useRef<SVGGElement>(null)
  const walkRef = useRef<WalkScene | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'loading', progress: 0 })
  const [doy, setDoy] = useState(() => {
    // Open on the month last chosen in Plan or here; today's date when that is this month.
    const today = defaultDay(new Date())
    const kept = storedMonth()
    return kept && kept !== dateOf(today)[0] ? moveToMonth(kept, 15) : today
  })
  const [minutes, setMinutes] = useState(10 * 60)
  const [playing, setPlaying] = useState(false)
  const [view, setView] = useState<ViewName>('overview')
  const [still, setStill] = useState<number | null>(null)
  const [month, day] = dateOf(doy)
  useEffect(() => rememberMonth(month), [month])
  const timeRef = useRef({ month, day, minutes })
  timeRef.current = { month, day, minutes }

  useEffect(() => {
    let live = true
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    // ?splat=off shows the plain scan mesh, for comparison.
    const wantSplat = new URLSearchParams(window.location.search).get('splat') !== 'off'
    const splatUrl = wantSplat ? findSplat() : Promise.resolve(undefined)
    Promise.all([getJSON<unknown>('/data/dsm.json'), getJSON<TerrainFile>('/data/terrain.json'), splatUrl]).then(
      ([dsm, terrain, splatUrl]) => {
        if (!live || !canvasRef.current) return
        let walk: WalkScene
        try {
          walk = createWalk(
            canvasRef.current,
            { dsm, terrain, sceneUrl: '/data/scene.json', splatUrl },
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
        } catch {
          // No WebGL (blocked or unsupported): show the error card, not an endless loader.
          setPhase({ kind: 'error' })
          return
        }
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

  // Demo mode drives the same controls a person would. Cues wait until the scan has loaded,
  // since loading resets the camera to the overview.
  const ready0 = phase.kind === 'ready'
  useEffect(() => {
    if (!ready0) return
    function apply(c: WalkCue) {
      const walk = walkRef.current
      if (!walk) return
      if (c.month !== undefined) setDoy(d => moveToMonth(c.month!, dateOf(d)[1]))
      if (c.minutes !== undefined) {
        walk.stop()
        setMinutes(c.minutes)
      }
      if (c.view) {
        setView(c.view)
        walk.setView(c.view, c.flyMs)
      }
      if (c.orbit !== undefined) walk.setAutoRotate(c.orbit)
      if (c.play === true) {
        // Let the new minutes reach the scene before the clock starts from them.
        requestAnimationFrame(() => walkRef.current?.play())
      } else if (c.play === false) walk.stop()
    }
    apply(demoBus.pending())
    return demoBus.subscribe(apply)
  }, [ready0])

  // Noon height for each season month only changes with the site.
  const monthHeights = useMemo(() => SEASON_MONTHS.map(m => noonHeight(m, lat, lon)), [lat, lon])
  const hourHeights = useMemo(() => HOUR_STEPS.map(t => sunAt(month, day, t, lat, lon).alt), [month, day, lat, lon])
  const today = useMemo(() => dayTimes(YEAR, month, day, lat, lon), [month, day, lat, lon])
  const sun = sunAt(month, day, minutes, lat, lon)
  const todayNoon = sunAt(month, day, today.noon * 60, lat, lon).alt
  const sunUp = sun.alt > 0
  const sunPhrase = sunUp ? `sun ${sun.alt.toFixed(0)}° high in the ${compassName(sun.az)}` : 'sun below the horizon'

  const stepIdx = hourStepIndex(minutes)
  const ready = phase.kind === 'ready'

  function chooseView(k: ViewName) {
    setView(k)
    walkRef.current?.setView(k)
  }

  function chooseMonth(m: number) {
    setDoy(moveToMonth(m, day))
  }

  function chooseTime(t: number) {
    walkRef.current?.stop()
    setMinutes(t)
  }

  function nextStep() {
    const next = HOUR_STEPS.find(t => t > minutes) ?? HOUR_STEPS[0]
    chooseTime(next)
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
      a.download = `garden-${MONTH_SHORT[t.month - 1].toLowerCase()}-${t.day}-${formatTime(t.minutes).replace(/[^0-9a-z]+/gi, '')}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }, 'image/png')
  }

  const pct = phase.kind === 'loading' ? Math.round(phase.progress * 100) : 100
  const glass = 'bg-glass shadow-sm backdrop-blur-md'

  return (
    <div className="grid items-start gap-4 min-[1100px]:grid-cols-[minmax(0,1fr)_280px]">
      <div className="grid min-w-0 gap-4">
        <section
          className="walk-stage rounded-2xl border border-solid border-border shadow-xs"
          aria-label="3D view of the garden"
        >
          <canvas
            ref={canvasRef}
            className="walk-canvas"
            aria-label="Garden scan. Drag to look around; tap a bed to open it."
          />
          <div ref={labelsRef} className="walk-labels" />

          <div
            className={cn(
              'absolute top-3 left-3 flex max-w-[calc(100%-76px)] flex-wrap gap-0.5 rounded-lg p-[3px]',
              glass,
            )}
            role="group"
            aria-label="Viewpoint"
            data-walk-ui
          >
            {(Object.keys(VIEW_NAMES) as ViewName[]).map(k => (
              <button
                key={k}
                type="button"
                aria-pressed={view === k}
                onClick={() => chooseView(k)}
                className={cn(
                  'inline-flex h-8 max-md:h-[44px] cursor-pointer items-center rounded-md border-0 bg-transparent px-3 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  view === k && 'bg-card text-foreground shadow-sm',
                )}
              >
                {VIEW_NAMES[k]}
              </button>
            ))}
          </div>

          <div
            className={cn('absolute top-3 right-3 grid size-12 place-items-center rounded-full text-foreground', glass)}
            aria-hidden="true"
            data-walk-ui
          >
            <svg viewBox="-15 -15 30 30" className="size-10">
              <g ref={needleRef}>
                <path d="M0,-12 L4,2 L0,0 L-4,2 Z" fill="var(--danger)" />
                <text y="12.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="currentColor">
                  S
                </text>
              </g>
            </svg>
          </div>

          <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[calc(100%-24px)] flex-col items-start gap-2">
            {view === 'walk' && (
              <div
                className={cn('pointer-events-auto grid grid-cols-3 gap-1 rounded-xl p-1', glass)}
                role="group"
                aria-label="Move"
                data-walk-ui
              >
                <PadButton className="col-start-2" label="Step forward" onClick={() => walkRef.current?.step(1, 0)}>
                  <ArrowUp />
                </PadButton>
                <PadButton
                  className="col-start-1 row-start-2"
                  label="Step left"
                  onClick={() => walkRef.current?.step(0, -1)}
                >
                  <ArrowLeft />
                </PadButton>
                <PadButton
                  className="col-start-3 row-start-2"
                  label="Step right"
                  onClick={() => walkRef.current?.step(0, 1)}
                >
                  <ArrowRight />
                </PadButton>
                <PadButton
                  className="col-start-2 row-start-3"
                  label="Step back"
                  onClick={() => walkRef.current?.step(-1, 0)}
                >
                  <ArrowDown />
                </PadButton>
              </div>
            )}
            <p
              className={cn('m-0 rounded-full px-3 py-1.5 text-[13px] text-muted-foreground', glass)}
              aria-live="polite"
              data-walk-ui
            >
              <b className="font-semibold text-foreground">
                {MONTH_SHORT[month - 1]} {day} · {formatTime(minutes)}
              </b>{' '}
              · {sunPhrase}
            </p>
          </div>

          {ready && (
            <div className="absolute right-3 bottom-3 flex flex-col items-end gap-2" data-walk-ui>
              {still === null ? (
                <Button size="sm" variant="outline" className={cn(glass, 'max-md:h-[44px]')} aria-pressed={false} onClick={toggleStill}>
                  Render view
                </Button>
              ) : (
                <div className={cn('flex flex-col gap-2 rounded-xl p-3', glass, 'w-64')}>
                  {still >= STILL_SAMPLES ? (
                    <Badge variant="success" aria-live="polite">
                      Still ready
                    </Badge>
                  ) : (
                    <>
                      <div className="flex items-baseline justify-between text-xs" aria-live="polite">
                        <span className="font-semibold text-foreground">Rendering still</span>
                        <span className="text-muted-foreground tabular-nums">
                          {still} / {STILL_SAMPLES}
                        </span>
                      </div>
                      <Progress value={(still / STILL_SAMPLES) * 100} aria-label="Rendering still" />
                    </>
                  )}
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="flex-1" aria-pressed={true} onClick={toggleStill}>
                      Back to live
                    </Button>
                    <Button size="sm" className="flex-1" onClick={saveStill} disabled={still < 1}>
                      <Download />
                      Save image
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {phase.kind === 'loading' && (
            <div className="absolute inset-0 grid place-items-center">
              <div className={cn('grid w-64 gap-2 rounded-xl p-4', glass)}>
                <p className="m-0 text-sm font-medium">Loading the scan · {pct}%</p>
                <Progress value={pct} aria-label="Loading the scan" />
              </div>
            </div>
          )}
          {phase.kind === 'error' && (
            <div className="absolute inset-0 grid place-items-center" role="alert">
              <p className={cn('m-0 max-w-xs rounded-xl p-4 text-sm', glass)}>
                The scan could not load. Reload the page to try again.
              </p>
            </div>
          )}
        </section>

        <Card className="gap-3 py-4" aria-label="Sun">
          <CardContent className="grid gap-3 px-4">
            <MonthStrip
              compact
              month={month}
              onMonth={chooseMonth}
              cell={m => {
                const alt = monthHeights[SEASON_MONTHS.indexOf(m)] ?? 0
                return {
                  swatch: altitudeColor(alt),
                  value: alt > 0 ? `${alt.toFixed(0)}°` : 'down',
                  label: `${MONTH_FULL[m - 1]}, sun ${alt.toFixed(0)}° at noon`,
                }
              }}
            />

            <ScrubRow label="Time">
              <div className="flex gap-1">
                <Button
                  size="icon-sm"
                  className="max-md:size-[44px]"
                  aria-label={playing ? 'Pause' : 'Play day'}
                  aria-pressed={playing}
                  onClick={togglePlay}
                  disabled={!ready}
                >
                  {playing ? <Pause /> : <Play />}
                </Button>
                <Button size="icon-sm" variant="outline" className="max-md:size-[44px]" aria-label="Next two hours" onClick={nextStep}>
                  <SkipForward />
                </Button>
              </div>
              <Segments label="Time of day">
                {HOUR_STEPS.map((t, i) => (
                  <Segment
                    key={t}
                    active={i === stepIdx}
                    onClick={() => chooseTime(t)}
                    aria-label={`${formatTime(t)}, ${hourHeights[i] > 0 ? `sun ${hourHeights[i].toFixed(0)}° high` : 'sun down'}`}
                    top={hourLabel(t)}
                    alt={hourHeights[i]}
                  />
                ))}
              </Segments>
            </ScrubRow>
          </CardContent>
        </Card>
      </div>

      <aside className="grid gap-4 min-[1100px]:sticky min-[1100px]:top-4" aria-label="Sun details">
        <Card>
          <CardHeader>
            <CardTitle>Sun right now</CardTitle>
            <CardDescription>
              {MONTH_FULL[month - 1]} {day}, {formatTime(minutes)}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-semibold tracking-tight tabular-nums">
                {sunUp ? `${sun.alt.toFixed(0)}°` : '—'}
              </span>
              <span className="text-sm text-muted-foreground">
                {sunUp ? `high, ${compassName(sun.az)}` : 'below the horizon'}
              </span>
            </div>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <Stat term="Sunrise" value={formatTime(today.sunrise * 60)} />
              <Stat term="Sunset" value={formatTime(today.sunset * 60)} />
              <Stat term="Daylight" value={formatDuration(today.sunset - today.sunrise)} />
              <Stat term="Noon height" value={`${todayNoon.toFixed(0)}°`} />
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Viewpoint</CardTitle>
            <CardDescription>
              {VIEW_NAMES[view]}. {view === 'walk' ? 'Use the arrows or drag to look around. ' : ''}
              Click a bed in the scene to open it in Plan and sun.
            </CardDescription>
          </CardHeader>
        </Card>
      </aside>
    </div>
  )
}

function PadButton({
  className,
  label,
  onClick,
  children,
}: {
  className?: string
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button size="icon-sm" variant="outline" className={cn('size-9 max-md:size-[44px]', className)} aria-label={label} onClick={onClick}>
      {children}
    </Button>
  )
}

function ScrubRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 max-md:grid-cols-1 max-md:gap-2">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}

function Segments({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-4 gap-1 sm:grid-cols-8" role="group" aria-label={label}>
      {children}
    </div>
  )
}

function Segment({
  active,
  top,
  alt,
  onClick,
  ...rest
}: { active: boolean; top: string; alt: number; onClick: () => void } & Omit<ComponentProps<'button'>, 'onClick'>) {
  const up = alt > 0
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'grid min-h-11 cursor-pointer gap-1 rounded-md border border-solid border-border bg-card px-1.5 pt-1.5 pb-1 text-left outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50',
        active && 'border-primary bg-accent ring-1 ring-primary hover:bg-accent',
      )}
      {...rest}
    >
      <span className={cn('text-xs font-medium', active ? 'text-accent-foreground' : 'text-foreground')}>{top}</span>
      <span className="h-1.5 rounded-full" style={{ background: altitudeColor(alt) }} aria-hidden="true" />
      <span className="text-[11px] text-muted-foreground tabular-nums">{up ? `${alt.toFixed(0)}°` : 'down'}</span>
    </button>
  )
}

function Stat({ term, value }: { term: string; value: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="m-0 text-right font-medium tabular-nums">{value}</dd>
    </>
  )
}
