import { joined } from './words.ts'

export default joined(import.meta.glob('./words/*.pl.json', { eager: true, import: 'default' }))
