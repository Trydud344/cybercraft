'use client'

import dynamic from 'next/dynamic'
import { useRef, useState, type TouchEvent } from 'react'
import { Ambience, type AmbienceHandle } from './Ambience'
import { labels, Sections, type Section } from './Sections'
import './sections.css'

const Navbar = dynamic(() => import('./navbar/Navbar'), {ssr:false})
const items = labels.map(label => ({label, href: '#' + label.toLowerCase()}))

const Stage = dynamic(() => import('./Stage'), {ssr:false})

export default function Home() {
  const [sceneReady, setSceneReady] = useState(false)
  const [navReady, setNavReady] = useState(false)
  const ready = sceneReady && navReady
  const [exploring, setExploring] = useState(false)
  const [reading, setReading] = useState(false)
  const [selected, setSelected] = useState<Section>('Team')
  const track = useRef<HTMLDivElement>(null)
  const ripple = useRef<((x:number, y:number)=>void) | null>(null)
  const ambience = useRef<AmbienceHandle>(null)

  const touchStart = useRef<TouchEvent | null>(null)
  const previousTap = useRef<{x:number, y:number, time:number} | null>(null)

  function toggleMode() {
    if (!exploring) ambience.current?.requestAudio()
    window.scrollTo({
      top: exploring ? 0 : document.documentElement.scrollHeight,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    })
  }

  function cancelTap() {
    touchStart.current = null
    previousTap.current = null
  }

  function handleTouch(event: TouchEvent) {
    if (event.type === 'touchstart') {
      if (event.touches.length !== 1 || !(event.target instanceof HTMLCanvasElement)) {
        cancelTap()
        return
      }
      touchStart.current = event
      return
    }

    const start = touchStart.current
    if (!start) return
    const finger = start.changedTouches[0]
    const {clientX:x, clientY:y} = event.changedTouches[0]
    if (Math.hypot(x-finger.clientX,y-finger.clientY) > 12 || event.timeStamp-start.timeStamp > 280) {
      cancelTap()
      return
    }
    if (event.type !== 'touchend') return
    touchStart.current = null
    const last = previousTap.current
    if (last && event.timeStamp-last.time < 350 && Math.hypot(x-last.x,y-last.y) < 36) {
      cancelTap()
      toggleMode()
    } else {
      previousTap.current = {x,y,time:event.timeStamp}
    }
  }

  function navigate({label}: {label: Section | 'Robot'}) {
    if (label !== 'Robot') {
      track.current?.querySelector(`article[aria-label="${label}"]`)?.scrollTo(0,0)
      setSelected(label)
    }
    setReading(label !== 'Robot')
  }

  return <main data-reading={reading}>
    <div className="scene-loader" data-ready={ready} role="status" aria-label="Loading" aria-hidden={ready}>
      <span className="loader-orbit" />
    </div>
    <div className="snap-point" />
    <div className="snap-point" />
    <div className="fixed inset-0 overflow-clip" inert={!ready}>
      <div className="scene-track" ref={track}>
        <div className="robot-scene absolute inset-0 touch-manipulation" inert={reading} data-exploring={exploring}
          onTouchStartCapture={handleTouch} onTouchMoveCapture={handleTouch}
          onTouchEndCapture={handleTouch} onTouchCancelCapture={cancelTap}>
          <Stage ripple={ripple} onExplore={setExploring} onReady={sceneReady ? undefined : () => setSceneReady(true)}/>
          <Ambience ref={ambience} active={exploring && !reading}/>
          <h1 className="hero-title" data-exploring={exploring}>Cybercraft</h1>
          <button className="scene-nav" onClick={event => {
            if (!exploring) {
              const rect = event.currentTarget.getBoundingClientRect()
              ripple.current?.(rect.left + rect.width/2, rect.top + rect.height/2)
            }
            toggleMode()
          }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              className={exploring ? 'rotate-180' : ''} aria-hidden="true">
              <path d="M8 1v13m-5-5 5 5 5-5"/>
            </svg>
            {exploring ? 'Back to intro' : <>
              <span><span className="scroll-prefix">Scroll to </span>Explore</span>
            </>}
          </button>
        </div>
        <div className="absolute inset-x-0 top-full h-full" inert={!reading}>
          <Sections selected={selected}/>
        </div>
      </div>
      <header className="explore-nav" data-visible={exploring} inert={!exploring}>
        <Navbar onReady={setNavReady} items={items} active={reading ? '#' + selected.toLowerCase() : '#robot'} onEvent={navigate}/>
      </header>
    </div>
  </main>
}
