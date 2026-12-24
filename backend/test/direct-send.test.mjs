import {liveConversation} from '../lib/live.mjs'
import {EventEmitter} from 'node:events'
import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {route,workerAction} from '../lib/wrath.ts'
import {LiveTurns} from '../lib/live-turn.mjs'

const agents='Alphonse Edward Envy Flask Gluttony Greed Hawkeye Lust Maes Olivier Pride Roy Sloth Winry Wrath'.split(' ')
const flush=()=>new Promise(resolve=>setImmediate(resolve))
function setup(){
  const policy={bindings:agents.map(name=>({name,pin:crypto.randomUUID(),label:name,huddle:name.toLowerCase()})),roster:[...agents],outgoing:[...agents],incoming:[],at:Math.floor(Date.now()/1000),quiet:''}
  let state={},writes=0
  const lines=[]
  const box={privateRoute:true,directory:async()=>policy,load:async()=>structuredClone(state),
    save:async next=>{
      assert.equal(next.version,state.version)
      state={...next,version:String(++writes)}
    }}
  function session(){
    const turns=new LiveTurns({route,box,log:()=>{},remember:async()=>{},report:(_,line)=>lines.push(line)})
    const say=async (text,{heard=true,spoken}={})=>{
      const before=lines.length
      turns.input(text,0)
      turns.tick(3100,false)
      await flush()
      if(lines.length>before){
        turns.output(spoken??lines.at(-1),3200)
        turns.tick(4400,heard)
        return lines.at(-1)
      }
    }
    return {turns,say}
  }
  return {box,policy,session,...session(),get job(){return state.job},get writes(){return writes}}
}

for(const scenario of ['missing','normal','no-notice','late'])test('only settle a rendered reply, '+scenario,async t=>{
  const missing=scenario==='missing'
  let available=scenario!=='late'
  t.mock.timers.enable({apis:['Date'],now:100000})
  const s=setup(),spoken=[],closed=[]
  const socket=Object.assign(new EventEmitter(),{socket:new EventEmitter(),send(){},close(){}})
  const live=liveConversation({scoped:true,adaptive:true,duplex:true,create:()=>socket,box:s.box,route,
    plan:async user=>({action:user.startsWith('Ask')?'message_agent':'list_agents',targets:['Roy'],body:'what is the current state?'}),
    readReply:async key=>{assert.equal(key,s.job.id);if(available)return 'Roy replied. Ready.'},
    settle:key=>closed.push(key),log:()=>{},send:async()=>({}),gate:{reset(){},push:pcm=>({pcm})},
    narrate:async line=>{spoken.push(line);if(scenario==='no-notice'&&spoken.length===1)return;return {pcm:Buffer.alloc(960*12,8),turn:{assistant:line}}}})
  t.after(()=>live.close())
  const emit=(type,delta)=>socket.emit('event',{type:'session.'+type,delta})
  emit('started')
  emit('input_transcript.delta','Ask Roy Mustang what is the current state?')
  let previous=false
  const late=scenario==='late'
  for(let i=0;i<(late?950:450);i++){
    if(late&&[190,390].includes(i))emit('input_transcript.delta','Can you message Roy?')
    if(late&&i===510){
      assert.deepEqual(closed,[])
      assert.equal(s.writes,1)
      available=true
    }
    t.mock.timers.tick(20)
    const frame=Buffer.alloc(961)
    if(previous&&!(missing&&spoken.length===2))frame[0]=2
    const flags=live.step(frame)[0]
    assert.equal(flags&4,0)
    previous=!!(flags&1)
    if(i%10===0)await flush()
  }
  assert.deepEqual(spoken,['Queued for Roy.',...(late?Array(2).fill('Messaging is enabled for Roy.'):[]),'Roy replied. Ready.'])
  assert.deepEqual(closed,missing?[]:[s.job.id])
  emit('input_transcript.delta','Can you message Roy?')
  t.mock.timers.tick(3500)
  live.step(Buffer.alloc(961))
  await flush()
  assert.equal(spoken.at(-1),'Messaging is enabled for Roy.')
  assert.equal(s.writes,1)
})

