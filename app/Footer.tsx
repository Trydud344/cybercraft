'use client'

import TechText from './TechText'
import './footer.css'

const links = ['brand kit', 'sponsorship', 'legal', 'english']

export function Footer() {
  return <footer className="site-footer">
    <div className="footer-inner">
      <div className="footer-main">
        <div className="footer-left">
          <nav aria-label="Footer">
            <ul className="footer-links">
              {links.map(label => (
                <li key={label}>
                  <a href="#" onClick={event => event.preventDefault()}>{label}</a>
                </li>
              ))}
            </ul>
          </nav>
          <p className="footer-copy">© 2026 Cybercraft</p>
        </div>
        <div className="footer-mark">
          <TechText
            text="CYBERCRAFT"
            fontWeight={400}
            fontSize={160}
            letterSpacing={0}
            align="center"
            accentColor="#a7ceff"
            reveal="letter"
            dashLength={4}
            dashGap={2}
            specks={15}
            intro="none"
            introDuration={2}
            clickKick
            guides={false}
          />
        </div>
      </div>
    </div>
  </footer>
}
