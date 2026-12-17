import { z } from 'zod'

// The CSP allows no eval. Without this, zod probes for it with `new Function('')` when it builds an object
// schema, which the browser reports as a CSP violation even though zod catches the error. Import zod from here
// only: any screen may be the first to load it, and the setting must be in place before the first schema.
z.config({ jitless: true })

export { z }
