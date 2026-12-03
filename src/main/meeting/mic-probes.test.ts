import { describe, expect, test } from 'vitest'
import { parseMacProbe, parsePactl, parseWindowsRegistry } from './mic-probes'

describe('parseMacProbe', () => {
  test('reads the helper output', () => {
    const output = '[{"pid":1692,"identifier":"us.zoom.xos"}]\n'

    expect(parseMacProbe(output)).toEqual([{ pid: 1692, identifier: 'us.zoom.xos' }])
  })

  test('returns nothing for output that is not the expected JSON', () => {
    expect(parseMacProbe('')).toEqual([])
    expect(parseMacProbe('{"pid":1}')).toEqual([])
    expect(parseMacProbe('[{"pid":"x"}]')).toEqual([])
  })
})

describe('parsePactl', () => {
  test('reads the application behind each recording stream', () => {
    const output = JSON.stringify([
      {
        index: 42,
        properties: {
          'application.name': 'ZOOM VoiceEngine',
          'application.process.binary': 'zoom',
          'application.process.id': '8123'
        }
      },
      { index: 43, properties: { 'application.name': 'Firefox' } }
    ])

    expect(parsePactl(output)).toEqual([
      { pid: 8123, identifier: 'zoom ZOOM VoiceEngine' },
      { pid: null, identifier: 'Firefox' }
    ])
  })

  test('returns nothing when there are no streams or the output is unreadable', () => {
    expect(parsePactl('[]')).toEqual([])
    expect(parsePactl('Connection failure: Connection refused')).toEqual([])
  })
})

describe('parseWindowsRegistry', () => {
  const BASE =
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone'

  test('lists the programs whose microphone session has not stopped yet', () => {
    const output = [
      `${BASE}\\NonPackaged\\C:#Program Files#Zoom#bin#Zoom.exe`,
      '    LastUsedTimeStart    REG_QWORD    0x1dc5d2a6b3f0a10',
      '    LastUsedTimeStop    REG_QWORD    0x0',
      '',
      `${BASE}\\NonPackaged\\C:#Program Files#Mozilla Firefox#firefox.exe`,
      '    LastUsedTimeStart    REG_QWORD    0x1dc5d2a6b3f0a10',
      '    LastUsedTimeStop    REG_QWORD    0x1dc5d2b00000000',
      '',
      `${BASE}\\MSTeams_8wekyb3d8bbwe`,
      '    LastUsedTimeStart    REG_QWORD    0x1dc5d2a6b3f0a10',
      '    LastUsedTimeStop    REG_QWORD    0x0',
      ''
    ].join('\r\n')

    expect(parseWindowsRegistry(output)).toEqual([
      { pid: null, identifier: 'C:\\Program Files\\Zoom\\bin\\Zoom.exe' },
      { pid: null, identifier: 'MSTeams_8wekyb3d8bbwe' }
    ])
  })

  test('returns nothing when no program is using the microphone', () => {
    expect(parseWindowsRegistry('')).toEqual([])
    expect(parseWindowsRegistry(`${BASE}\\NonPackaged\r\n`)).toEqual([])
  })
})
