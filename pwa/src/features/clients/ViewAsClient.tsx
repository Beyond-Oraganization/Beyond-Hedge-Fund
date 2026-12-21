import { Fragment } from 'react'
import { useParams } from 'react-router'
import { Section } from '../../components/ui.tsx'
import { useMyAccounts } from '../../hooks/accounts.ts'
import { useTitle } from '../../hooks/env.ts'
import { Banner, ButtonLink } from '../../shared/ui/index.ts'
import { ClientRead } from '../portfolio/ClientRead.tsx'
import { TradingAccount } from '../account/MyAccount.tsx'
import { HomeView } from '../portfolio/Home.tsx'
import { useClients } from './clients.ts'

/**
 * A client's Home and trading accounts as they see them (plan, section 7: "view as client"), so staff and the client talk
 * about the same screen. It shows what staff read for that client's accounts; the client's own sign-in sees the same numbers.
 * Laid out as the client's own pages are: Home in the narrow column, each account in full-width sections under it.
 * Nothing here closes a position: staff do that from Trading.
 */
export default function ViewAsClient() {
  const { id } = useParams()
  const clients = useClients()
  const client = clients.data?.parsed.ok ? clients.data.parsed.value.find((c) => String(c.id) === id) : undefined
  const { nameOf } = useMyAccounts()
  const several = (client?.accounts.length ?? 0) > 1
  useTitle(client ? `${client.name} as client` : 'View as client')
  return (
    <>
      <Section>
        <div className="k-stack k-narrow">
          <h1 className="vh">{client ? `${client.name}’s Home` : 'A client’s Home'}</h1>
          <ClientRead query={clients} what="clients">
            {() =>
              client ? (
                <>
                  <Banner tone="info" title={`You are seeing what ${client.name} sees`} action={<ButtonLink to={`/clients/${client.id}`}>Back to the client</ButtonLink>}>
                    Their Home, on their phone. Nothing here changes anything.
                  </Banner>
                  <HomeView only={client.accounts} preview />
                </>
              ) : (
                <Banner tone="warn" title={`No client ${id ?? ''}`} action={<ButtonLink to="/clients">All clients</ButtonLink>} />
              )
            }
          </ClientRead>
        </div>
      </Section>
      {client?.accounts.map((login) => (
        <Fragment key={login}>
          <Section>
            <h2 className="h2">{several ? nameOf(login) : `Trading account ${login}`}</h2>
          </Section>
          <TradingAccount login={login} name={several ? nameOf(login) : null} preview />
        </Fragment>
      ))}
    </>
  )
}
