import { useId, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAction, useBot } from '../../api/bot.ts'
import { cmd } from '../../api/commands.ts'
import { Section } from '../../components/ui.tsx'
import { fmtMoney } from '../../format.ts'
import { Badge, Banner, Button, Card, Change, DataTable, EmptyState, PageHeader, useOpenedForm, type Column } from '../../shared/ui/index.ts'
import { ClientRead } from '../portfolio/ClientRead.tsx'
import { usePortfolio, type AccountPortfolio } from '../portfolio/portfolio.ts'
import { addedId, readiness, useClients, type Client } from './clients.ts'
import { useChange } from './useChange.ts'

/** A client's accounts as one line: "10,472.72 EUR", or each in its own currency (they are not added up). */
const values = (client: Client, portfolios: AccountPortfolio[]) =>
  client.accounts.map((login) => portfolios.find((p) => p.login === login)).filter((p): p is AccountPortfolio => p?.value != null)

type Change = ReturnType<typeof useChange>['change']

/** Changes a client's name; it opens below the list, in the name. */
function EditClient({ client, change, busy, onClose }: { client: Client; change: Change; busy: string | null; onClose: () => void }) {
  const id = useId()
  const { place, first } = useOpenedForm()
  const [name, setName] = useState(client.name)
  const changed = name.trim() !== '' && name.trim() !== client.name

  async function save(event: FormEvent) {
    event.preventDefault()
    if (changed && (await change('rename', cmd.clientRename(client.id, name.trim())))) onClose()
  }

  return (
    <div ref={place}>
      <Card title={`Edit ${client.name}`}>
        <form className="k-form" onSubmit={save}>
          <div className="k-field">
            <label htmlFor={id}>Client’s name</label>
            <input ref={first} id={id} className="k-input" value={name} maxLength={100} required onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="k-row">
            <Button type="submit" variant="primary" busy={busy === 'rename'} disabled={!changed}>
              Save
            </Button>
            <Button variant="quiet" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}

/** Asks in the client's own row, saying what goes and what stays. */
function ConfirmDelete({ client, change, busy, onClose }: { client: Client; change: Change; busy: string | null; onClose: () => void }) {
  const people = client.people.length ? ` ${client.people.join(', ')} can still sign in, but will see no account.` : ''
  const accounts = client.accounts.length ? ` ${client.accounts.join(', ')} and its strategies keep running.` : ''
  return (
    <div className="k-row" role="group" aria-label={`Delete ${client.name}?`}>
      <span className="k-hint">{`Deletes the client and its limits for good.${people}${accounts}`}</span>
      <Button variant="danger" busy={busy === 'delete'} disabled={busy !== null} onClick={() => void change('delete', cmd.clientDelete(client.id)).then(onClose)}>
        Delete for good
      </Button>
      <Button variant="quiet" disabled={busy !== null} onClick={onClose}>
        Keep
      </Button>
    </div>
  )
}

/** Adds a client by name and opens their page, where people and accounts are linked. */
function AddClient() {
  const id = useId()
  const run = useAction()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Give the client a name.')
    setBusy(true)
    setError(null)
    try {
      const result = await run(['clients', 'add', name.trim(), '--json'], { invalidate: ['clients'] })
      const added = addedId(result)
      setName('')
      if (added != null) navigate(`/clients/${added}`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Add a client">
      <form className="k-row" onSubmit={add} noValidate>
        <div className="k-field k-grow">
          <label htmlFor={id}>Name</label>
          <input id={id} className="k-input" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
        </div>
        <Button type="submit" variant="primary" busy={busy}>
          Add client
        </Button>
      </form>
      {error ? (
        <p className="k-field-error" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
      <p className="k-hint">Then link the person who signs in for them and their managed account at the broker.</p>
    </Card>
  )
}

/**
 * The fund's clients (docs/fund-app-redesign-plan.md, section 7): one row each, with their accounts' value and this
 * month's return (deposits left out), who signs in for them, and what is still missing, in words.
 */
export default function ClientsList() {
  const clients = useClients()
  const portfolio = usePortfolio()
  const portfolios = portfolio.data?.parsed.ok ? portfolio.data.parsed.value : []
  const owner = (useBot().connection?.person?.role ?? 'owner') === 'owner'
  const { change, busy, error, done } = useChange()
  // One client at a time is being edited, or asked about before deleting it.
  const [open, setOpen] = useState<{ client: Client; to: 'edit' | 'delete' } | null>(null)
  const close = () => setOpen(null)

  const actions = (client: Client) =>
    open?.to === 'delete' && open.client.id === client.id ? (
      <ConfirmDelete client={client} change={change} busy={busy} onClose={close} />
    ) : (
      <div className="k-row">
        <Button variant="quiet" disabled={busy !== null} onClick={() => setOpen({ client, to: 'edit' })} aria-label={`Edit ${client.name}`}>
          Edit
        </Button>
        {owner ? (
          <Button variant="quiet" disabled={busy !== null} onClick={() => setOpen({ client, to: 'delete' })} aria-label={`Delete ${client.name}`}>
            Delete
          </Button>
        ) : null}
      </div>
    )

  const columns: Column<Client>[] = [
    {
      key: 'name',
      header: 'Client',
      card: 'title',
      // What is still missing goes with the name, the one column that never scrolls out of sight.
      render: (c) => {
        const ready = readiness(c, portfolios)
        return (
          <span className="k-cell-stack">
            <Link to={`/clients/${c.id}`}>{c.name}</Link>
            <Badge tone={ready.tone}>{ready.words}</Badge>
          </span>
        )
      },
    },
    { key: 'accounts', header: 'Accounts', wrap: true, render: (c) => (c.accounts.length ? c.accounts.join(', ') : '–') },
    {
      key: 'value',
      header: 'Value',
      align: 'right',
      render: (c) => values(c, portfolios).map((p) => fmtMoney(p.value, p.currency ?? '')).join(', ') || '–',
    },
    {
      key: 'month',
      header: 'This month',
      align: 'right',
      render: (c) => {
        const shown = values(c, portfolios)
        return shown.length === 1 ? <Change kind="percent" value={shown[0]!.returns.month == null ? null : shown[0]!.returns.month * 100} /> : '–'
      },
    },
    { key: 'people', header: 'Signs in', render: (c) => (c.people.length ? c.people.join(', ') : '–') },
  ]

  return (
    <Section>
      <div className="k-stack">
        <PageHeader title="Clients" meta="Each client’s managed accounts, who signs in for them, and what is still missing. Returns leave deposits out." />
        {portfolio.error && !portfolio.data ? <Banner tone="warn" title="Values could not be loaded">{portfolio.error.message}</Banner> : null}
        {error ? <Banner tone="error" title={error} /> : done ? <Banner tone="ok" title={done} /> : null}
        <ClientRead query={clients} what="clients">
          {(all) =>
            all.length ? (
              <DataTable surface="paper" columns={columns} rows={all} rowKey={(c) => String(c.id)} caption="The fund’s clients" actions={actions} pinActions />
            ) : (
              <Card>
                <EmptyState title="No client yet">Add the first one below, then link the person who signs in and their managed account.</EmptyState>
              </Card>
            )
          }
        </ClientRead>
        {open?.to === 'edit' ? <EditClient key={open.client.id} client={open.client} change={change} busy={busy} onClose={close} /> : null}
        <AddClient />
      </div>
    </Section>
  )
}
