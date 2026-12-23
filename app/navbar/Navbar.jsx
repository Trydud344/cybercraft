import NavBar from './wrappers/NavBar.jsx'
import MobileNav, { useNarrow } from './MobileNav.jsx'
import './navbar.css'

/** Responsive navbar using the same routing contract as the source app. */
export default function Navbar({ items, active, onEvent, placeholder = false }) {
  const narrow = useNarrow()
  return narrow
    ? <MobileNav placeholder={placeholder} items={items} active={active} onEvent={onEvent} />
    : <NavBar placeholder={placeholder} items={items} active={active} routing="off" onEvent={onEvent} />
}
