'use client'

import { useEffect, useRef, useState } from 'react'
import { mobileQuery } from './mobile'
import Lanyard from './Lanyard'

export function TeamCarousel({ roles }: { roles: string[] }) {
  const track = useRef<HTMLUListElement>(null)
  const step = useRef<((distance: number) => void) | null>(null)
  const [loadBadges, setLoadBadges] = useState(false)
  const [repeat, setRepeat] = useState(false)

  useEffect(() => {
    const element = track.current
    // Defer the individual WebGL contexts until the carousel is near the viewport.
    const visibility = new IntersectionObserver(([entry])=>{
      if (!entry.isIntersecting) return
      setLoadBadges(true)
      visibility.disconnect()
    }, {rootMargin:'120px'})
    visibility.observe(element)
    // Keep a spare slot beyond the viewport for a seamless wrap. Narrow
    // screens already have enough slots with just the original badges.
    const resize = new ResizeObserver(() => {
      const width = element.firstElementChild.getBoundingClientRect().width
      setRepeat(element.clientWidth > (roles.length - 1) * width)
    })
    resize.observe(element)
    return () => {
      visibility.disconnect()
      resize.disconnect()
    }
  }, [roles.length])

  useEffect(() => {
    const element = track.current
    const items = Array.from(element.children) as HTMLElement[]
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
    let offset = 0
    let destination = 0
    let speed = 0
    let swing = 0
    let angularSpeed = 0
    let frame = 0
    let previousTime = 0
    const mobile = matchMedia(mobileQuery)
    let touch: Touch | undefined
    let horizontal = false
    let lastMove = 0
    let swipeSpeed = 0

    function positionItems() {
      // Rotate the rendered badges around their anchors without redrawing
      // a WebGL scene for every badge on every scroll frame.
      const angle = 0.22 * Math.tanh(swing / 0.22)
      element.style.setProperty('--swing', `${-angle}rad`)
      items.forEach((item, index) => {
        const slot = index - offset
        const cycles = Math.floor((slot + 1) / items.length)
        item.style.transform = `translateX(${(slot - cycles * items.length - index) * 100}%)`
      })
    }

    // A damped pendulum relative to the moving strap anchor. Use unwrapped
    // travel so looping the carousel never imparts a sudden impulse.
    function moveAnchor(distance: number, dt: number) {
      offset += distance
      const deflection = angularSpeed * dt + 0.7 * distance
      swing += deflection
      angularSpeed -= 72 * swing * dt + 5.5 * deflection
    }

    function settle() {
      offset = destination
      speed = swing = angularSpeed = 0
      previousTime = frame = 0
    }

    function animate(time: number) {
      const elapsed = previousTime ? Math.min((time - previousTime) / 1000, 0.1) : 1 / 60
      previousTime = time
      const steps = Math.max(1, Math.ceil(elapsed * 120))
      const dt = elapsed / steps
      for (let i = 0; i < steps; i++) {
        // A critically damped spring eases the rail into its destination.
        speed += ((destination - offset) * 400 - speed * 40) * dt
        moveAnchor(speed * dt, dt)
      }
      const stopped = Math.abs(destination - offset) < 0.0005 && Math.abs(speed) < 0.005
      const settled = Math.abs(swing) < 0.0005 && Math.abs(angularSpeed) < 0.005
      if (reducedMotion.matches || (stopped && settled)) {
        settle()
      } else {
        frame = requestAnimationFrame(animate)
      }
      positionItems()
    }

    function advance(distance: number, immediate = false) {
      if (element.querySelector('[data-raised] .lanyard-handle:active')) return
      destination += distance
      if (reducedMotion.matches) {
        cancelAnimationFrame(frame)
        settle()
        positionItems()
        return
      }
      if (immediate) {
        moveAnchor(destination - offset, 0)
        positionItems()
      }
      if (!frame) frame = requestAnimationFrame(animate)
    }

    function pauseForDrag() {
      speed = 0
      destination = offset
    }

    function wheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || (mobile.matches && Math.abs(event.deltaY) >= Math.abs(event.deltaX))) return
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1
      event.preventDefault()
      advance(delta * scale / items[0].getBoundingClientRect().width)
    }

    function keydown(event: KeyboardEvent) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      advance(event.key === 'ArrowRight' ? 1 : -1)
    }

    function touchStart(event: TouchEvent) {
      touch = event.touches.length === 1 ? event.touches[0] : undefined
      horizontal = false
      lastMove = event.timeStamp
      swipeSpeed = 0
    }

    function touchMove(event: TouchEvent) {
      if (!touch || event.touches.length !== 1) return
      const next = event.touches[0]
      if (next.identifier !== touch.identifier) return
      const dx = touch.clientX - next.clientX
      const dy = touch.clientY - next.clientY
      if (!horizontal) {
        if (Math.hypot(dx,dy) < 6) return
        if (Math.abs(dy) >= Math.abs(dx)) {
          touch = undefined
          return
        }
        horizontal = true
      }
      const distance = dx / items[0].getBoundingClientRect().width
      swipeSpeed = distance / Math.max(8, event.timeStamp - lastMove)
      lastMove = event.timeStamp
      touch = next
      advance(distance, true)
    }

    function touchEnd(event: TouchEvent) {
      if (touch && horizontal && !reducedMotion.matches && event.type === 'touchend' && event.timeStamp - lastMove < 90) {
        advance(Math.max(-1, Math.min(1, swipeSpeed * 150)))
      }
      touch = undefined
    }

    positionItems()
    step.current = advance
    element.addEventListener('pointerdown', pauseForDrag)
    element.addEventListener('wheel', wheel, { passive: false })
    element.addEventListener('keydown', keydown)
    element.addEventListener('touchstart', touchStart, { passive: true })
    element.addEventListener('touchmove', touchMove, { passive: true })
    element.addEventListener('touchend', touchEnd)
    element.addEventListener('touchcancel', touchEnd)
    return () => {
      step.current = null
      cancelAnimationFrame(frame)
      element.removeEventListener('pointerdown', pauseForDrag)
      element.removeEventListener('wheel', wheel)
      element.removeEventListener('keydown', keydown)
      element.removeEventListener('touchstart', touchStart)
      element.removeEventListener('touchmove', touchMove)
      element.removeEventListener('touchend', touchEnd)
      element.removeEventListener('touchcancel', touchEnd)
    }
  }, [roles.length, repeat])

  return <div className="team-carousel-frame">
    <ul ref={track} className="team-carousel" aria-label="Team badges" tabIndex={0}>
      {(repeat ? roles.concat(roles) : roles).map((role, index) => (
        <li key={index} className="team-carousel-item" aria-hidden={index >= roles.length}>
          {loadBadges
            ? <Lanyard className="team-carousel-badge" cardColor="#c9d6e8" strapColor="#3b67a0" />
            : <div className="team-carousel-badge" aria-hidden="true" />}
          <p>{role}</p>
        </li>
      ))}
    </ul>
    {[-1, 1].map(direction => (
      <button key={direction} type="button" className="team-carousel-arrow"
        aria-label={direction < 0 ? 'Previous team badge' : 'Next team badge'}
        onClick={() => step.current?.(direction)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 12h16m-7-7 7 7-7 7" />
        </svg>
      </button>
    ))}
  </div>
}
