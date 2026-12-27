import {liveConversation,speechSections} from '../lib/live.mjs'
import {EventEmitter} from 'node:events'
import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {route,workerAction} from '../lib/wrath.ts'
import {holdTicks} from '../lib/provisional.mjs'
import {LiveTurns} from '../lib/live-turn.mjs'

const agents='Alphonse Edward Envy Flask Gluttony Greed Hawkeye Lust Maes Olivier Pride Roy Sloth Winry Wrath'.split(' ')
const flush=()=>new Promise(resolve=>setImmediate(resolve))

test('an unclear interruption never assumes the user wanted an agent',async()=>{
  const s=setup()
  const line=await route({action:'clarify',targets:[]},s.box,undefined,'Stop. The color...')
  assert.doesNotMatch(line,/agent|ask who|send/i)
  assert.equal(s.writes,0)
})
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
    return {turns,say,lines}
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


test('a superseded proposal cannot speak, dispatch or report a failed follow-up',async()=>{
  const s=setup(),events=[]
  s.turns.log=line=>events.push(line)
  s.turns.plan=async(user,dir,context,signal)=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason))
  })
  s.turns.input('Check the harbor.',0)
  s.turns.tick(3100,false)
  await flush()
  s.turns.input('Actually stop.',4000)
  await flush()
  assert.deepEqual(events,[])
  assert.deepEqual(s.lines,[])
  assert.equal(s.writes,0)
})

const longReply='Roy replied. '+('The harbor opens at 9:15 and closes at 10:30. '.repeat(7)).trim()
test('long peer speech preserves every word and time across sections',()=>{
  const parts=speechSections(longReply)
  assert.ok(parts.length>1)
  assert.equal(parts.join(' '),longReply)
  assert.ok(parts.every(p=>p.includes('9:15')&&p.includes('10:30')))
})
for(const incoming of [false,true])for(const mode of ['speech','tap','disconnect','complete',...(incoming?[]:['status'])]){
  test((incoming?'Auto Live ':'manual Live ')+'long peer readback with a delayed next section: '+mode,async t=>{
    t.mock.timers.enable({apis:['Date'],now:100000})
    const s=setup(),sockets=[],closed=[],events=[],contexts=[],spoken=[]
    const parts=speechSections(longReply)
    const create=()=>{
      const socket=Object.assign(new EventEmitter(),{socket:new EventEmitter(),send(){},close(){}})
      sockets.push(socket)
      return socket
    }
    let resume,onset=false
    const key=crypto.randomUUID(),cuts=[]
    const live=liveConversation({opening:incoming?{key,text:longReply,participants:['Roy']}:undefined,scoped:true,adaptive:true,duplex:true,create,box:s.box,route,
      plan:async (user,dir,context)=>{
        contexts.push(context)
        if(!incoming&&contexts.length===1)return task('Roy')
        if(mode==='status'&&contexts.length===2)return {action:'get_task_status',targets:['Roy']}
        return {action:'list_agents',targets:['Roy']}
      },
      readReply:async key=>{
        assert.equal(key,s.job.id)
        if(mode==='status')return
        return longReply
      },
      log:e=>events.push(e),settle:(key,cut=false)=>{cuts.push(cut);closed.push(key)},send:async()=>({}),
      gate:{reset(){},push:pcm=>({pcm,onset})},
      narrate:async line=>{
        spoken.push(line)
        if(line===parts[1]&&!resume)await new Promise(r=>{resume=r})
        return {pcm:Buffer.alloc(960*24,parts.includes(line)?5:3),turn:{assistant:line}}
      }})
    t.after(()=>live.close())
    const emit=(type,delta)=>sockets.at(-1).emit('event',{type:'session.'+type,delta})
    let previous=false,peerFrames=0
    async function tick(request=false,tap=false){
      t.mock.timers.tick(20)
      const frame=Buffer.alloc(961)
      frame[0]=tap?1:previous?2:0
      const [flags,pcm]=live.step(frame,undefined,frame[0],request?1:8)
      previous=!!(flags&1)
      if(previous&&pcm[0]===5)peerFrames++
      await flush()
      return flags
    }
    emit('started')
    if(!incoming)emit('input_transcript.delta','Ask Roy to check the harbor.')
    for(let i=0;i<350&&!peerFrames;i++){
      if(i===175&&mode==='status'){
        await workerAction(proof(s.job),s.box)
        await workerAction({op:'finish',id:s.job.id,reply:longReply.slice('Roy replied. '.length)},s.box)
        emit('input_transcript.delta','What did Roy say?')
      }
      await tick()
    }
    if(incoming){
      assert.equal(contexts.length,0)
      assert.equal(spoken[0],parts[0])
    }
    assert.equal(peerFrames,1)
    assert.ok(resume)
    assert.deepEqual(closed,[])
    if(mode==='complete'){
      // An echo transcript arriving during a provisional mute must not
      // consume the result. Only new mic evidence can confirm the cut.
      assert.ok((await tick(true))&8)
      // The unacknowledged first offer was muted and must be replayed once.
      peerFrames--
      emit('input_transcript.delta','Check the harbor.')
      assert.deepEqual(closed,[])
      assert.ok(!events.includes('agent reply interrupted'))
    }
    if(mode==='speech'||mode==='tap'){
      if(mode==='speech'){
        assert.ok((await tick(true))&8)
        onset=true
        await tick()
        onset=false
      }else await tick(false,true)
      assert.equal(sockets.length,2)
      emit('started')
      assert.ok(events.includes('agent reply interrupted'))
      assert.ok(!events.includes(incoming?'inbox live played':'agent reply played'))
      assert.deepEqual(closed,[incoming?key:s.job.id])
    }else if(mode==='disconnect'){
      await live.close()
      resume()
      await flush()
      assert.deepEqual(closed,[])
      assert.equal(spoken.length,incoming?2:3)
      return
    }else{
      for(let i=0;i<holdTicks+60&&peerFrames<24;i++)await tick()
      assert.equal(peerFrames,24)
      assert.deepEqual(closed,[])
    }
    resume()
    await flush()
    for(let i=0;i<200;i++)await tick()
    const complete=mode==='complete'||mode==='status'
    assert.equal(peerFrames,complete?24*parts.length:1)
    assert.equal(events.includes(incoming?'inbox live played':'agent reply played'),complete)
    assert.deepEqual(closed,[incoming?key:s.job.id])
    emit('input_transcript.delta','Who can I contact?')
    for(let i=0;i<320;i++)await tick()
    assert.equal(spoken.at(-1),'Messaging is enabled for Roy.')
    assert.equal(peerFrames,complete?24*parts.length:1)
    assert.deepEqual(contexts.at(-1).heard,complete?{peers:['Roy'],reply:longReply}:undefined)
    assert.deepEqual(cuts,[!complete])
    assert.equal(s.writes,incoming?0:mode==='status'?3:1)
  })
}

