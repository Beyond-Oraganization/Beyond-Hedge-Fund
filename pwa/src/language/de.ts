import { joined } from './words.ts'

export default joined(import.meta.glob('./words/*.de.json', { eager: true, import: 'default' }))
