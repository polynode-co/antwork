#!/usr/bin/env node
/**
 * Encode the access lists for NEXT_PUBLIC_ACCESS_LISTS (src/lib/access-lists.ts).
 *
 *   npm run access-lists:encode < lists.json
 *
 * lists.json is an object with any of: internalEmails, devAllowedUsers,
 * gatedTesterEmails, scopeReviewUids, facebookUnifiedTesterUids,
 * instagramUnifiedTesterUids, connectIntentUids. Prints the .env line.
 * Deployed environments get the same value from the infrastructure repo.
 */
import { readFileSync } from 'node:fs'

const lists = JSON.parse(readFileSync(0, 'utf8'))
process.stdout.write(`NEXT_PUBLIC_ACCESS_LISTS=${Buffer.from(JSON.stringify(lists)).toString('base64')}\n`)