const task=(...targets)=>({action:targets.length>1?'start_huddle':'request_agent_task',targets,body:'Check both lighthouse logs.'})
const mic={source:'mic',current:()=>true,sending(){},queued(){}}
const proof=job=>({v:2,op:'claim',id:job.id,digest:createHash('sha256').update(job.message).digest('hex')})
test('arbitrary authorized names and a changed directory work without rebuilding',async()=>{
  for(const name of [...agents,'AnyNewPeer']){
    const s=setup()
    if(!agents.includes(name)){
      s.policy.outgoing.push(name)
      s.policy.roster.push(name)
      s.policy.bindings.push({name,pin:crypto.randomUUID(),label:name})
    }
    await route(task(name),s.box,mic,'Please ask '+name+' to check.',s.policy)
    const job=s.job
    assert.equal(job.recipient,name)
    assert.equal(JSON.parse(job.message).action,'request_agent_task')
    assert.equal(await workerAction({...proof(job),digest:'wrong'},s.box),null)
    assert.deepEqual(await workerAction(proof(job),s.box),{id:job.id,v:2})
    assert.equal(await workerAction(proof(job),s.box),null)
    await workerAction({op:'finish',id:job.id,reply:'Ready'},s.box)
    assert.equal(s.job.phase,'done')
  }
})
test('partial participant lists, missing pins, denial, duplicate and stale decisions never dispatch',async()=>{
  for(const [names,user] of [[['Roy'],'Tell Rory'],[['Roy'],'Ask Roy to huddle with Hawkeye'],
    [['Roy','Roy'],'Roy'],[['Roy','Missing'],'Roy and Missing'],[['Roy'],'Tell him']]){
    const s=setup()
    await route(task(...names),s.box,mic,user,s.policy)
    assert.equal(s.writes,0)
  }
  for(const change of ['pin','huddle','outgoing','at']){
    const s=setup()
    const submit=()=>route(task('Roy','Hawkeye'),s.box,mic,'Ask Roy and Hawk Eye.',s.policy)
    await submit()
    const job=s.job
    assert.equal(job.participants.length,2)
    await submit()
    assert.equal(s.writes,1)
    if(change==='outgoing')s.policy.outgoing=['Roy']
    else if(change==='at')s.policy.at=1
    else s.policy.bindings.find(p=>p.name==='Hawkeye')[change]='other'
    assert.equal(await workerAction(proof(job),s.box),null)
  }
})
test('only a current turn with a unique heard reply may use implicit focus',async()=>{
  for(const peers of [[],['Roy'],['Roy','Hawkeye']]){
    const s=setup()
    await route(task('Roy'),s.box,{...mic,heard:{peers}},'Tell him to proceed.',s.policy)
    assert.equal(s.writes,peers.length===1?1:0)
  }
})
test('a new turn supersedes a slow proposal before dispatch',async()=>{
  const s=setup()
  let resolve
  s.turns.plan=()=>new Promise(r=>{resolve=r})
  s.turns.input('Ask Roy',0)
  s.turns.tick(4000,true)
  await flush()
  s.turns.input('Actually stop')
  resolve(task('Roy'))
  await flush()
  assert.equal(s.writes,0)
})
test('a job remains accepted past the old deadline and can finish after disconnect',async t=>{
  t.mock.timers.enable({apis:['Date'],now:100000})
  const s=setup()
  await route(task('Roy'),s.box,mic,'Ask Roy',s.policy)
  await workerAction(proof(s.job),s.box)
  s.turns.close()
  t.mock.timers.tick(3600000)
  assert.match(await route({action:'get_task_status',targets:[]},s.box),/accepted/)
  await workerAction({op:'finish',id:s.job.id,reply:'Verified'},s.box)
  assert.equal(s.job.reply,'Verified')
})

const madrid='Roy said, “Madrid is the capital of Spain.” Hawkeye said, “The capital of Spain is Madrid.”'
const plain=madrid.replace(/[“”]/gu,'')
for(const mode of ['plain','quoted','missing-peer','wrong-city','failed','interrupted']){
  test('two-peer readback on the original Live call: '+mode,async t=>{
    t.mock.timers.enable({apis:['Date'],now:100000})
    const s=setup(),closed=[],events=[],requests=[],contexts=[]
    const socket=Object.assign(new EventEmitter(),{socket:new EventEmitter(),send(){},close(){}})
    const live=liveConversation({scoped:true,adaptive:true,duplex:true,create:()=>socket,box:s.box,route,
      plan:async (user,dir,context)=>{
        contexts.push(context)
        return contexts.length===1?{...task('Roy','Hawkeye'),body:'Capital of Spain'}:{action:'list_agents',targets:['Roy']}
      },
      readReply:async id=>{assert.equal(id,s.job.id);return madrid},
      log:event=>events.push(event),settle:key=>closed.push(key),send:async()=>({}),gate:{reset(){},push:pcm=>({pcm})},
      narrate:async line=>{
        let assistant=line
        if(line===plain){
          requests.push(line)
          if(mode==='quoted')assistant=madrid.replace(/[“”]/gu,'"')
          if(mode==='failed'||mode==='missing-peer'&&requests.length===1)assistant=plain.split(' Hawkeye')[0]
          if(mode==='wrong-city'&&requests.length===1)assistant=plain.replace('Madrid','Lisbon')
          if(mode==='interrupted')live.close()
        }
        return {pcm:Buffer.alloc(960*12,8),turn:{assistant}}
      }})
    t.after(()=>live.close())
    const say=delta=>socket.emit('event',{type:'session.input_transcript.delta',delta})
    socket.emit('event',{type:'session.started'})
    say('Huddle with Roy and Hawkeye about the capital of Spain.')
    let previous=false
    for(let i=0;i<600;i++){
      if(i===350)say('Can I contact Roy?')
      t.mock.timers.tick(20)
      const frame=Buffer.alloc(961)
      if(previous)frame[0]=2
      previous=!!(live.step(frame)[0]&1)
      if(i%10===0)await flush()
      if(mode==='interrupted'&&requests.length)break
    }
    const verified=!['failed','interrupted'].includes(mode)
    assert.equal(requests.length,['missing-peer','wrong-city','failed'].includes(mode)?2:1)
    assert.equal(s.writes,1)
    assert.deepEqual(closed,verified?[s.job.id]:[])
    assert.equal(events.includes('agent reply played'),verified)
    assert.equal(events.includes('huddle saved for inbox'),mode==='failed')
    assert.deepEqual(contexts[1]?.heard,verified?{peers:['Roy','Hawkeye'],reply:madrid}:undefined)
  })
}
