import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHmac} from 'node:crypto'
import {nativeMemory} from '../lib/memory.mjs'
import {LiveTurns} from '../lib/live-turn.mjs'

test('a native command reaches only the signed, paired memory channel',async t=>{
  const env={...process.env}
  t.after(()=>{process.env=env})
  process.env.BLOB_READ_WRITE_TOKEN='test'
  process.env.TS_AUTHKEY='test'
  const id=randomUUID(),workspace='1'.repeat(32)
  const auth='Bearer mma1.miss-minute.'+workspace+'.fixture'
  const ask=(user,respond,caller=auth)=>nativeMemory(caller,workspace,id,user,undefined,respond)
  const answer=await ask({action:'remember',key:'flower',body:'violet'},async(url,{body,headers})=>{
    assert.equal(url,'https://miss-minute-constellation-agent.vercel.app/api/tunnel')
    const cmd=JSON.parse(body)
    assert.equal(cmd.kind,'memory')
    assert.equal(cmd.workspace,workspace)
    const key=createHmac('sha256',auth.slice(7)).update('miss-minute/native-memory/v1').digest()
    assert.equal(headers['X-Minute-Memory'],createHmac('sha256',key).update(body).digest('hex'))
    assert.ok(!JSON.stringify({headers,body}).includes('fixture'))
    return Response.json({id,line:'Saved in Constellation.'})
  })
  assert.equal(answer,'Saved in Constellation.')
  await assert.rejects(ask({action:'recall_memory',key:'fruit'},()=>Response.json({id:randomUUID(),line:'mango'})))
  await assert.rejects(ask({action:'recall_memory',key:'fruit'},assert.fail,'Bearer mma1.profile.'+workspace+'.fixture'))
  await assert.rejects(ask('Who are you?',assert.fail))
})

test('memory readback stays out of voice history and never becomes an agent reply',async()=>{
  let lookups=0, history=0
  const lines=[]
  const make=questionKey=>new LiveTurns({questionKey,box:{},plan:async()=>({action:"recall_memory"}),route:async()=>undefined,log:()=>{},
    memory:async()=>{lookups++;return 'mango'},remember:async()=>history++,
    report:async(_,line)=>lines.push(line)})
  for(const question of ['',randomUUID()]){
    const turns=make(question)
    turns.input('What is my test fruit?',0)
    turns.tick(2000,true)
    await new Promise(r=>setImmediate(r))
    if(!question){
      turns.output('mango',2200)
      turns.tick(4000,true)
    }
  }
  assert.deepEqual(lines,['mango','I could not verify that request.'])
  assert.equal(lookups,1)
  assert.equal(history,0)
})
