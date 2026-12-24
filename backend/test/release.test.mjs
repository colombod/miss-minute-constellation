import {test} from 'node:test'
import assert from 'node:assert/strict'
import {change,next} from '../lib/outbox.ts'
import {collect,reflect,respond,style} from '../lib/review.mjs'

test('outbox reload preserves completed order and rejects stale or out-of-order receipts',()=>{
  let q={items:[],closed:[]}
  for(const key of ['first','second']){
    assert.ok(change(q,key,'begin'))
    assert.ok(change(q,key,'finish',key))
  }
  q=JSON.parse(JSON.stringify(q))
  assert.equal(next(q).key,'first')
  assert.equal(change(q,'second','ack'),false)
  assert.ok(change(q,'first','ack'))
  assert.equal(change(q,'first','finish','duplicate'),false)
  assert.equal(next(q).key,'second')
  assert.ok(change(q,'second','ack'))
  assert.equal(next(q),undefined)
})

test('tasks survive learning reset and the proposed preference needs a reviewed decision',async()=>{
  const j={}
  respond(j,{journal:'add',body:'read tomorrow'})
  collect(j,'Make that answer shorter')
  collect(j,'Please stay concise')
  await reflect(j,async rows=>({summary:'Reviewed tasks',evidence:rows.map(({id})=>({id,mode:'short'}))}))
  assert.equal(style(j),'')
  respond(j,{journal:'accept'},'wrong')
  assert.equal(style(j),'')
  const review=respond(j,{journal:'review'})
  respond(j,{journal:'accept'},review.review)
  assert.equal(style(j),'keep answers brief')
  respond(j,{journal:'reset'})
  assert.equal(style(j),'')
  assert.match(respond(j,{journal:'briefing'}).line,/read tomorrow/)
  respond(j,{journal:'complete',number:1})
  assert.equal(respond(j,{journal:'tasks'}).line,'No open tasks.')
})
