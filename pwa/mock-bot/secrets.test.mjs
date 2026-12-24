// What nobody may read stays hidden: the mock bot's list of secret options is the app's, and each way to type one is covered.
import { describe, expect, it } from 'vitest'
import { describe as shownByTheApp, SECRET_OPTIONS as THE_APPS } from '../src/api/refusal.ts'
import { createAudit } from './audit.mjs'
import { describe as shownByTheMockBot } from './core.mjs'
import { SECRET_OPTIONS } from './secrets.mjs'

const logged = (args) => {
  const audit = createAudit()
  audit.record(args, null, { exitCode: 0, error: null })
  return audit.run([]).output
}

it('is the same list as the app’s', () => expect([...SECRET_OPTIONS].sort()).toEqual([...THE_APPS].sort()))

describe.each(SECRET_OPTIONS)('the value of %s', (option) => {
  it.each([
    ['after a space', [option, 'hush']],
    ['after =', [`${option}=hush`]],
    ['after :', [`${option}:hush`]],
  ])('%s is hidden by the mock bot, its log and the app', (_, typed) => {
    const args = ['trading', 'start', ...typed, '--json']

    expect(shownByTheMockBot(args)).not.toContain('hush')
    expect(shownByTheApp(args)).toBe(shownByTheMockBot(args))
    expect(logged(args)).toContain('***')
    expect(logged(args)).not.toContain('hush')
  })
})
