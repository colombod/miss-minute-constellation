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
  const policy={roster:[...agents],outgoing:[...agents],incoming:[],at:Math.floor(Date.now()/1000),quiet:''}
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

test('each current authorized agent can receive one clear voice command immediately',async()=>{
  for(const name of agents){
    const s=setup()
    assert.equal(await s.say('Tell '+name+', the train is late.'),'Queued for '+name+'.')
    assert.equal(s.writes,1)
    assert.equal(s.job.phase,'queued')
    assert.equal(s.job.recipient,name)
    assert.equal(s.job.message,'the train is late.')
    await s.say('Confirm send')
    await s.say('Tell Envy send it twice')
    assert.equal(s.writes,1)
    const claim={op:'claim',id:s.job.id,agents,digest:createHash('sha256').update(s.job.message).digest('hex')}
    const result=await workerAction(claim,s.box)
    assert.equal(result.recipient,name)
    assert.equal(await workerAction(claim,s.box),null)
  }
})
test('a question about a misheard name binds only the next answer in that call',async()=>{
  const s=setup()
  assert.equal(await s.say('Tell Enby, reply with blue river.'),'Did you mean Envy?')
  assert.equal(s.writes,0)
  await s.session().say('Yes')
  assert.equal(s.writes,0)
  assert.equal(await s.say('Yes.'),'Queued for Envy.')
  assert.equal(s.job.message,'reply with blue river.')
  assert.equal(s.writes,1)
})
test('corrections and unknown names require a clear permitted choice, with no default agent',async()=>{
  for(const [text,answer,name] of [['Tell Enby hello','No, I meant Flask.','Flask'],
    ['Tell Envy or Pride hello','Pride','Pride'],['Ask Xylophone hello','Edward','Edward'],['Tell my agent hello','Wrath','Wrath']]){
    const s=setup()
    assert.match(await s.say(text),/mean/)
    assert.equal(s.writes,0)
    assert.equal(await s.say(answer),'Queued for '+name+'.')
    assert.equal(s.job.message,'hello')
  }
  for(const answer of ['No','Cancel','Never mind','What is the time?']){
    const s=setup()
    await s.say('Tell Enby hello')
    await s.say(answer)
    await s.say('Yes')
    assert.equal(s.writes,0)
  }
})
test('a partial or interrupted question, expiry, changed mailbox or revoked grant cannot send',async()=>{
  for(const mode of ['partial','buffered','cut','expired','changed','revoked','offline','stale']){
    const s=setup()
    await s.say('Tell Enby hello',{heard:mode!=='buffered',spoken:mode==='partial'?'Did you':undefined})
    if(mode==='cut')s.turns.cut()
    if(mode==='expired')s.turns.draft.choice.at-=121000
    if(mode==='changed')await s.box.save({job:{id:'other',phase:'done'}})
    if(mode==='revoked')s.policy.outgoing=[]
    if(mode==='offline')s.box.privateRoute=false
    if(mode==='stale')s.policy.at-=151
    await s.say('Yes')
    assert.equal(s.writes,Number(mode==='changed'),mode)
  }
})
test('no send for quoted speech, status, no message, unavailable agents, ambiguity or non-mic input',async()=>{
  const s=setup()
  for(const text of ['Tell me about Envy','I heard tell Envy hello','What did Wrath say?',
       'Ask Wrath for an update','Tell Envy.','Tell Envy or Lust hello','Tell Envy, no, Pride, hello',
       'Tell Envy '+ 'a'.repeat(221),'Tell Enby hello','Cancel','Confirm send']){
    await s.say(text)
    assert.equal(s.writes,0,text)
  }
  await route('Tell Envy hello',s.box)
  for(const input of [{source:'model'},{current:()=>false},{questionKey:'bound'}]){
    await route('Tell Envy hello',s.box,{source:'mic',current:()=>true,...input})
  }
  s.policy.outgoing=['Wrath']
  await s.say('Tell Envy hello')
  assert.equal(s.writes,0)
})
test('exact command variants and directory updates take effect without redrafting',async()=>{
  for(const command of ['Ask Envy to reply with blue river','Please message Envy reply with blue river',
    'Send a message to Envy, reply with blue river','Hey Miss Minute, tell ENVY reply with blue river']){
    const s=setup()
    assert.equal(await s.say(command),'Queued for Envy.')
    assert.equal(s.job.message,'reply with blue river')
  }
  const s=setup()
  s.box.load=async()=>{s.turns.cut();return {}}
  await s.say('Tell Envy hello')
  assert.equal(s.writes,0)
})


