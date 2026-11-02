// What to chase today in the distribution ledger (src/lib/distribution/listings.ts):
// pending listings whose follow-up date has passed, then the top of the backlog.
// Usage: npm run listings:due [-- YYYY-MM-DD]
import { listingsDue } from '../src/lib/distribution/listings.ts'

const today = process.argv[2] ?? new Date().toISOString().slice(0, 10)
const { due, next } = listingsDue(today)

console.log(`Due on or before ${today}:`)
if (due.length === 0) console.log('  nothing')
for (const l of due) console.log(`  ${l.followUpAt}  ${l.name} (${l.status})\n              ${l.nextStep}`)

console.log('\nNext in the backlog:')
for (const l of next) console.log(`  #${l.priority}  ${l.name}\n       ${l.nextStep}`)
