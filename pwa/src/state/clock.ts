import { useConnections } from './connections.ts'

/** How far the open demo is ahead of the device: the days its visitor skipped. Nothing outside the demo. */
const ahead = () => {
  const { connections, activeId } = useConnections.getState()
  return connections.find((connection) => connection.id === activeId)?.demo?.skipped ?? 0
}

/** What time it is for the person: the device's, and in the demo the days they skipped on top. For what a screen says about dates. */
export const personNow = () => Date.now() + ahead()
