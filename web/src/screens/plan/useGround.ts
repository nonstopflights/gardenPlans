import { useEffect, useState } from 'react'
import { canComputeGround, monthGround, type Ground, type Light } from '../../sun/ground'

export type GroundStatus =
  | { state: 'off' | 'computing' | 'unavailable' }
  | { state: 'ready'; ground: Ground }
  | { state: 'error'; message: string }

/**
 * The ground layer for a month and light mode, computed in the browser. 'unavailable'
 * means this browser can't run it at all (no WebGL2 or float textures); 'error' is a
 * failure worth retrying, such as the weather archive being unreachable.
 */
export function useGround(month: number, light: Light, enabled: boolean): GroundStatus {
  const [status, setStatus] = useState<GroundStatus>(() =>
    canComputeGround() ? { state: enabled ? 'computing' : 'off' } : { state: 'unavailable' },
  )

  useEffect(() => {
    if (!canComputeGround()) return
    if (!enabled) {
      setStatus({ state: 'off' })
      return
    }
    let live = true
    setStatus({ state: 'computing' })
    monthGround(new Date().getFullYear(), month, light).then(
      ground => live && setStatus({ state: 'ready', ground }),
      (e: unknown) => {
        if (!live || (e instanceof DOMException && e.name === 'AbortError')) return
        console.warn('Sun on the ground is unavailable:', e)
        const message = e instanceof Error ? e.message : String(e)
        setStatus(/float|WebGL/i.test(message) ? { state: 'unavailable' } : { state: 'error', message })
      },
    )
    return () => {
      live = false
    }
  }, [month, light, enabled])

  return status
}
