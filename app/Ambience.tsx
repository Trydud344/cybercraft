import { useEffect, useRef, useState } from 'react'

const track = (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/cosmic-city.mp3'

function createPlayer() {
  const audio = new Audio()
  audio.preload = 'none'
  audio.loop = true
  audio.src = track

  // Stream the long recording through a gain node. This also fades on phones
  // where the media element's volume is controlled by the operating system.
  const context = new AudioContext()
  const gain = context.createGain()
  gain.gain.value = 0
  context.createMediaElementSource(audio).connect(gain).connect(context.destination)
  let pauseTimer: number | undefined
  let attempt = 0

  return {
    play(onBlocked: () => void) {
      window.clearTimeout(pauseTimer)
      const id = ++attempt
      const failed = () => {
        if (id !== attempt) return
        ++attempt
        audio.pause()
        onBlocked()
      }
      // A scroll alone may not grant audio permission. Some browsers leave
      // resume() pending instead of rejecting it.
      if (context.state !== 'running') {
        window.setTimeout(() => {
          if (context.state !== 'running') failed()
        }, 700)
      }
      Promise.all([context.resume(), audio.play()]).then(() => {
        if (id === attempt) gain.gain.setTargetAtTime(.42, context.currentTime, .35)
      }, failed)
    },
    pause() {
      ++attempt
      window.clearTimeout(pauseTimer)
      gain.gain.setTargetAtTime(0, context.currentTime, .14)
      pauseTimer = window.setTimeout(() => audio.pause(), 850)
    },
    dispose() {
      ++attempt
      window.clearTimeout(pauseTimer)
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      void context.close()
    }
  }
}

export function Ambience({active}: {active: boolean}) {
  const player = useRef<ReturnType<typeof createPlayer> | null>(null)
  const [muted, setMuted] = useState(false)
  const [blocked, setBlocked] = useState(false)

  function start() {
    player.current ??= createPlayer()
    setBlocked(false)
    player.current.play(() => setBlocked(true))
  }

  useEffect(() => {
    if (active && !muted) start()
    else player.current?.pause()
  }, [active, muted])

  useEffect(() => () => {
    player.current?.dispose()
    player.current = null
  }, [])

  if (!active) return null
  const silent = blocked || muted
  return <button type="button" className="sound-toggle"
    aria-label={silent ? 'Play ambience' : 'Mute ambience'}
    onClick={() => {
      if (blocked && !muted) start()
      else setMuted(!muted)
    }}>
    {blocked && <span>Play sound</span>}
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9h4l5-4v14l-5-4H3z"/>
      <path d={silent ? 'm16 10 5 5m0-5-5 5' : 'M16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12'}/>
    </svg>
  </button>
}