for(const persisted of [true,false]){
  test('Auto Live waits for a durable question receipt before binding a spoken answer '+persisted,async t=>{
    t.mock.timers.enable({apis:['Date'],now:100000})
    const key=crypto.randomUUID(),s=setup(),received=[],context=[]
    const socket=Object.assign(new EventEmitter(),{socket:new EventEmitter(),send(){},close(){}})
    let release
    const receipt=new Promise(r=>{release=r})
    const live=liveConversation({scoped:true,adaptive:true,duplex:true,create:()=>socket,box:s.box,
      opening:{key,text:'When?',question:true,participants:[]},
      settle:id=>{assert.equal(id,key);return receipt},
      plan:async(user,dir,c)=>{assert.equal(c.heard,undefined);context.push(c.boundQuestion);return {action:'reply_to_agent',body:user}},
      route:async(plan,box,mic)=>{received.push(mic.questionKey);return 'Recorded.'},
      log:()=>{},send:async()=>({}),gate:{reset(){},push:pcm=>({pcm})},
      readReply:async()=>{assert.fail('opening must not poll a job')},
      narrate:async line=>({pcm:Buffer.alloc(960*12,8),turn:{assistant:line}})})
    t.after(()=>live.close())
    const emit=(type,delta)=>socket.emit('event',{type:'session.'+type,delta})
    let previous=false
    async function frames(n){
      for(let i=0;i<n;i++){
        t.mock.timers.tick(20)
        const frame=Buffer.alloc(961)
        frame[0]=previous?2:0
        previous=!!(live.step(frame)[0]&1)
        await flush()
      }
    }
    emit('started')
    await frames(90)
    emit('input_transcript.delta','Tomorrow')
    await frames(120)
    assert.deepEqual(received,[])
    release(persisted)
    await frames(90)
    assert.deepEqual(received,persisted?[key]:[])
    assert.deepEqual(context,persisted?[true]:[])
  })
}

