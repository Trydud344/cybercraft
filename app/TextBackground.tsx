'use client'

import { useEffect, useRef } from 'react'
import { mountTextBackground } from './text-background-renderer'
import './text-background.css'

export function TextBackground({locked}: {locked: boolean}) {
  const field = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (locked || !field.current || !canvas.current) return
    const sections = field.current.closest('.sections')
    if (!sections) return
    return mountTextBackground(field.current, canvas.current, sections)
  }, [locked])

  return <div className="text-background" aria-hidden="true">
    <div className="text-background-field" ref={field} data-visible="false">
      <span /><span /><span /><span /><span /><span />
      <canvas ref={canvas} className="text-background-canvas" />
    </div>
  </div>
}
