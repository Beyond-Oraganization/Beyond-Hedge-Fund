import { afterEach, describe, expect, it } from 'vitest'
import { offeredTo } from './offered.ts'
import { atSignIn, keep, kept, pick } from './pick.ts'

afterEach(() => localStorage.clear())
const at = (search = '', hash = '') => ({ search, hash }) as Location

describe('the language to start in', () => {
  it('is the one asked for in the address, this tab only', () => {
    expect(pick(at('?language=uk'), ['de-DE'])).toBe('uk')
    expect(pick(at('', '#/demo?language=pl'), ['de-DE'])).toBe('pl')
    expect(kept()).toBeNull()
  })
  it('then the one kept on this device, then the device’s own if everyone is offered it, then English', () => {
    keep('de')
    expect(pick(at(), ['pl-PL'])).toBe('de')
    localStorage.clear()
    // Polish is for staff still.
    expect(pick(at(), ['pl-PL', 'en-GB'])).toBe('en')
    expect(pick(at(), ['fr-FR'])).toBe('en')
    expect(pick(at('?language=ua'), ['fr-FR'])).toBe('en')
  })
  it('ignores a kept word that is no language', () => {
    localStorage.setItem('beyond-bot:language', 'ua')
    expect(kept()).toBeNull()
    expect(pick(at(), ['en-US'])).toBe('en')
  })
})

describe('whom a language is offered to', () => {
  it('shows staff all four and everybody else what is offered to all, plus the one on screen', () => {
    expect(offeredTo('owner', 'en')).toEqual(['en', 'uk', 'pl', 'de'])
    expect(offeredTo('staff', 'en')).toEqual(['en', 'uk', 'pl', 'de'])
    expect(offeredTo('client', 'en')).toEqual(['en'])
    expect(offeredTo(null, 'uk')).toEqual(['en', 'uk'])
  })
})

describe('at a full sign-in', () => {
  it('takes the person’s language', () => expect(atSignIn('pl', 'en', 'client')).toEqual({ language: 'pl', tell: false }))
  it('keeps the one on screen for a person the fund does not know the language of, and tells the fund', () => {
    expect(atSignIn(null, 'uk', 'staff')).toEqual({ language: 'uk', tell: true })
    expect(atSignIn(undefined, 'en', 'owner')).toEqual({ language: 'en', tell: true })
  })
  it('records none for somebody who is offered only one', () => expect(atSignIn(null, 'en', 'client')).toEqual({ language: 'en', tell: false }))
  it('gives English to somebody not offered the one on screen', () => expect(atSignIn(null, 'uk', 'client')).toEqual({ language: 'en', tell: false }))
})
