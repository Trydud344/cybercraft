import { useEffect } from 'react'
import NavBar from './wrappers/NavBar.jsx'
import './navbar.css'

/** Responsive navbar using the same routing contract as the source app. */
export default function Navbar({ items, active, onEvent, onReady, placeholder = false }) {
  useEffect(() => { onReady(true) }, [onReady])
  return <NavBar placeholder={placeholder} items={items} active={active} routing="off" onEvent={onEvent} />
}
