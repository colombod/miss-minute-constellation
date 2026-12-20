import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {LiveTurns} from '../lib/live-turn.mjs'
import {voiceAnswer,eventAction,heard} from '../lib/events.ts'
import {route} from '../lib/wrath.ts'

const agents=['Envy','Flask']
const receipt='OK, I passed that on to Envy.'
function inbox(){
  let state={items:[]}
  const key=randomUUID()
  const publish={op:'publish',key,kind:'question',text:'Which color?'}
  eventAction(state,'Envy',publish)
  assert.ok(heard(state,key,agents))
  const store={load:async()=>structuredClone(state),save:async q=>{state=q}}
  const mic={source:'mic',questionKey:key,current:()=>true,draft:()=>assert.fail('unexpected draft')}
  const reply=(text,opts={})=>voiceAnswer(text,store,{...mic,...opts},agents)
  const status=(agent='Envy')=>eventAction(state,agent,{op:'status',key})
  return {key,store,mic,reply,status}
}
test('bare answer belongs only to the automatic question, named answer can resume manually',async()=>{
  for(const [text,auto] of [['Orange',true],['Tell Envy orange',true],['Tell Envy, orange',false]]){
    const {reply,status}=inbox()
    assert.equal(await reply(text,auto?{}:{questionKey:undefined}),receipt)
    assert.equal(status().answer.toLowerCase(),'orange')
    assert.throws(()=>status('Flask'))
    assert.match(await reply('Blue'),/Nothing sent/)
    assert.equal(status().answer.toLowerCase(),'orange')
  }
})
test('unrelated, stale, interrupted and mismatched turns cannot post a reply',async()=>{
  const {reply,status,store}=inbox()
  for(const [text,opts] of [
    ['Orange',{questionKey:undefined}],['Orange',{questionKey:randomUUID()}],
    ['Orange',{current:()=>false}],['Orange',{source:'model'}],['Cancel'],['Stop'],
    ['Never mind'],['Tell Flask orange'],['Tell NV orange'],['Tell Envy to send mail'],
    ['Ask Flask to do it'],['Confirm send'],['Send it'],['Confirm reply'],['x'.repeat(221)]
  ]){
    assert.notEqual(await reply(text,opts),receipt)
    assert.equal(status().state,'played',text)
  }
  const q=await store.load()
  q.items[0].heard=Date.now()-121000
  await store.save(q)
  assert.match(await reply('Orange'),/Nothing sent/)
  assert.equal(status().state,'expired')
})
test('a failed store never yields a successful spoken receipt',async()=>{
  const {store,reply,status}=inbox()
  store.save=async()=>{throw Error('conflicting update')}
  assert.match(await reply('Orange'),/could not verify delivery/)
  assert.equal(status().state,'played')
})
test('only the first mic turn gets the event, and a fresh instruction still needs approval',async t=>{
  const before=process.env.MINUTE_AGENTS
  t.after(()=>{if(before===undefined)delete process.env.MINUTE_AGENTS;else process.env.MINUTE_AGENTS=before})
  process.env.MINUTE_AGENTS='Envy,Flask'
  const {key,store,status}=inbox()
  let out={},lines=[]
  const box={events:store,privateRoute:true,recipients:agents,load:async()=>out,save:async s=>{out=s}}
  const turns=new LiveTurns({questionKey:key,route,box,log:()=>{},report:(_,line)=>lines.push(line),remember:async()=>{}})
  const say=async text=>{
    turns.input(text,0)
    turns.tick(2000,false)
    await new Promise(resolve=>setImmediate(resolve))
  }
  await say('Cancel')
  await say('Orange')
  assert.equal(status().state,'played')
  assert.deepEqual(lines,['OK, nothing sent.'])
  await say('Tell Envy to check my schedule')
  assert.equal(out.job.phase,'draft')
  assert.match(lines.at(-1),/Confirm send/)
  assert.equal(status().state,'played')
  await say('Tell Envy orange')
  assert.equal(status().answer,'orange')
  assert.equal(lines.at(-1),receipt)
  assert.equal(out.job.phase,'draft')
})
