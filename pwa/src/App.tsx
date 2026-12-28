import { QueryClientProvider } from '@tanstack/react-query'
import { lazy as onDemand, Suspense, type ComponentType, type ReactNode } from 'react'
import { createHashRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { queryClient } from './api/bot.ts'
import { Shell } from './app/Shell.tsx'
import { Skeleton } from './components/ui.tsx'
import { useLanguage, withWords } from './language/index.ts'
import { Crashed, NotFound } from './screens/NotFound.tsx'
// With the app, not on demand: it is what a first visit shows, and a second round trip would only delay it.
import SignIn from './screens/SignIn.tsx'

/** A page loaded on demand, with the language's words. */
const lazy = <T extends ComponentType>(load: () => Promise<{ default: T }>) => onDemand(withWords(load))

const Session = lazy(() => import('./screens/Session.tsx'))
const Trading = lazy(() => import('./screens/Trading.tsx'))
const Markets = lazy(() => import('./screens/Markets.tsx'))
const MarketDetail = lazy(() => import('./screens/MarketDetail.tsx'))
const Backtest = lazy(() => import('./screens/Backtest.tsx'))
const CombinedBacktest = lazy(() => import('./screens/CombinedBacktest.tsx'))
const Sweep = lazy(() => import('./screens/Sweep.tsx'))
const Orders = lazy(() => import('./screens/Orders.tsx'))
const Strategies = lazy(() => import('./screens/Strategies.tsx'))
const Console = lazy(() => import('./screens/Console.tsx'))
const System = lazy(() => import('./screens/System.tsx'))
const Settings = lazy(() => import('./screens/Settings.tsx'))
const Account = lazy(() => import('./screens/Account.tsx'))
const Connect = lazy(() => import('./screens/Connect.tsx'))
const Connections = lazy(() => import('./screens/Connections.tsx'))
const Install = lazy(() => import('./screens/Install.tsx'))
const Me = lazy(() => import('./screens/Me.tsx'))
const MyAccount = lazy(() => import('./features/account/MyAccount.tsx'))
// A client's places (docs/fund-app-redesign-plan.md, section 7).
const Home = lazy(() => import('./features/portfolio/Home.tsx'))
const Activity = lazy(() => import('./features/portfolio/Activity.tsx'))
const ClientStrategies = lazy(() => import('./features/menu/ClientStrategies.tsx'))
const MenuEditor = lazy(() => import('./features/menu/MenuEditor.tsx'))
const PublishedPage = lazy(() => import('./features/published/PublishedPage.tsx'))
const Statement = lazy(() => import('./features/statements/Statement.tsx'))
// The demo, for people who are not clients yet (src/demo).
const DemoStart = lazy(() => import('./demo/DemoStart.tsx'))
// Staff's Overview and clients (plan, section 7).
const Overview = lazy(() => import('./features/overview/Overview.tsx'))
const ClientsList = lazy(() => import('./features/clients/ClientsList.tsx'))
const ClientPage = lazy(() => import('./features/clients/ClientPage.tsx'))
const ViewAsClient = lazy(() => import('./features/clients/ViewAsClient.tsx'))
const VisitorsPage = lazy(() => import('./features/visitors/VisitorsPage.tsx'))
// The owner's and staff's Admin pages (plan, section 7).
const People = lazy(() => import('./features/admin/People.tsx'))
const Managed = lazy(() => import('./features/admin/Managed.tsx'))
const Audit = lazy(() => import('./features/admin/Audit.tsx'))
// The design kit's page: development builds only; a production build has neither the route nor its chunk.
const DesignPage = import.meta.env.DEV ? lazy(() => import('./shared/ui/DesignPage.tsx')) : null

const page = (node: ReactNode) => (
  <Suspense
    fallback={
      <section className="sec" aria-busy="true">
        <div className="wrap">
          <Skeleton lines={4} />
        </div>
      </section>
    }
  >
    {node}
  </Suspense>
)

/** Hash routes: GitHub Pages cannot rewrite deep links inside the app's folder. */
const router = createHashRouter([
  {
    element: <Shell />,
    errorElement: <Crashed />,
    children: [
      { index: true, element: page(<Session />) },
      { path: 'trading', element: page(<Trading />) },
      { path: 'markets', element: page(<Markets />) },
      { path: 'markets/:symbol/:interval', element: page(<MarketDetail />) },
      { path: 'backtest', element: page(<Backtest />) },
      { path: 'backtest/combined', element: page(<CombinedBacktest />) },
      { path: 'backtest/sweep', element: page(<Sweep />) },
      { path: 'orders', element: page(<Orders />) },
      { path: 'strategies', element: page(<Strategies />) },
      { path: 'console', element: page(<Console />) },
      { path: 'system', element: page(<System />) },
      { path: 'settings', element: page(<Settings />) },
      { path: 'account', element: page(<Account />) },
      { path: 'connect', element: page(<Connect />) },
      { path: 'connections', element: page(<Connections />) },
      { path: 'install', element: page(<Install />) },
      { path: 'signin', element: <SignIn /> },
      { path: 'demo', element: page(<DemoStart />) },
      { path: 'me', element: page(<Me />) },
      { path: 'my-account', element: page(<MyAccount />) },
      { path: 'home', element: page(<Home />) },
      { path: 'activity', element: page(<Activity />) },
      { path: 'my-strategies', element: page(<ClientStrategies />) },
      { path: 'me/statements/:month', element: page(<Statement />) },
      { path: 'menu', element: page(<MenuEditor />) },
      { path: 'published', element: page(<PublishedPage />) },
      { path: 'overview', element: page(<Overview />) },
      { path: 'clients', element: page(<ClientsList />) },
      { path: 'clients/:id', element: page(<ClientPage />) },
      { path: 'clients/:id/view', element: page(<ViewAsClient />) },
      { path: 'clients/:id/statements/:month', element: page(<Statement />) },
      { path: 'visitors', element: page(<VisitorsPage />) },
      { path: 'people', element: page(<People />) },
      { path: 'managed', element: page(<Managed />) },
      { path: 'audit', element: page(<Audit />) },
      ...(DesignPage ? [{ path: 'design', element: page(<DesignPage />) }] : []),
      { path: '*', element: <NotFound /> },
    ],
  },
])

export function App() {
  // The language is the key: a change draws every page again, and the sign-in stays. The page is never reloaded for it.
  const language = useLanguage((state) => state.language)
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider key={language} router={router} />
    </QueryClientProvider>
  )
}