test('private role assignment selects the configured delegate without naming anyone, with independent grants',async()=>{
  for(const mode of ['valid','invented','unrelated','revoked','changed','message','changed before claim','no mic']){
    const s=setup()
    const name=s.policy.outgoing.at(-1)
    const assignment='For lighthouse inspections immediately delegate to '+name+'.'
    s.policy.routing={revision:9,instructions:'Use the local directory. '+assignment}
    const observed=structuredClone(s.policy)
    const plan={...task(name),assignment:2}
    if(mode==='invented')plan.assignment=3
    if(mode==='unrelated')plan.assignment=1
    if(mode==='revoked')s.policy.outgoing.pop()
    if(mode==='changed')s.policy.routing.revision++
    if(mode==='message')plan.action='message_agent'
    await route(plan,s.box,mode==='no mic'?undefined:mic,'Give me a lighthouse inspection.',observed)
    if(mode==='valid'||mode==='changed before claim'){
      const job=s.job
      assert.equal(job.recipient,name)
      assert.ok(!job.message.includes(assignment))
      if(mode!=='valid')s.policy.routing.revision++
      assert.equal(!!await workerAction(proof(job),s.box),mode==='valid')
    }else assert.equal(s.writes,0,mode)
  }
})

test('role-only delegation binds a fresh receiving role and both organization revisions',async()=>{
  for(const change of ['none','receiver revision','sender revision','no task','revoked before claim','message only']){
    const s=setup(),name='Islander'
    const voice='phone',work='partner'
    const role={id:'coast',name:'Station reports',domain:'Harbors',purpose:'Check harbor notices.'}
    const binding={name,label:'Islander North',pin:crypto.randomUUID(),task:{via:[work],revision:3,roles:[role]}}
    const organization={config:4,revision:7,roles:[
      {...role,id:voice,channel:'voice'},{...role,id:work,channel:'tasks'}],
      relationships:[{peer:name,send:true,receive:false,details:false,roles:[voice,work]}]}
    Object.assign(s.policy,{roster:[name],outgoing:[name],bindings:[binding],organization})
    const observed=structuredClone(s.policy)
    if(change==='receiver revision')binding.task.revision++
    if(change==='sender revision')organization.revision++
    if(change==='no task'||change==='message only')delete binding.task
    const plan=change==='message only'?task(name):{...task(name),assignment:1}
    await route(plan,s.box,mic,change==='message only'?'Ask Islander for the report.':'Check the harbor notices.',observed)
    if(!['none','revoked before claim'].includes(change)){
      assert.equal(s.writes,0,change)
      continue
    }
    assert.equal(s.job.recipient,name)
    assert.deepEqual(JSON.parse(s.job.message).participants[0].scope,[4,7,3])
    if(change==='revoked before claim')delete binding.task
    assert.equal(!!await workerAction(proof(s.job),s.box),change==='none')
  }
})

test('the role task tool offers only active private choices and binds evidence server-side',async()=>{
  const {decide}=await import('../lib/decision.mjs')
  const input={directory:[{name:'Any',label:'Any Peer',task:true,outgoing:true},
    {name:'Other',label:'Other',task:false,outgoing:true}],operator:[
      {peer:'Any',role:'Scheduling',id:5},{peer:'Other',role:'Writing',id:6}]}
  let args={role:'Scheduling (Any Peer)',body:'Draft a calendar.'}
  const client={responses:{create:async options=>{
    const tool=options.tools.find(t=>t.name==='request_assigned_task')
    if(!input.boundQuestion)assert.ok(!options.tools[0].parameters.properties.action.enum.includes('request_agent_task'))
    if(!input.boundQuestion)assert.deepEqual(tool.parameters.properties.role.enum,['Scheduling (Any Peer)'])
    else assert.equal(tool,undefined)
    return {status:'completed',output:[{type:'function_call',name:'request_assigned_task',arguments:JSON.stringify(args)}]}
  }}}
  const propose=()=>decide(input,()=>{},undefined,client)
  const p=await propose()
  assert.deepEqual(p.targets,['Any'])
  assert.equal(p.assignment,5)
  args.role='Writing (Other)'
  await assert.rejects(propose,/Unverified role/)
  input.boundQuestion=true
  await assert.rejects(propose,/Unverified role/)
})
