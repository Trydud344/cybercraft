'use client'

import dynamic from 'next/dynamic'
import { useLayoutEffect, useRef, useState } from 'react'
import { Ambience, type AmbienceHandle } from './Ambience'
import { labels, Sections } from './Sections'
import './sections.css'

const Navbar = dynamic(() => import('./navbar/Navbar'), {ssr:false})
const items = labels.map(label => ({label, href: '#' + label.toLowerCase()}))
const Stage = dynamic(() => import('./Stage'), {ssr:false})

function navigate({href}: {href:string}) {
  document.getElementById(href.slice(1))?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
  })
}

export default function Home() {
  const [sceneReady, setSceneReady] = useState(false)
  const [navReady, setNavReady] = useState(false)
  const ready = sceneReady && navReady
  const [exploring, setExploring] = useState(false)
  const [active, setActive] = useState('#robot')
  const ripple = useRef<((x:number, y:number)=>void) | null>(null)
  const ambience = useRef<AmbienceHandle>(null)

  useLayoutEffect(()=>{
    if (!ready) return
    if (!exploring) {
      // Only the intro has snap points. Replace them with the continuous page
      // once the first scroll reaches Explore, keeping the same canvas mounted.
      function enter() {
        if (window.scrollY >= document.documentElement.scrollHeight - document.documentElement.clientHeight - 1) {
          setExploring(true)
        }
      }
      // Finish the initial swipe before making the rest of the page scrollable.
      const event = 'onscrollend' in document ? 'scrollend' : 'scroll'
      document.addEventListener(event, enter)
      return ()=>document.removeEventListener(event, enter)
    }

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
    window.addEventListener('scroll',syncNav)
    window.addEventListener('resize',syncNav)
    return ()=>{
      observer.disconnect()
      window.removeEventListener('scroll',syncNav)
      window.removeEventListener('resize',syncNav)
    }
  },[exploring,ready])

  return <main>
    <div className="scene-loader" data-ready={ready} role="status" aria-label="Loading" aria-hidden={ready}>
      <span className="loader-orbit" />
    </div>
    <div id="robot" className="robot-scene touch-manipulation" inert={!ready} data-exploring={exploring}>
      <Stage ripple={ripple} exploring={exploring} onReady={sceneReady ? undefined : () => setSceneReady(true)}/>
      <Ambience ref={ambience} active={exploring && active==='#robot'}/>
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
        {exploring ? 'KEEP SCROLLING' : <span><span className="scroll-prefix">Scroll to </span>Explore</span>}
      </button>
    </div>
    <header className="explore-nav" data-visible={exploring} inert={!exploring}>
      <Navbar onReady={setNavReady} items={items} active={active} onEvent={navigate}/>
    </header>
    {exploring ? <Sections/> : <>
      <div className="snap-point" />
      <div className="snap-point" />
    </>}
  </main>
}
