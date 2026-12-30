import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translator } from './translator.ts'

/** The files of words, made up here: the real ones are read by guards.node.test.ts. */
const files = vi.hoisted(() => ({ first: {} as Record<string, string> | Promise<never>, rest: {} as Record<string, string> | Promise<Record<string, string>>, broken: false, restAsked: false }))
const UK_FIRST = { 'Sign in': 'Вхід', 'Sign in (button)': 'Увійти', 'New here? <link>Try the demo</link>': 'Вперше тут? <link>Спробуйте демо</link>', '<b>Stop {0}?</b> It won’t open new trades.': '<b>Зупинити {0}?</b> Нових угод не буде.' }
const UK_REST = { Today: 'Сьогодні', 'A budget of {0} {1} is more than your largest here, {2} {3}{4}.': 'Бюджет {0} {1} більший за дозволений вам тут: {2} {3}{4}.' }

async function fresh() {
  vi.resetModules()
  vi.doMock('./uk.first.json', async () => {
    if (files.broken) throw new Error('not there')
    return { default: await files.first }
  })
  vi.doMock('./uk.ts', async () => {
    files.restAsked = true
    return { default: await files.rest }
  })
  vi.doMock('./bot-sentences.json', () => ({
    default: [{ pattern: 'A budget of {0} {1} is more than your largest here, {2} {3}{4}.', gaps: ['#,0.00', null, '#,0.00', null, null] }],
  }))
  return await import('./index.ts')
}

beforeEach(() => Object.assign(files, { first: UK_FIRST, rest: UK_REST, broken: false, restAsked: false }))
afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
  document.documentElement.lang = 'en'
})

describe('one language’s translator', () => {
  const uk = translator('uk', { '{0} trades open': '{0, plural, one {# відкрита угода} few {# відкриті угоди} many {# відкритих угод} other {# відкритої угоди}}', 'Stop {0}?': 'Зупинити {0}?' })

  it('counts as each language does: 21 is one for a Ukrainian and many for a Pole', () => {
    expect([1, 2, 5, 21, 22, 1.5].map((n) => uk.t`${n} trades open`)).toEqual(['1 відкрита угода', '2 відкриті угоди', '5 відкритих угод', '21 відкрита угода', '22 відкриті угоди', '1,5 відкритої угоди'])
    const pl = translator('pl', { '{0} trades open': '{0, plural, one {# otwarta transakcja} few {# otwarte transakcje} many {# otwartych transakcji} other {# otwartej transakcji}}' })
    expect(pl.t`${21} trades open`).toBe('21 otwartych transakcji')
  })
  it('says English for what is missing, and tells', () => {
    const heard: string[] = []
    const it = translator('pl', {}, (key) => heard.push(key))
    expect(it.t`Nobody wrote ${'this'}`).toBe('Nobody wrote this')
    expect(heard).toEqual(['Nobody wrote {0}'])
  })
  it('never makes an element of what it was not given', () => {
    const { rich } = translator('uk', { 'Hello {0}': '<img src=x onerror=alert(1)><script>x</script> {0}' })
    expect(render(<p>{rich()`Hello ${'<b>you</b>'}`}</p>).container.querySelectorAll('img, script, b, strong')).toHaveLength(0)
  })
})

