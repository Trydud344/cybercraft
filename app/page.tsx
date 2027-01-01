'use client'

import dynamic from 'next/dynamic'
import { useLayoutEffect, useRef, useState } from 'react'
import { Ambience } from './Ambience'
import { labels, Sections } from './Sections'
import { mobileQuery } from './mobile'
import './sections.css'

const Navbar = dynamic(() => import('./navbar/Navbar'), {ssr:false})
const items = labels.map(label => ({label, href: '#' + label.toLowerCase()}))
const Stage = dynamic(() => import('./Stage'), {ssr:false})

function scrollToSection(href:string) {
  document.getElementById(href.slice(1))?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
  })
}

export default function Home() {
  const [sceneReady, setSceneReady] = useState(false)
  const [navReady, setNavReady] = useState(false)
  const ready = sceneReady && navReady
  const [mobile, setMobile] = useState(false)
  const [pagesOpen, setPagesOpen] = useState(false)
  const locked = mobile && !pagesOpen
  const destination = useRef<string | null>(null)
  const [clockOpen, setClockOpen] = useState(false)
  const robotTaps = useRef<number[]>([])
  const [active, setActive] = useState('#robot')
  const sceneElement = useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const media = matchMedia(mobileQuery)
    function updateLayout(){
      setMobile(media.matches)
      if (media.matches) setPagesOpen(window.scrollY > 1)
    }
    updateLayout()
    media.addEventListener('change', updateLayout)
    return ()=>media.removeEventListener('change', updateLayout)
  },[])

  function navigate({href}: {href:string}) {
    if (href === '#robot') {
      const now = performance.now()
      const taps = robotTaps.current.filter(t=>now-t < 2000)
      taps.push(now)
      if (taps.length === 5) {
        setClockOpen(true)
        taps.length = 0
      }
      robotTaps.current = taps
    } else {
      robotTaps.current = []
    }
    if (locked && href !== '#robot') {
      destination.current = href
      setPagesOpen(true)
    } else {
      scrollToSection(href)
    }
  }

  // Release the document lock before starting the native scroll animation.
  useLayoutEffect(()=>{
    if (pagesOpen && destination.current) {
      scrollToSection(destination.current)
      destination.current = null
    }
  },[pagesOpen])

  useLayoutEffect(()=>{
    if (!ready) return
    const sections = Array.from(document.querySelectorAll<HTMLElement>('.sections article'))
    function syncNav() {
      let current = '#robot'
      for (const section of sections) {
        if (section.getBoundingClientRect().top > window.innerHeight * .42) break
        current = '#' + section.id
      }
      setActive(current)
    }
    const observer = new ResizeObserver(syncNav)
    sections.forEach(section=>observer.observe(section))
    let awayFromTop = window.scrollY > 1
    let lastFade = -1
    function syncSceneFade() {
      const progress = Math.min(1, Math.max(0, window.scrollY / 100))
      const fade = progress * progress * (3 - 2 * progress)
      if (fade !== lastFade) {
        lastFade = fade
        sceneElement.current?.style.setProperty('--scene-fade', String(fade))
      }
    }
    function onScroll(){
      syncSceneFade()
      syncNav()
      // Ignore zero-offset events while a navbar jump is just starting.
      if (window.scrollY > 1) awayFromTop = true
      else if (awayFromTop) {
        awayFromTop = false
        setPagesOpen(false)
      }
    }
    syncSceneFade()
    window.addEventListener('scroll',onScroll, {passive:true})
    window.addEventListener('resize',syncNav)
    return ()=>{
      observer.disconnect()
      window.removeEventListener('scroll',onScroll)
      window.removeEventListener('resize',syncNav)
    }
  },[ready])

  return <main data-locked={locked}>
    <div className="scene-loader" data-ready={ready} role="status" aria-label="Loading" aria-hidden={ready}>
      <span className="loader-orbit" />
    </div>
    <h1 className="sr-only">Cybercraft</h1>
    <div ref={sceneElement} id="robot" className="robot-scene touch-manipulation" inert={!ready || (mobile && pagesOpen)}>
      <Stage locked={locked} clockOpen={clockOpen} onCloseClock={()=>setClockOpen(false)}
        onReady={sceneReady ? undefined : () => setSceneReady(true)}/>
      <Ambience active={ready && active==='#robot'}/>
      {!mobile && !clockOpen && (
        <button className="scene-nav" onClick={() => navigate({href:'#team'})}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M8 1v13m-5-5 5 5 5-5"/>
          </svg>
          KEEP SCROLLING
        </button>
      )}
    </div>
    <header className="explore-nav" inert={!ready}>
      <Navbar onReady={setNavReady} items={items} active={active} onEvent={navigate}/>
    </header>
    <Sections locked={!ready || locked}/>
  </main>
}
