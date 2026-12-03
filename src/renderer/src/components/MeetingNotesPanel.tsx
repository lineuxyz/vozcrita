import type { ReactNode } from 'react'
import type { MeetingNotes } from '@shared/types'
import { strings } from '../strings'

type Props = {
  notes: MeetingNotes
}

type SectionProps = {
  title: string
  children: ReactNode
}

function Section({ title, children }: SectionProps) {
  return (
    <section className="mt-9">
      <h2 className="text-ui font-medium text-muted">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

/**
 * The language model writes these lines and may write the same one twice, so the
 * text alone is not a unique key. A given set of notes never reorders its lists,
 * which makes the position safe to add.
 */
function rowKey(index: number, text: string): string {
  return `${index}:${text}`
}

type BulletsProps = {
  items: readonly string[]
}

function Bullets({ items }: BulletsProps) {
  return (
    <ul className="spoken flex list-disc flex-col gap-1.5 pl-5 text-ink marker:text-field">
      {items.map((item, index) => (
        <li key={rowKey(index, item)}>{item}</li>
      ))}
    </ul>
  )
}

/** What a meeting came to: summary, topics, decisions and who does what next. */
export function MeetingNotesPanel({ notes }: Props) {
  return (
    <div>
      <p className="spoken text-ink">{notes.summary}</p>

      {notes.topics.length > 0 && (
        <Section title={strings.transcript.topics}>
          <div className="flex flex-col gap-5">
            {notes.topics.map((topic, index) => (
              <div key={rowKey(index, topic.title)}>
                <h3 className="text-read font-semibold text-ink select-text">{topic.title}</h3>
                <div className="mt-1.5">
                  <Bullets items={topic.points} />
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {notes.decisions.length > 0 && (
        <Section title={strings.transcript.decisions}>
          <Bullets items={notes.decisions} />
        </Section>
      )}

      {notes.actionItems.length > 0 && (
        <Section title={strings.transcript.actions}>
          <ul className="spoken flex list-disc flex-col gap-1.5 pl-5 text-ink marker:text-field">
            {notes.actionItems.map((item, index) => (
              <li key={rowKey(index, item.task)}>
                {item.task}
                {item.owner && <span className="text-muted"> ({item.owner})</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}
