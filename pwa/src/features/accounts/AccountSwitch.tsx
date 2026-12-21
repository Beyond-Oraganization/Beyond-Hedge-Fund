import { useId } from 'react'
import { Segmented } from '../../components/Field.tsx'

/**
 * One of a client's accounts, picked by its name: which one a page shows (`all` adds all of them, as null), or which one a
 * strategy trades on (nothing is picked until the client does).
 */
export function AccountSwitch({ legend, logins, nameOf, value, onChange, all = false, disabled }: {
  legend: string
  logins: string[]
  nameOf: (login: string) => string
  value: string | null
  onChange: (login: string | null) => void
  all?: boolean
  disabled?: boolean
}) {
  const name = useId()
  return (
    <Segmented
      name={name}
      legend={legend}
      value={all ? (value ?? '') : value}
      onChange={(login) => onChange(login || null)}
      options={[...(all ? [{ value: '', label: 'All' }] : []), ...logins.map((login) => ({ value: login, label: nameOf(login) }))]}
      disabled={disabled}
    />
  )
}
