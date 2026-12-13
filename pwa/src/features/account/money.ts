import { arrow, fmtSignedMoney } from '../../format.ts'

/** A signed amount with its arrow: "▲ +12.30 EUR". */
export const signedMoney = (value: number | null | undefined, currency: string) => `${arrow(value)}${fmtSignedMoney(value, currency)}`
