import type { WalkCue } from './bus'

/** What a chapter can do while it plays. Every wait throws when the presenter moves on. */
export interface Stage {
  go(path: string): void
  walk(cue: WalkCue): void
  wait(ms: number): Promise<void>
  /** Scroll the element matching the selector up under the caption. */
  show(selector: string): void
  /** The bed the demo shows up close: one with a plan and good summer sun. */
  bed: string
}

export interface Chapter {
  id: string
  /** Small label above the title. */
  kicker: string
  title: string
  line?: string
  /** A full-screen title card instead of a caption. */
  card?: boolean
  /** With autoplay on, how long to stay once the chapter's own moves have finished. */
  hold: number
  run(s: Stage): Promise<void>
}

const SEASON = [3, 4, 5, 6, 7, 8, 9, 10]

export const CHAPTERS: Chapter[] = [
  {
    id: 'intro',
    kicker: 'Garden 2027',
    title: 'Planting by the sun',
    line: 'A scan of the real yard, and where the light lands on every bed, all season.',
    card: true,
    hold: 3500,
    async run(s) {
      s.go('/walk')
      s.walk({ view: 'overview', orbit: 2, month: 6, minutes: 10 * 60, play: false })
    },
  },
  {
    id: 'scan',
    kicker: 'Walkthrough',
    title: 'The yard, in 3D',
    line: 'Built from a scan of the real garden: house, shed, trees and every bed.',
    hold: 5000,
    async run(s) {
      s.go('/walk')
      s.walk({ view: 'overview', flyMs: 1400, orbit: 4, month: 6, minutes: 10 * 60, play: false })
    },
  },
  {
    id: 'day',
    kicker: 'Walkthrough',
    title: 'One June day, sunrise to sunset',
    line: 'The sun sits where it really will over this address, so the shadows are true.',
    hold: 1500,
    async run(s) {
      s.go('/walk')
      s.walk({ orbit: 0, view: 'house', flyMs: 2400, month: 6, minutes: 5 * 60 + 30 })
      await s.wait(1200)
      // The demo drives the clock itself, by wall time, so the day takes 9 s on any machine.
      const from = 5 * 60 + 30
      const to = 20 * 60 + 45
      const ms = 9000
      const start = performance.now()
      for (;;) {
        await s.wait(60)
        const f = Math.min(1, (performance.now() - start) / ms)
        s.walk({ minutes: Math.round(from + (to - from) * f) })
        if (f >= 1) break
      }
    },
  },
  {
    id: 'season',
    kicker: 'Walkthrough',
    title: 'Same 4 PM, March to October',
    line: 'Watch the shade from the trees grow and shrink across the season.',
    hold: 1500,
    async run(s) {
      s.go('/walk')
      s.walk({ play: false, view: 'overview', flyMs: 2000, orbit: 1.5, minutes: 16 * 60, month: 3 })
      await s.wait(1600)
      for (const m of SEASON.slice(1)) {
        await s.wait(1300)
        s.walk({ month: m })
      }
    },
  },
  {
    id: 'walk',
    kicker: 'Walkthrough',
    title: 'Stand on the path',
    line: 'Eye level, between the beds. Click any bed to open its plan.',
    hold: 4000,
    async run(s) {
      s.go('/walk')
      s.walk({ orbit: 0, play: false, month: 6, minutes: 11 * 60, view: 'walk', flyMs: 2200 })
    },
  },
  {
    id: 'months',
    kicker: 'Plan › Sun',
    title: 'Every bed, month by month',
    line: 'Each tile is a bed, coloured by hours of direct sun a day.',
    hold: 1500,
    async run(s) {
      s.walk({ orbit: 0 })
      s.go('/?month=3')
      await s.wait(1400)
      for (const m of SEASON.slice(1)) {
        await s.wait(1100)
        s.go(`/?month=${m}`)
      }
    },
  },
  {
    id: 'bed',
    kicker: 'Plan › Sun',
    title: 'Open a bed',
    line: 'What is planned there, whether it gets the sun it needs, and what else would fit.',
    hold: 5000,
    async run(s) {
      s.go('/?month=6')
      await s.wait(700)
      s.go(`/?month=6&bed=${s.bed}`)
    },
  },
  {
    id: 'map',
    kicker: 'Plan › Sun',
    title: 'Light on the ground',
    line: 'Worked out every half metre, for a clear day or the real recorded weather.',
    hold: 2000,
    async run(s) {
      s.go(`/?view=map&month=5&bed=${s.bed}`)
      await s.wait(2600)
      s.go(`/?view=map&month=5&bed=${s.bed}&light=clear`)
      await s.wait(3200)
    },
  },
  {
    id: 'planner',
    kicker: 'Plan › Sun',
    title: 'Plan the bed',
    line: 'Pick crops for the spot you have, not the spot you wish you had.',
    hold: 5000,
    async run(s) {
      s.go(`/?view=planner&month=5&bed=${s.bed}`)
      await s.wait(1600)
      s.show('.planner-main')
    },
  },
  {
    id: 'outro',
    kicker: 'Garden 2027',
    title: 'Questions?',
    line: 'Everything you saw is the live app. Ask me to show any bed, any month.',
    card: true,
    hold: 0,
    async run(s) {
      s.go('/walk')
      s.walk({ view: 'overview', flyMs: 1600, orbit: 2, month: 6, minutes: 17 * 60, play: false })
    },
  },
]