test('scoped voice dispatch and clarification require a new mic turn with correct playback',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  for(const mode of ['direct','unclear','wrong prompt','missing receipt','failed announcement','lead-in']){
    const s=setup()
    const socket=new EventEmitter(),sent=[],lines=[]
    const create=()=>Object.assign(socket,{socket:new EventEmitter(),send:msg=>sent.push(msg),close(){}})
    const narrate=async line=>{
      lines.push(line)
      if(mode==='failed announcement')throw Error('TTS unavailable')
      return {pcm:Buffer.alloc(960*15,12),turn:{assistant:mode==='wrong prompt'?'Did you mean Wrath?':line}}
    }
    const live=liveConversation({scoped:true,duplex:true,adaptive:true,narrate,create,
      gate:{reset(){},push:pcm=>({pcm,onset:false,speaking:false})},box:s.box,route,
      log:()=>{},send:async()=>({history:[{user:'Tell Wrath hello',assistant:'OK'}]})})
    try{
      const emit=(type,delta)=>socket.emit('event',{type:'session.'+type,delta})
      emit('started')
      await flush()
      assert.ok(sent.some(m=>m.content?.includes('Envy, Flask')))
      assert.equal(s.writes,0)
      let previous=0
      const step=(ms=20)=>{
        t.mock.timers.tick(ms)
        const frame=Buffer.alloc(961)
        if(previous&&mode!=='missing receipt')frame[0]=2
        const flags=live.step(frame)[0]
        previous=flags&1
        if(mode==='failed announcement')assert.equal(flags&128,0)
      }
      const direct=mode==='direct'||mode==='failed announcement'||mode==='lead-in'
      if(mode==='lead-in')emit('input_transcript.delta','Yeah, ')
      emit('input_transcript.delta',direct?'Tell Envy':'Tell Enby')
      emit('input_transcript.delta',' blue river')
      if(mode==='lead-in'){
        emit('output_transcript.delta','I cannot message Envy.')
        emit('output_audio.delta',Buffer.alloc(960*15,12).toString('base64'))
        for(let i=0;i<90;i++){step();assert.equal(previous,0)}
        assert.equal(s.writes,0)
      }
      step(3100)
      await flush()
      assert.equal(lines[0],direct?'Queued for Envy.':'Did you mean Envy?')
      assert.equal(s.writes,Number(direct))
      for(let i=0;i<100;i++)step()
      if(mode==='failed announcement')assert.ok(sent.some(m=>m.content?.includes('Check Agent status')))
      emit('input_transcript.delta','Yes.')
      step(1800)
      await flush()
      assert.equal(s.writes,Number(direct||mode==='unclear'),mode)
      if(s.job)assert.equal(s.job.recipient,'Envy')
    }finally{await live.close()}
  }
})

test('join delayed mic fragments after a conversational lead-in before dispatch',async()=>{
  const s=setup()
  s.turns.input('Yeah, tell Roy to reply with Gold',0)
  s.turns.tick(2000,true)
  await flush()
  assert.equal(s.writes,0)
  s.turns.input('en Bell',2300)
  s.turns.tick(4000,true)
  await flush()
  assert.equal(s.writes,0)
  s.turns.tick(5400,true)
  await flush()
  assert.equal(s.job.recipient,'Roy')
  assert.equal(s.job.message,'reply with Golden Bell')
  assert.equal(s.writes,1)
})

