import { ScreenHead } from '../components/ScreenHead.tsx'
import { Section } from '../components/ui.tsx'
import { InstallHelp } from '../install/InstallHelp.tsx'
import { t } from '../language/index.ts'

export default function Install() {
  return (
    <>
      <ScreenHead kicker={t`Install`} title={t`Put Beyond Bot on this device.`} lead={t`Its own icon and window, a start without the network, updates in place. No app store.`} />
      <Section variant="alt">
        <div style={{ maxWidth: '44em' }}>
          <InstallHelp />
        </div>
      </Section>
    </>
  )
}
