import { describe, expect, test } from 'vitest'
import {
  createTrackerState,
  identifyMeeting,
  MEETING_TIMING,
  trackMeeting,
  type MicUser,
  type TrackerState
} from './meeting-rules'

const OWN: { pids: ReadonlySet<number>; identifiers: readonly string[] } = {
  pids: new Set([100]),
  identifiers: ['vozcrita']
}

function user(identifier: string, pid: number | null = 500): MicUser {
  return { pid, identifier }
}

describe('identifyMeeting', () => {
  test('returns null when nothing is using the microphone', () => {
    expect(identifyMeeting([], OWN)).toBeNull()
  })

  test.each([
    ['us.zoom.xos', 'Zoom'],
    ['CptHost.exe', 'Zoom'],
    ['com.microsoft.teams2', 'Microsoft Teams'],
    ['ms-teams_modulehost.exe', 'Microsoft Teams'],
    ['com.cisco.webexmeetingsapp', 'Webex'],
    ['com.tinyspeck.slackmacgap', 'Slack'],
    ['com.hnc.Discord', 'Discord'],
    ['com.apple.FaceTime', 'FaceTime'],
    ['net.whatsapp.WhatsApp', 'WhatsApp']
  ])('recognizes %s as %s', (identifier, appName) => {
    expect(identifyMeeting([user(identifier)], OWN)).toEqual({ appName })
  })

  test.each([
    'com.google.Chrome.helper',
    'com.apple.WebKit.GPU',
    'org.mozilla.firefox',
    'msedge.exe',
    'com.brave.Browser.helper',
    'company.thebrowser.Browser'
  ])('treats %s holding the microphone as a call in the browser', (identifier) => {
    expect(identifyMeeting([user(identifier)], OWN)).toEqual({ appName: 'Navegador' })
  })

  test('prefers a calling app over a browser when both use the microphone', () => {
    const users = [user('com.google.Chrome.helper'), user('us.zoom.xos')]

    expect(identifyMeeting(users, OWN)).toEqual({ appName: 'Zoom' })
  })

  test('ignores this app itself, by process id or by name', () => {
    expect(identifyMeeting([user('com.google.Chrome.helper', 100)], OWN)).toBeNull()
    expect(identifyMeeting([user('C:#Apps#Vozcrita#Vozcrita.exe', null)], OWN)).toBeNull()
  })

  test('ignores programs that are not known for calls', () => {
    expect(identifyMeeting([user('com.apple.VoiceMemos'), user('obs')], OWN)).toBeNull()
  })
})

describe('trackMeeting', () => {
  const zoom = { appName: 'Zoom' }

  function advance(
    state: TrackerState,
    observations: [signal: { appName: string } | null, atMs: number][]
  ): { state: TrackerState; events: string[] } {
    return observations.reduce(
      (accumulated, [signal, atMs]) => {
        const step = trackMeeting(accumulated.state, signal, atMs)
        return {
          state: step.state,
          events: step.event ? [...accumulated.events, step.event.type] : accumulated.events
        }
      },
      { state, events: [] as string[] }
    )
  }

  test('announces a meeting only after the microphone was held for a while', () => {
    const early = advance(createTrackerState(), [
      [zoom, 0],
      [zoom, MEETING_TIMING.sustainMs - 1]
    ])
    const sustained = advance(early.state, [[zoom, MEETING_TIMING.sustainMs]])

    expect(early.events).toEqual([])
    expect(sustained.events).toEqual(['detected'])
  })

  test('does not announce a brief use of the microphone', () => {
    const { events } = advance(createTrackerState(), [
      [zoom, 0],
      [null, 1000],
      [zoom, 2000],
      [zoom, 2000 + MEETING_TIMING.sustainMs - 1]
    ])

    expect(events).toEqual([])
  })

  test('announces a meeting once, not on every observation', () => {
    const { events } = advance(createTrackerState(), [
      [zoom, 0],
      [zoom, MEETING_TIMING.sustainMs],
      [zoom, MEETING_TIMING.sustainMs + 5000]
    ])

    expect(events).toEqual(['detected'])
  })

  test('ends the meeting only after the microphone stayed free for a while', () => {
    const started = advance(createTrackerState(), [
      [zoom, 0],
      [zoom, MEETING_TIMING.sustainMs]
    ])
    const end = MEETING_TIMING.sustainMs + 1000

    const briefMute = advance(started.state, [
      [null, end],
      [null, end + MEETING_TIMING.releaseMs - 1]
    ])
    const finished = advance(briefMute.state, [[null, end + MEETING_TIMING.releaseMs]])

    expect(briefMute.events).toEqual([])
    expect(finished.events).toEqual(['ended'])
  })

  test('keeps the meeting going when the microphone comes back before the release time', () => {
    const { events } = advance(createTrackerState(), [
      [zoom, 0],
      [zoom, MEETING_TIMING.sustainMs],
      [null, MEETING_TIMING.sustainMs + 1000],
      [zoom, MEETING_TIMING.sustainMs + 2000],
      [null, MEETING_TIMING.sustainMs + MEETING_TIMING.releaseMs + 1500]
    ])

    expect(events).toEqual(['detected'])
  })
})
