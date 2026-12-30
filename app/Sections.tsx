import Image from 'next/image'
import { Footer } from './Footer'
import { TeamCarousel } from './TeamCarousel'
import { TextBackground } from './TextBackground'

const sections = {
  Team: {
    lead: 'We build robots together, from the first sketch to the last practice run.',
    rows: [
      ['Mechanical', 'We prototype mechanisms, machine parts and fit everything onto a chassis that can take a hit.'],
      ['Software', 'We turn sensor readings into precise movements and give our drivers controls they can trust.'],
      ['Drive team', 'We practice on the field, record each run and bring the most useful observations back to the workshop.'],
      ['Outreach', 'We host open workshops where new builders can pick up a tool and try their first robot.'],
    ],
  },
  Projects: {
    lead: 'A few experiments from the workshop, in different stages of assembly.',
  },
  Contact: {
    lead: 'Want to join the team or plan a workshop? Send us a message on Instagram or Facebook.',
  },
}

export const labels = ['Robot', ...Object.keys(sections)] as const

export function Sections({locked}: {locked:boolean}) {
  return <div className="sections" inert={locked}>
    <TextBackground locked={locked} />
    {Object.entries(sections).map(([name, section]) => (
      <article key={name} id={name.toLowerCase()} aria-label={name}>
        <div className="section-inner">
          <div className="section-intro">
            <h2>{name}</h2>
            <p>{section.lead}</p>
          </div>
          {'rows' in section && <TeamCarousel roles={section.rows.map(([heading]) => heading)} />}
          {'rows' in section ? section.rows.map(([heading, copy]) => (
            <section key={heading}>
              <h3>{heading}</h3>
              <p>{copy}</p>
            </section>
          )) : name === 'Projects' ? <Projects /> : <Contact />}
        </div>
      </article>
    ))}
    <Footer />
  </div>
}

const projects = [
  {
    title: 'Starter Bot',
    description: 'Our first build for new teammates. Wire up the motors, map the controls and take the robot for a spin with the FTC SDK.',
    photo: 'starter-bot.webp',
    alt: 'Blue and silver robot with a raised arm on a workshop bench',
    explore: 'https://ftc-docs.firstinspires.org/en/latest/',
    source: 'https://github.com/FIRST-Tech-Challenge/FtcRobotController',
  },
  {
    title: 'Path Tracking',
    description: 'How closely can a robot follow a curve? We use Road Runner to plot a route, then measure where the wheels drift off course.',
    photo: 'path-tracking.webp',
    alt: 'A four-wheeled robot tracing a glowing curve across the practice field',
    explore: 'https://rr.brott.dev/docs/v1-0/installation/',
    source: 'https://github.com/acmerobotics/road-runner-quickstart',
  },
]

function Projects() {
  return <ul className="projects-list">
    {projects.map(project => (
      <li key={project.title}>
        <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/${project.photo}`}
          alt={project.alt} width={1200} height={800} unoptimized />
        <div>
          <h3>{project.title}</h3>
          <p>{project.description}</p>
          <div className="project-actions">
            <a href={project.explore} aria-label={`Explore ${project.title}`}>
              Explore
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M5 19 19 5M6 5h13v13" />
              </svg>
            </a>
            <a href={project.source} aria-label={`Source code for ${project.title}`}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16" />
              </svg>
              Source code
            </a>
          </div>
        </div>
      </li>
    ))}
  </ul>
}

const profiles = [
  {
    name: 'Instagram', handle: '@nicolau.cybercraft',
    url: 'https://www.instagram.com/nicolau.cybercraft',
    icon: <g fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="2" width="20" height="20" rx="6" />
      <circle cx="12" cy="12" r="4.6" />
      <circle cx="18" cy="6" r="1.3" stroke="none" fill="currentColor" />
    </g>,
  },
  {
    name: 'YouTube', handle: '@Nicolaucybercraft',
    url: 'https://www.youtube.com/@Nicolaucybercraft',
    icon: <path fillRule="evenodd" d="M12 4c-10 0-11 .3-11 8s1 8 11 8 11-.3 11-8S22 4 12 4ZM10 8v8l6.5-4Z" />,
  },
  {
    name: 'Facebook', handle: 'CyberCraftCTEN',
    url: 'https://www.facebook.com/people/CyberCraftCTEN/61594630380644/',
    icon: <path d="M23 12a11 11 0 1 0-12.8 10.85v-7.7H7.4V12h2.8V9.6c0-2.8 1.65-4.4 4.2-4.4 1.2 0 2.5.22 2.5.22v2.75h-1.42c-1.4 0-1.84.86-1.84 1.74V12h3.14l-.5 3.15h-2.64v7.72A11 11 0 0 0 23 12" />,
  },
  {
    name: 'TikTok', handle: '@nicolau.cybercraft',
    url: 'https://www.tiktok.com/@nicolau.cybercraft',
    icon: <path d="M13 2h3.6a5.4 5.4 0 0 0 5.4 5.4V11a9 9 0 0 1-5.4-1.8v6.2A6.7 6.7 0 1 1 9 8.76v3.7a3.1 3.1 0 1 0 4 2.94Z" />,
  },
]

function Contact() {
  return <div className="contact-layout">
    <Image
      className="contact-envelope"
      src={`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/contact-envelope.webp`}
      alt="" width={1197} height={688} unoptimized
    />
    <nav className="contact-profiles" aria-label="Social media">
      {profiles.map(({name, handle, url, icon}) => (
        <a key={name} href={url}>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{icon}</svg>
          <span>{name}<small>{handle}</small></span>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M5 19 19 5M6 5h13v13" />
          </svg>
        </a>
      ))}
    </nav>
  </div>
}
