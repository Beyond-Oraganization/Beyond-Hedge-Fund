import { useId, useState, type FormEvent } from 'react'
import { cmd } from '../../api/commands.ts'
import { Banner, Button, Card, DataTable, type Column } from '../../shared/ui/index.ts'
import { brokerLabel } from '../accounts/brokers.ts'
import { beforeDataSources, symbolMeant, useDataSources, useSymbols, type DataSource } from '../accounts/sources.ts'

type Act = (key: string, args: string[]) => Promise<boolean>

/** "XAUUSD trades XAUTUSDT", with Remove for the owner. */
function Links({ source, owner, busy, act }: { source: DataSource; owner: boolean; busy: string | null; act: Act }) {
  if (!source.links.length) return <span className="k-hint">{source.from ? 'Matched by the bot' : '–'}</span>
  return (
    <span className="k-cell-stack">
      {source.links.map((link) => {
        const key = `unmap:${source.login}:${link.data}`
        return (
          <span key={link.data} className="k-row">
            <span>
              {link.data} → {link.traded}
            </span>
            {owner ? (
              <Button variant="quiet" busy={busy === key} disabled={busy !== null} onClick={() => void act(key, cmd.dataSourceUnmap(source.login, link.data))} aria-label={`Remove the link ${link.data} to ${link.traded} of ${source.login}`}>
                Remove
              </Button>
            ) : null}
          </span>
        )
      })}
    </span>
  )
}

/** Links a symbol of the signals to the one an account trades, for the few the bot does not match by itself. */
function LinkForm({ sources, busy, act }: { sources: DataSource[]; busy: string | null; act: Act }) {
  const id = useId()
  const [login, setLogin] = useState(sources[0]?.login ?? '')
  const [data, setData] = useState('')
  const [traded, setTraded] = useState('')
  const [error, setError] = useState<string | null>(null)
  const source = sources.find((s) => s.login === login) ?? sources[0]!
  const read = useSymbols(source.login)
  const theirs = useSymbols(source.from)
  const ownSymbols = read.data?.parsed.ok ? read.data.parsed.value : []
  const dataSymbols = theirs.data?.parsed.ok ? theirs.data.parsed.value : []

  async function link(event: FormEvent) {
    event.preventDefault()
    if (!data.trim() || !traded.trim()) return setError('Give both symbols.')
    setError(null)
    if (await act('map', cmd.dataSourceMap(source.login, symbolMeant(data, dataSymbols), symbolMeant(traded, ownSymbols)))) {
      setData('')
      setTraded('')
    }
  }

  return (
    <form className="k-form" onSubmit={link} noValidate>
      <div className="k-row">
        <div className="k-field k-grow">
          <label htmlFor={`${id}-login`}>Account</label>
          <select id={`${id}-login`} className="k-input" value={source.login} onChange={(event) => setLogin(event.target.value)}>
            {sources.map((s) => (
              <option key={s.login} value={s.login}>
                {s.login}
              </option>
            ))}
          </select>
        </div>
        <div className="k-field k-grow">
          <label htmlFor={`${id}-data`}>On the signals of</label>
          <input id={`${id}-data`} className="k-input" list={`${id}-data-list`} value={data} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XAUUSD" onChange={(event) => setData(event.target.value)} />
          <datalist id={`${id}-data-list`}>
            {dataSymbols.map((s) => (
              <option key={s.symbol} value={s.symbol} label={s.instrument} />
            ))}
          </datalist>
        </div>
        <div className="k-field k-grow">
          <label htmlFor={`${id}-traded`}>It trades</label>
          <input id={`${id}-traded`} className="k-input" list={`${id}-traded-list`} value={traded} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XAUTUSDT" onChange={(event) => setTraded(event.target.value)} />
          <datalist id={`${id}-traded-list`}>
            {ownSymbols.map((s) => (
              <option key={s.symbol} value={s.symbol} label={s.instrument} />
            ))}
          </datalist>
        </div>
      </div>
      {error ? <p className="k-field-error">{error}</p> : null}
      <div className="k-row">
        <Button type="submit" variant="secondary" busy={busy === 'map'} disabled={busy !== null}>
          Link the symbols
        </Button>
      </div>
    </form>
  )
}

/**
 * Where each managed account's signals come from (Beyond-Bot-Bybit ADR 0011): its own broker, or another managed account's, so a
 * Bybit account can run the fund's gold strategy on cTrader's candles and trade its own gold. The owner changes it, which counts
 * for the sessions started from then on; staff see it. Not shown for a bot from before data sources.
 */
export function SignalSources({ owner, busy, act }: { owner: boolean; busy: string | null; act: Act }) {
  const query = useDataSources()
  if (beforeDataSources(query.error)) return null
  if (query.error) return <Banner tone="error" title="Where the signals come from could not be read">{query.error.message}</Banner>
  const sources = query.data?.parsed.ok ? query.data.parsed.value : []
  // One account has nobody else's candles to read.
  if (sources.length < 2) return null

  const name = (login: string) => {
    const broker = sources.find((s) => s.login === login)?.broker
    return broker ? `${login} (${brokerLabel(broker)})` : `${login} (not open)`
  }
  const columns: Column<DataSource>[] = [
    { key: 'login', header: 'Account', card: 'title', render: (s) => <strong>{s.login}</strong> },
    { key: 'broker', header: 'Trades at', render: (s) => (s.broker ? brokerLabel(s.broker) : 'Not open') },
    {
      key: 'from',
      header: 'Signals from',
      render: (s) =>
        owner ? (
          <select
            className="k-input k-input-small"
            aria-label={`Signals of ${s.login} come from`}
            value={s.from ?? ''}
            disabled={busy !== null}
            onChange={(event) => void act(`source:${s.login}`, cmd.dataSourceSet(s.login, event.target.value || null))}
          >
            <option value="">Its own broker</option>
            {sources
              .filter((other) => other.login !== s.login)
              .map((other) => (
                <option key={other.login} value={other.login}>
                  {name(other.login)}
                </option>
              ))}
          </select>
        ) : s.from ? (
          name(s.from)
        ) : (
          'Its own broker'
        ),
    },
    { key: 'links', header: 'Linked symbols', wrap: true, render: (s) => <Links source={s} owner={owner} busy={busy} act={act} /> },
    // Only while a session still reads what was set when it started.
    ...(sources.some((s) => s.sessionsOnAnotherSource.length)
      ? [{ key: 'earlier', header: 'On the earlier source', wrap: true, render: (s: DataSource) => (s.sessionsOnAnotherSource.length ? s.sessionsOnAnotherSource.join(', ') : 'None') }]
      : []),
  ]
  const routed = sources.filter((s) => s.from)

  return (
    <Card title="Where the signals come from">
      <p className="k-hint">
        An account can trade on another account’s prices: its strategies read that broker’s candles, and the orders still go to its own. A Bybit account then runs the gold strategy on cTrader’s XAUUSD and trades XAUUSDT. A change counts for strategies started from then on.
      </p>
      <DataTable surface="paper" columns={columns} rows={sources} rowKey={(s) => s.login} caption="Where each account’s signals come from" />
      {owner && routed.length ? (
        <>
          <p className="k-hint">The bot matches the symbols by itself. Link two only when a start says none matches, or to trade another one.</p>
          <LinkForm sources={routed} busy={busy} act={act} />
        </>
      ) : null}
    </Card>
  )
}