test('a recent repeat or truncated replay in this call reads the reply without a second job',async()=>{
  const s=setup()
  await s.say('Tell Roy to reply with Golden Bell.')
  const {id,message}=s.job
  await workerAction({op:'claim',id,agents,digest:createHash('sha256').update(message).digest('hex')},s.box)
  await workerAction({op:'finish',id,reply:'Golden Bell'},s.box)
  const before=s.writes
  for(const text of ['Tell Roy to reply with Gold','Yeah, tell Roy to reply with Golden Bell']){
    assert.match(await s.say(text),/Roy already replied.*Golden Bell/)
    assert.equal(s.writes,before)
  }
  await s.say('OK, tell Roy to reply with Silver Moon.')
  assert.equal(s.writes,before+1)
})

test('directory answers access questions without sending, never converts quotes or negatives',async()=>{
  const s=setup()
  for(const q of ['Can you message Roy?', 'Why can’t you message Roy?', 'Okay, can you contact Roy?']){
    assert.equal(await s.say(q),'Yes, I can send a message to Roy.')
  }
  for(const text of ['Yeah, tell me about Roy','Yeah, don’t tell Roy hello','I said yeah, tell Roy hello',
      'Okay, if I tell Roy hello','Yeah, “tell Roy hello”','No, tell Roy hello','Yeah, ask Wrath for an update']){
    await s.say(text)
  }
  assert.equal(s.writes,0)
  s.policy.outgoing=['Envy']
  assert.match(await s.say('Can you message Roy?'),/disabled/)
  assert.match(await s.say('Yeah, tell Roy hello'),/Nothing sent/)
  assert.equal(s.writes,0)
})

test('a full-name state inquiry queues Roy once and preserves the body for the paired worker',async()=>{
  const s=setup()
  s.turns.input('Ask Roy',0)
  s.turns.input(' Mustang',650)
  s.turns.input(' what is the current state?',1300)
  s.turns.tick(4400,false)
  await flush()
  assert.equal(s.writes,1)
  assert.equal(s.job.recipient,'Roy')
  assert.equal(s.job.message,'Mustang what is the current state?')
  const claim={op:'claim',id:s.job.id,agents,digest:createHash('sha256').update(s.job.message).digest('hex')}
  assert.equal((await workerAction(claim,s.box)).recipient,'Roy')
  assert.equal(await workerAction(claim,s.box),null)
})

for(const missing of [true,false])test('Roy reply stays live, only settle on complete writes, missing='+missing,async t=>{
  t.mock.timers.enable({apis:['Date'],now:100000})
  const s=setup(),spoken=[],closed=[]
  const socket=Object.assign(new EventEmitter(),{socket:new EventEmitter(),send(){},close(){}})
  const live=liveConversation({scoped:true,adaptive:true,duplex:true,create:()=>socket,box:s.box,route,
    readReply:async key=>{assert.equal(key,s.job.id);return 'Roy replied. Ready.'},
    settle:key=>closed.push(key),log:()=>{},send:async()=>({}),gate:{reset(){},push:pcm=>({pcm})},
    narrate:async line=>{spoken.push(line);return {pcm:Buffer.alloc(960*12,8),turn:{assistant:line}}}})
  t.after(()=>live.close())
  const emit=(type,delta)=>socket.emit('event',{type:'session.'+type,delta})
  emit('started')
  emit('input_transcript.delta','Ask Roy Mustang what is the current state?')
  let previous=false
  for(let i=0;i<450;i++){
    t.mock.timers.tick(20)
    const frame=Buffer.alloc(961)
    if(previous&&!(missing&&spoken.length===2))frame[0]=2
    const flags=live.step(frame)[0]
    assert.equal(flags&4,0)
    previous=!!(flags&1)
    if(i%10===0)await flush()
  }
  assert.deepEqual(spoken,['Queued for Roy.','Roy replied. Ready.'])
  assert.deepEqual(closed,missing?[]:[s.job.id])
  emit('input_transcript.delta','Can you message Roy?')
  t.mock.timers.tick(3500)
  live.step(Buffer.alloc(961))
  await flush()
  assert.equal(spoken.at(-1),'Yes, I can send a message to Roy.')
  assert.equal(s.writes,1)
})
