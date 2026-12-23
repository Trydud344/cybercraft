import localFont from 'next/font/local'
import '@fontsource-variable/space-grotesk/index.css'
import './global.css'

const openCode = localFont({
  src: './OpenCode-Complete.ttf',
  variable: '--font-opencode',
  adjustFontFallback: false
})

export const metadata = { title: 'Cybercraft — Nightfall' }

export default function Layout({children}: {children: React.ReactNode}) {
  return <html lang="en" className={openCode.variable}><body>{children}</body></html>
}
