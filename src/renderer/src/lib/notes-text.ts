import type { ActionItem, MeetingNotes, MeetingTopic } from '@shared/types'

function bullets(lines: readonly string[]): string {
  return lines.map((line) => `- ${line}`).join('\n')
}

function topicBlock(topic: MeetingTopic): string {
  return [`### ${topic.title}`, bullets(topic.points)].filter((part) => part.length > 0).join('\n')
}

function actionLine(item: ActionItem): string {
  return item.owner ? `${item.task} (${item.owner})` : item.task
}

/** Meeting notes as Markdown, for copying into a document, a chat or an issue. */
export function notesToText(title: string, notes: MeetingNotes): string {
  const sections = [
    `# ${title}`,
    notes.summary,
    notes.topics.length > 0 ? ['## Tópicos', ...notes.topics.map(topicBlock)].join('\n\n') : '',
    notes.decisions.length > 0 ? `## Decisões\n${bullets(notes.decisions)}` : '',
    notes.actionItems.length > 0
      ? `## Próximos passos\n${bullets(notes.actionItems.map(actionLine))}`
      : ''
  ]
  return sections.filter((section) => section.trim().length > 0).join('\n\n')
}
