import {signCaller} from '../lib/eve-auth.mjs'
// Synthetic principals. Explicitly invoked, billable, never part of npm test.
import {begin,eveUrl} from '../lib/eve.mjs'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const key=readFileSync(new URL('../../.private/eve-signing.token',import.meta.url),'utf8').trim()
const a=randomBytes(16).toString('hex'), b=randomBytes(16).toString('hex')
const r=await fetch(eveUrl+'/eve/v1/session',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',redirect:'error'})
console.log('Anonymous',r.status)
assert.equal(r.status,401)
async function ask(id,message){
  const {delivery,session}=await begin(id,message,AbortSignal.timeout(55000),key)
  const result=await delivery.result({signal:AbortSignal.timeout(55000)})
  console.log('Result',result.status,result.error?.code,result.reply?.slice(0,160))
  assert.equal(result.status,'completed')
  return {session,answer:result.reply.toLowerCase()}
}
const q='How many minutes are in two hours? Answer with the number only.'
const {answer,session}=await ask(a,q)
assert.ok(answer.includes('120'))
const other=await ask(b,q)
const stream=eveUrl+'/eve/v1/session/'+encodeURIComponent(session.state.sessionId)+'/stream?startIndex=0&follow=false'
for(const signed of [signCaller(b,key),signCaller(b,key,undefined,'stream:'+other.session.state.sessionId)]){
  const res=await fetch(stream,{headers:{authorization:'Bearer '+signed},redirect:'error'})
  console.log('Cross-session access',res.status)
  await res.body.cancel()
  assert.ok([401,403,404].includes(res.status))
}
console.log('PASS reasoning and stream isolation')
