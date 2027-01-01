import { createHash } from 'node:crypto'

// Stable local identifiers for records that can be observed through different sources.
export const digest = (value) => createHash('sha256').update(value).digest('hex')
