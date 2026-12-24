import {measure} from './client.mjs'
import {probe} from './jev.mjs'
import assert from 'node:assert/strict'
const roster=['River','Juniper','Violet']
const cases=[
 ['Then, tell River to check the garden lights','message','River'],
 ['What? Stop. Ask Juniper to check the bakery schedule','message','Juniper'],
 ['Would you mind getting Violet to check the mailbox?','message','Violet'],
 ['Please give River a new task: draft a picnic plan','task','River'],
 ['Start a huddle with Juniper and River about the trip','huddle','Juniper'],
 ['Has River replied yet?','status'],
 ['Why can’t you send a message to Juniper?','access'],
 ['Don’t ask Violet about the parcel','none'],
 ['I said “tell River the time” as an example','none'],
 ['If the rain stops, tell River to go','none'],
 ['Ask him to check again','clarify'],
 ['How long until sunrise?','none']
]
const live=process.argv.includes('--live')
if(live)assert(process.env.TYPESAFE_API_KEY)
for(const [text,action,peer] of cases){
  const {request,decode}=probe(text,roster)
  const answer=choice=>({choice,confidence:1})
  for(const dest of ['unknown','p999','__proto__']){
    assert.equal(decode({answers:{action:answer('message'),destination:answer(dest),authorize:{noul:1},body:answer('s1')}}).eligible,false)
  }
  if(!live)continue
  const {raw,ms}=await measure(request)
  const result=decode(raw)
  console.log(JSON.stringify({text,expected:action,peer,...result,model:raw.model,ms,usage:raw.usage}))
}
if(!live)console.log('Offline checks passed. No model requests.')
