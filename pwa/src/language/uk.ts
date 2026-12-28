import { joined } from './words.ts'

export default joined(import.meta.glob('./words/*.uk.json', { eager: true, import: 'default' }))
