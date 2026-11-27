import { useEffect, useRef, useState, type RefObject } from 'react'
import { paintGround, type Ground } from '../../sun/ground'

interface Frame {
  u0: number
  v0: number
  uSpan: number
  vSpan: number
}

/**
 * Paints a computed ground layer (see useGround) filling its parent. `ground` is the
 * element the beds are laid out in (u from -13.9, v from -10.2, see project()), which
 * fixes the scale. Fades in once there is something to draw.
 */
export function SunGround(props: {
  values: Ground | null
  ground: RefObject<HTMLElement | null>
  /** Width of `ground` in metres. */
  across: number
}) {
  const { values, ground: groundEl, across } = props
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState<{ w: number; h: number; frame: Frame } | null>(null)

  useEffect(() => {
    const el = canvas.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const box = el.getBoundingClientRect()
      const g = groundEl.current?.getBoundingClientRect()
      if (!g || !g.width || !box.width) return
      const m = across / g.width // metres per CSS pixel
      const frame = {
        u0: -13.9 - (g.left - box.left) * m,
        v0: -10.2 + (g.top - box.top) * m,
        uSpan: box.width * m,
        vSpan: box.height * m,
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      setSize({ w: Math.round(box.width * dpr), h: Math.round(box.height * dpr), frame })
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [groundEl, across])

  useEffect(() => {
    const el = canvas.current
    if (!el || !values || !size) return
    el.width = size.w
    el.height = size.h
    const ctx = el.getContext('2d')
    if (!ctx) return
    ctx.putImageData(new ImageData(paintGround(values, size.w, size.h, size.frame), size.w, size.h), 0, 0)
  }, [values, size])

  return <canvas ref={canvas} className={`sun-ground${values ? ' ready' : ''}`} aria-hidden="true" />
}
