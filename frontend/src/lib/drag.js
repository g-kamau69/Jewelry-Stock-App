import { useEffect } from 'react'
import { buzz } from './native.js'

const FAR = 110 // pixels
const FAST = 0.5 // pixels in a millisecond

/** Lets a finger pull the panel down. Past a point, or with a quick flick, it
 *  closes. Otherwise it springs back. */
export function useDragDown(panel, close, on) {
  useEffect(() => {
    const el = panel.current
    if (!on || !el) return
    let start = null
    let moved = 0
    let timer = 0

    const settle = () => {
      el.style.transition = 'transform 0.34s var(--glide)'
      el.style.transform = ''
      el.parentElement.style.removeProperty('--pulled')
    }
    const down = (event) => {
      start = event.touches.length === 1 && el.scrollTop <= 0
        ? { x: event.touches[0].clientX, y: event.touches[0].clientY, at: event.timeStamp, mine: null }
        : null
      moved = 0
    }
    const move = (event) => {
      if (!start) return
      const x = event.touches[0].clientX - start.x
      const y = event.touches[0].clientY - start.y
      // The first few pixels tell a pull down from a scroll or a photo swipe.
      if (start.mine === null && Math.hypot(x, y) > 6) start.mine = y > Math.abs(x)
      if (!start.mine) return
      event.preventDefault()
      moved = Math.max(0, y)
      el.style.transition = 'none'
      el.style.transform = `translateY(${moved}px)`
      el.style.setProperty('--from', `${moved}px`)
      el.parentElement.style.setProperty('--pulled', Math.min(1, moved / el.offsetHeight))
    }
    const up = (event) => {
      if (!start?.mine) return
      const speed = moved / Math.max(1, event.timeStamp - start.at)
      start = null
      if (event.type === 'touchend' && (moved > FAR || (speed > FAST && moved > 24))) {
        buzz('tick')
        close.current()
        timer = setTimeout(settle, 400) // still here, so nothing closed
      } else settle()
    }
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', up)
    el.addEventListener('touchcancel', up)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('touchstart', down)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', up)
      el.removeEventListener('touchcancel', up)
    }
  }, [panel, close, on])
}
