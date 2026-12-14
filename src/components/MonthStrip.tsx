import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { MONTHS, monthName } from '@/screens/plan/month'

export interface MonthCell {
  /** Colour of the bar under the month name. */
  swatch: string
  /** The month's figure, e.g. "6.2 h" or "48°". */
  value: string
  /** What a screen reader hears for the month, e.g. "March, 6.2 hours". */
  label: string
}

const FIRST = MONTHS[0]
const LAST = MONTHS[MONTHS.length - 1]

/**
 * The one month control for Plan and the walkthrough: step, optionally play, and the eight season
 * months as equal buttons. Each screen supplies the figure it cares about; the shape and behaviour
 * stay the same so moving between screens never means relearning the control.
 */
export function MonthStrip(props: {
  month: number
  onMonth: (m: number) => void
  cell: (m: number) => MonthCell
  /** Show a play button that loops March to October. */
  playable?: boolean
  /** Smaller step buttons, to line up with other compact rows (the walkthrough's time row). */
  compact?: boolean
  className?: string
}) {
  const { month, onMonth, cell, playable = false, compact = false, className } = props
  const size = compact ? 'icon-sm' : 'icon'
  const [playing, setPlaying] = useState(false)
  // The interval reads the latest month and callback without restarting on every tick.
  const latest = useRef({ month, onMonth })
  useEffect(() => {
    latest.current = { month, onMonth }
  })
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => {
      const { month: m, onMonth: go } = latest.current
      go(m >= LAST ? FIRST : m + 1)
    }, 1100)
    return () => clearInterval(t)
  }, [playing])

  return (
    <div className={cn('grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 max-md:grid-cols-1 max-md:gap-2', className)}>
      <div className="flex gap-1">
        <Button
          size={size}
          className="max-md:size-[44px]"
          variant="outline"
          aria-label="Previous month"
          onClick={() => onMonth(month - 1)}
          disabled={month <= FIRST}
        >
          <ChevronLeft />
        </Button>
        {playable && (
          <Button
            size={size}
          className="max-md:size-[44px]"
            aria-label={playing ? 'Pause' : 'Play through the months'}
            aria-pressed={playing}
            onClick={() => setPlaying(p => !p)}
          >
            {playing ? <Pause /> : <Play />}
          </Button>
        )}
        <Button
          size={size}
          className="max-md:size-[44px]"
          variant="outline"
          aria-label="Next month"
          onClick={() => onMonth(month + 1)}
          disabled={month >= LAST}
        >
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-1 sm:grid-cols-8" role="group" aria-label="Month">
        {MONTHS.map(m => {
          const c = cell(m)
          const active = m === month
          return (
            <button
              key={m}
              type="button"
              data-month={m}
              aria-pressed={active}
              aria-label={c.label}
              onClick={() => onMonth(m)}
              className={cn(
                'grid min-h-11 cursor-pointer gap-1 rounded-md border border-solid border-border bg-card px-1.5 pt-1.5 pb-1 text-left outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50',
                active && 'border-primary bg-accent ring-1 ring-primary hover:bg-accent',
              )}
            >
              <span className={cn('text-xs font-medium', active ? 'text-accent-foreground' : 'text-foreground')}>
                {monthName(m, 'short')}
              </span>
              <span className="h-1.5 rounded-full" style={{ background: c.swatch }} aria-hidden="true" />
              <span className="text-[11px] text-muted-foreground tabular-nums">{c.value}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
