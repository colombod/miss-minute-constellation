// Confirm a cold Eve build cannot load a second store of personal preferences.
import assert from 'node:assert/strict'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
const root=new URL('../eve/agent/',import.meta.url)
const slots=new URL('memory/',root)
assert.deepEqual(existsSync(slots)?readdirSync(slots,{recursive:true}):[],[])
assert.match(readFileSync(new URL('instructions.md',root),'utf8'),/Constellation Instance owns all durable personal memory/)
assert.ok(existsSync(new URL('schedules/dream.ts',root)))
assert.ok(existsSync(new URL('channels/eve.ts',root)))
console.log('Eve reasoning, authentication and schedule retained without any profile writer')
