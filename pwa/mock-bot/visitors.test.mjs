import { describe, expect, it } from 'vitest'
import { createClients } from './clients.mjs'
import { createPeople } from './people.mjs'
import { createVisitors } from './visitors.mjs'

/** The mock's visitors answer as the bot's do (Fund/DemoVisitors.cs in Beyond-Bot-Bybit). */
function setUp() {
  let now = Date.UTC(2026, 11, 21, 10), n = 0
  const people = createPeople(), clients = createClients((login) => people.roleOf(login))
  const visitors = createVisitors({ people, clients, newToken: () => `t${++n}`, now: () => now })
  const run = (...args) => visitors.run(['visitors', ...args, '--json'])
  const join = (email, mayWrite = 'no') => run('join', '--name=Anna Visitor', `--email=${email}`, `--may-write=${mayWrite}`).json?.token
  return { visitors, people, clients, run, join, later: (ms) => (now += ms), list: () => run('list').json }
}

describe('visitors', () => {
  it('counts one person once, whatever device they come from, and asks first', () => {
    const { run, join, later, list } = setUp()
    const token = join('Anna@Example.com', 'yes')
    join('ben@example.com')
    later(3600_000)
    expect(join('anna@example.com', 'yes')).not.toBe(token)
    run('ask', `--token=${token}`)
    expect(list().map(({ email, visits, mayWrite, askedAt }) => ({ email, visits, mayWrite, asked: Boolean(askedAt) }))).toEqual([
      { email: 'anna@example.com', visits: 2, mayWrite: true, asked: true },
      { email: 'ben@example.com', visits: 1, mayWrite: false, asked: false },
    ])
  })

  it('answers a token nobody has just as any other', () => {
    const { run, join } = setUp()
    const token = join('anna@example.com')
    for (const command of ['seen', 'ask', 'leave']) expect(run(command, '--token=bbv_nobody')).toEqual(run(command, `--token=${token}`))
  })

  it('makes a client of one, who then has a sign-in', () => {
    const { run, join, people, clients, visitors, list } = setUp()
    run('ask', `--token=${join('anna@example.com')}`)
    expect(visitors.asking()).toEqual(['Anna Visitor'])
    const { login, client } = run('promote', String(list()[0].id), '--login=anna', '--password=a-temporary-one').json
    expect(login).toBe('anna')
    expect(people.roleOf('anna')).toBe('client')
    expect(clients.run(['clients', 'list', '--json']).json.find((one) => one.id === client)).toMatchObject({ name: 'Anna Visitor', people: ['anna'] })
    expect(visitors.asking()).toEqual([])
    expect(run('promote', String(list()[0].id), '--login=anna2', '--password=a-temporary-one').exitCode).toBe(1)
  })

  it('forgets who left', () => {
    const { run, join, list } = setUp()
    run('leave', `--token=${join('anna@example.com')}`)
    expect(list()).toEqual([])
  })
})