describe('the app’s language', () => {
  it('says English as it is written, braces and all, and counts it', async () => {
    const { t } = await fresh()
    expect(t`Stop ${'Gold'}?`).toBe('Stop Gold?')
    expect(t.as('button')`Sign in`).toBe('Sign in')
    expect(t`a {brace} ${1}`).toBe('a {brace} 1')
  })

  it('has the first words at once and the others soon after, without drawing again', async () => {
    const { allWords, startIn, t, useLanguage } = await fresh()
    let drawn = 0
    useLanguage.subscribe(() => drawn++)
    await startIn('uk')
    expect([t`Sign in`, t.as('button')`Sign in`]).toEqual(['Вхід', 'Увійти'])
    await allWords()
    expect(t`Today`).toBe('Сьогодні')
    expect(drawn).toBe(1)
    expect([document.documentElement.lang, useLanguage.getState().language]).toEqual(['uk', 'uk'])
  })

  it('leaves the other words alone while the first screen appears, when nothing asks for them', async () => {
    vi.useFakeTimers()
    const { startIn, t } = await fresh()
    await startIn('uk')
    await vi.advanceTimersByTimeAsync(900)
    expect(files.restAsked).toBe(false)
    await vi.advanceTimersByTimeAsync(100)
    vi.useRealTimers()
    await vi.waitFor(() => expect(t`Today`).toBe('Сьогодні'))
  })

  it('asks for them at once for a page that needs them', async () => {
    vi.useFakeTimers()
    const { allWords, startIn, t } = await fresh()
    await startIn('uk')
    await allWords()
    expect(t`Today`).toBe('Сьогодні')
  })

  it('goes on in English when the words do not come', async () => {
    vi.useFakeTimers()
    files.first = new Promise<never>(() => {})
    const { startIn, t, useLanguage } = await fresh()
    const started = startIn('uk')
    await vi.advanceTimersByTimeAsync(3000)
    await started
    expect([t`Sign in`, useLanguage.getState().language]).toEqual(['Sign in', 'en'])
  })

  it('takes the other words whenever they come, though a page waits for them only so long', async () => {
    vi.useFakeTimers()
    let arrive = (_: Record<string, string>) => {}
    files.rest = new Promise((done) => (arrive = done))
    const { allWords, startIn, t } = await fresh()
    await startIn('uk')
    const waited = allWords()
    await vi.advanceTimersByTimeAsync(3000)
    await waited
    expect(t`Today`).toBe('Today')
    arrive(UK_REST)
    vi.useRealTimers()
    await vi.waitFor(() => expect(t`Today`).toBe('Сьогодні'))
  })

  it('keeps the language on screen when another cannot be loaded, and says so', async () => {
    files.broken = true
    const { changeLanguage, useLanguage } = await fresh()
    expect(await changeLanguage('uk')).toBe(false)
    expect(useLanguage.getState().language).toBe('en')
  })

  it('goes on in English when the words cannot be loaded', async () => {
    files.broken = true
    const { startIn, t } = await fresh()
    await startIn('uk')
    expect(t`Sign in`).toBe('Sign in')
  })

  it('says what the bot said once its sentences are there, and leaves English alone', async () => {
    const limit = 'A budget of 1,000.50 EUR is more than your largest here, 800.00 EUR (40% of the 2,000.00 EUR balance).'
    const { allWords, changeLanguage, say, startIn } = await fresh()
    expect(say(limit)).toBe(limit)
    await startIn('uk')
    await allWords()
    expect(say('A budget of 1,000.50 EUR is more than your largest here, 800.00 EUR.').replace(/\u00a0/g, ' ')).toBe('Бюджет 1 000,50 EUR більший за дозволений вам тут: 800,00 EUR.')
    expect(say('The broker said no.')).toBe('The broker said no.')
    await changeLanguage('en')
    expect(say(limit)).toBe(limit)
  })

  it('remembers the last choice when two are made quickly', async () => {
    const { changeLanguage, useLanguage } = await fresh()
    const slow = changeLanguage('uk')
    const quick = changeLanguage('en')
    expect(await Promise.all([slow, quick])).toEqual([false, true])
    expect(useLanguage.getState().language).toBe('en')
  })

  it('puts elements where the translation has them', async () => {
    const { changeLanguage, rich } = await fresh()
    const line = () => render(<p>{rich({ link: (text) => <a href="#/demo">{text}</a> })`New here? <link>Try the demo</link>`} {rich()`<b>Stop ${'Gold'}?</b> It won’t open new trades.`}</p>).container.innerHTML
    expect(line()).toBe('<p>New here? <a href="#/demo">Try the demo</a> <strong>Stop Gold?</strong> It won’t open new trades.</p>')
    await changeLanguage('uk')
    expect(line()).toBe('<p>Вперше тут? <a href="#/demo">Спробуйте демо</a> <strong>Зупинити Gold?</strong> Нових угод не буде.</p>')
  })
})
