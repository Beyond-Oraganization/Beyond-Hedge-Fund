import { Link, useRouteError } from 'react-router'
import { Section } from '../components/ui.tsx'
import { useTitle } from '../hooks/env.ts'
import { say, t } from '../language/index.ts'

export function NotFound() {
  useTitle(t`Not found`)
  return (
    <Section ruled labelledBy="nf-title">
      <p className="kicker">{t`Error 404`}</p>
      <h1 className="title" id="nf-title">
        {t`This door leads nowhere.`}
      </h1>
      <p className="lead" style={{ marginTop: 16 }}>
        {t`The screen you asked for does not exist in Beyond Bot.`}
      </p>
      <div className="btn-row" style={{ marginTop: 32 }}>
        <Link to="/" className="btn btn-solid">
          {t`Back to the session`}
        </Link>
        <Link to="/console" className="btn btn-ghost">
          {t`Open the console`}
        </Link>
      </div>
    </Section>
  )
}

/** Shown if a screen fails to draw: the error, and a way back. */
export function Crashed() {
  const error = useRouteError() as Error | undefined
  return (
    <div className="page">
      <section className="sec dark" aria-labelledby="crash-title">
        <div className="wrap">
          <p className="kicker">{t`Something broke`}</p>
          <h1 className="title" id="crash-title">
            {t`This screen could not be drawn.`}
          </h1>
          <p className="lead on-band" style={{ marginTop: 16 }}>
            {t`Your bot is not affected: nothing was sent to it. Reloading usually helps.`}
          </p>
          {error?.message ? <pre className="block-text" style={{ marginTop: 24 }}>{say(error.message)}</pre> : null}
          <div className="btn-row" style={{ marginTop: 28 }}>
            <button type="button" className="btn btn-solid" onClick={() => location.reload()}>
              {t`Reload`}
            </button>
            <a href="#/" className="btn btn-ghost">
              {t`Back to the session`}
            </a>
          </div>
        </div>
      </section>
    </div>
  )
}
