import { TeamCarousel } from './TeamCarousel'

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
    rows: [
      ['Starter Bot', 'A modular platform for learning how the drivetrain, electronics and code work together.'],
      ['Intake studies', 'A collection of interchangeable rollers for testing how reliably we can pick up game pieces.'],
      ['Path tracking', 'An autonomous driving experiment that compares the route we planned with the route the robot took.'],
      ['Practice field', 'A compact field with movable obstacles for testing turns, alignment and repeatability.'],
    ],
  },
  Contact: {
    lead: 'Interested in a workshop, a collaboration or a closer look at the robot?',
    rows: [
      ['General questions', 'Write to hello@cybercraft.example with your question and a little context.'],
      ['Join the team', 'Tell us what you’d like to learn at team@cybercraft.example. Beginners are welcome.'],
      ['Partnerships', 'For equipment, mentoring or sponsorship ideas, contact partners@cybercraft.example.'],
      ['School visits', 'Send your preferred dates and group size to visits@cybercraft.example.'],
    ],
  },
}

export type Section = keyof typeof sections
export const labels = ['Robot', ...Object.keys(sections)] as const

export function Sections({selected}: {selected: Section}) {
  return <div className="sections">
    {Object.entries(sections).map(([name, section]) => (
      <article key={name} aria-label={name} inert={name !== selected}
        data-current={name === selected} tabIndex={0}>
        <div className="section-inner">
          <div className="section-intro">
            <h2>{name}</h2>
            <p>{section.lead}</p>
          </div>
          {name === 'Team' && name === selected && <TeamCarousel roles={section.rows.map(([heading]) => heading)} />}
          {section.rows.map(([heading, copy]) => (
            <section key={heading}>
              <h3>{heading}</h3>
              <p>{copy}</p>
            </section>
          ))}
        </div>
      </article>
    ))}
  </div>
}
