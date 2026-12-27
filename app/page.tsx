'use client'

import dynamic from 'next/dynamic'
import { useLayoutEffect, useRef, useState } from 'react'
import { Ambience, type AmbienceHandle } from './Ambience'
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
  const [exploring, setExploring] = useState(false)
  const [mobile, setMobile] = useState(false)
  const [pagesOpen, setPagesOpen] = useState(false)
  const locked = mobile && !pagesOpen
  const destination = useRef<string | null>(null)
  const [active, setActive] = useState('#robot')
  const introProgress = useRef(0)
  const scene = useRef<HTMLDivElement>(null)
  const ripple = useRef<((x:number, y:number)=>void) | null>(null)
  const ambience = useRef<AmbienceHandle>(null)

  useLayoutEffect(()=>{
    const media = matchMedia(mobileQuery)
    function updateLayout(){
      setMobile(media.matches)
      if (media.matches) {
        setExploring(true)
        setPagesOpen(window.scrollY > 1 && !document.querySelector('.snap-point'))
      }
    }
    updateLayout()
    media.addEventListener('change', updateLayout)
    return ()=>media.removeEventListener('change', updateLayout)
  },[])

  function navigate({href}: {href:string}) {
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
    if (!exploring) {
      // Respond throughout the gesture. Only the one-way lock waits for
      // scrollend so the first swipe cannot carry on into Team.
      const endEvent = 'onscrollend' in document ? 'scrollend' : 'scroll'
      function followScroll() {
        const root = document.documentElement
        const range = Math.max(1, root.scrollHeight - root.clientHeight)
        const progress = Math.max(0, Math.min(1, window.scrollY / range))
        introProgress.current = progress
        scene.current?.style.setProperty('--intro-progress', String(progress))
      }
      function enter() {
        if (introProgress.current >= .98) setExploring(true)
      }
      followScroll()
      document.addEventListener('scroll', followScroll)
      document.addEventListener(endEvent, enter)
      return ()=>{
        document.removeEventListener('scroll', followScroll)
        document.removeEventListener(endEvent, enter)
      }
    }

    scene.current?.style.setProperty('--intro-progress', '1')
    window.scrollTo({top:0, behavior:'instant'})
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
    let awayFromTop = false
    function onScroll(){
      syncNav()
      // Ignore zero-offset events while a navbar jump is just starting.
      if (window.scrollY > 1) awayFromTop = true
      else if (awayFromTop) {
        awayFromTop = false
        setPagesOpen(false)
      }
    }
    window.addEventListener('scroll',onScroll)
    window.addEventListener('resize',syncNav)
    return ()=>{
      observer.disconnect()
      window.removeEventListener('scroll',onScroll)
      window.removeEventListener('resize',syncNav)
    }
  },[exploring,ready])

  return <main data-locked={locked}>
    <div className="scene-loader" data-ready={ready} role="status" aria-label="Loading" aria-hidden={ready}>
      <span className="loader-orbit" />
    </div>
    <div ref={scene} id="robot" className="robot-scene touch-manipulation" inert={!ready || (mobile && pagesOpen)} data-exploring={exploring}>
      <Stage locked={locked} introProgress={introProgress} ripple={ripple} exploring={exploring} onReady={sceneReady ? undefined : () => setSceneReady(true)}/>
      <Ambience ref={ambience} active={exploring && active==='#robot'}/>
      {!mobile && <>
        <h1 className="hero-title" data-exploring={exploring} inert={exploring}>Cybercraft</h1>
        <button className="scene-nav" onClick={event => {
          if (exploring) return navigate({href:'#team'})
          const rect = event.currentTarget.getBoundingClientRect()
          ripple.current?.(rect.left + rect.width/2, rect.top + rect.height/2)
          ambience.current?.requestAudio()
          setExploring(true)
        }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M8 1v13m-5-5 5 5 5-5"/>
          </svg>
          {exploring ? 'KEEP SCROLLING' : 'Scroll to Explore'}
        </button>
      </>}
    </div>
    <header className="explore-nav" data-visible={exploring} inert={!exploring}>
      <Navbar onReady={setNavReady} items={items} active={active} onEvent={navigate}/>
    </header>
    {exploring ? <Sections locked={locked}/> : <>
      <div className="snap-point" />
      <div className="snap-point" />
    </>}
  </main>
}
