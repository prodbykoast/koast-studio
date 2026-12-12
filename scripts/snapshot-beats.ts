/**
 * Writes public/beats-snapshot.json from the live BeatStars feed: the last-resort fallback that
 * keeps /beats and every beat page from ever being empty. The build refreshes it too (vite.config.ts);
 * run this by hand (npm run snapshot:beats) to update the copy in the repo.
 */
import { writeFileSync } from 'node:fs'
import { fetchBeats } from '../src/beats/feed.ts'

const beats = await fetchBeats()
if (!beats.length) throw new Error('feed returned no beats: snapshot left unchanged')
writeFileSync(new URL('../public/beats-snapshot.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), beats }) + '\n')
console.log(`beats-snapshot.json: ${beats.length} beats`)
