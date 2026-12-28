import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFERED } from '../language/offered.ts'
import { pick } from '../language/pick.ts'
import { useConnections, type Connection } from '../state/connections.ts'
import { chooseLanguage, takeLanguage } from './language.ts'

const spoken = vi.hoisted(() => ({ onScreen: 'en', change: vi.fn<(to: string) => Promise<boolean>>(), run: vi.fn() }))
vi.mock('../language/index.ts', () => ({ changeLanguage: spoken.change, useLanguage: { getState: () => ({ language: spoken.onScreen }) } }))
vi.mock('../api/bot.ts', () => ({ queueFor: () => ({ run: spoken.run }) }))

const sam = { id: 'fund', demo: false, person: { login: 'sam', role: 'staff' } } as unknown as Connection
const KEPT = 'beyond-bot:language'

beforeEach(() => {
  spoken.onScreen = 'en'
  spoken.change.mockReset().mockResolvedValue(true)
  spoken.run.mockReset()
  useConnections.setState({ connections: [sam], activeId: sam.id, keys: { [sam.id]: 'key' } })
})
afterEach(() => localStorage.clear())

describe('choosing a language', () => {
  it('keeps it on the device and tells the fund', async () => {
    await chooseLanguage('pl')
    expect([localStorage.getItem(KEPT), spoken.run.mock.calls[0]![0]]).toEqual(['pl', ['me', '--language=pl', '--json']])
  })

  it('saves nothing when the change did not happen', async () => {
    spoken.change.mockResolvedValue(false)
    await chooseLanguage('pl')
    expect([localStorage.getItem(KEPT), spoken.run.mock.calls.length]).toEqual([null, 0])
  })
})

describe('at a sign-in', () => {
  it('does not take English for the choice when the words of the chosen language never came', async () => {
    localStorage.setItem(KEPT, 'uk')
    await takeLanguage(sam, null)
    expect([localStorage.getItem(KEPT), spoken.run.mock.calls[0]![0], spoken.change.mock.calls[0]![0]]).toEqual(['uk', ['me', '--language=uk', '--json'], 'uk'])
  })
})

describe('somebody who cannot choose yet', () => {
  const carol = { id: 'fund', demo: false, person: { login: 'carol', role: 'client' } } as unknown as Connection
  const offered = OFFERED as Record<string, 'staff' | 'everyone'>
  const ukrainianPhone = () => pick({ search: '', hash: '' } as Location, ['uk-UA'])
  afterEach(() => {
    offered['uk'] = 'staff'
  })

  it('has none recorded, so the phone decides on the day another is offered', async () => {
    await takeLanguage(carol, null)
    expect([spoken.run.mock.calls.length, localStorage.getItem(KEPT)]).toEqual([0, null])
    offered['uk'] = 'everyone'
    expect(ukrainianPhone()).toBe('uk')
  })

  it('is not left with the choice of whoever used the device before', async () => {
    localStorage.setItem(KEPT, 'de')
    spoken.onScreen = 'de'
    await takeLanguage(carol, null)
    expect([spoken.change.mock.calls[0]![0], localStorage.getItem(KEPT)]).toEqual(['en', null])
  })

  it('keeps what the fund already holds for them', async () => {
    await takeLanguage(carol, 'en')
    expect(localStorage.getItem(KEPT)).toBe('en')
  })
})
