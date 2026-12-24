import {route} from '../lib/wrath.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {LiveTurns} from '../lib/live-turn.mjs'
import {liveConversation} from '../lib/live.mjs'
import {EventEmitter} from 'node:events'
const flush=()=>new Promise(resolve=>setImmediate(resolve))
function setup(){
  let data={},resolve
  const replies=[]
  const box={privateRoute:true,load:async()=>data,save:async s=>{data=s}}
  const t=new LiveTurns({route,box,plan:async()=>({action:"reason"}),consult:async()=>new Promise(r=>{resolve=r}),
    log:()=>{},report:(_,line)=>replies.push(line),remember:async()=>{}})
  const say=async words=>{t.input(words,0);t.tick(1900,true);await flush()}
  return {t,say,replies,box,answer:()=>resolve('old answer')}
}
test('superseded eve replies never reach the voice session',async()=>{
  for(const stop of ['barge','tap','close']){
    const {t,say,replies,answer}=setup()
    await say('What is my favorite theme?')
    if(stop==='barge')t.input('Say pineapple')
    else if(stop==='tap')t.cut()
    else t.close()
    answer()
    await flush()
    assert.equal(replies.length,0)
  }
})
test('tap discards queued audio and late bytes from previous upstream',async()=>{
  const sockets=[]
  const create=()=>{
    const s=new EventEmitter()
    Object.assign(s,{socket:new EventEmitter(),send:()=>{},close:()=>{}})
    sockets.push(s)
    return s
  }
  const live=liveConversation({create,send:async()=>({}),box:{},id:'test',log:()=>{}})
  const input=Buffer.alloc(961)
  const pcm={type:'session.output_audio.delta',delta:Buffer.alloc(3840,60).toString('base64')}
  sockets[0].emit('event',{type:'session.started'})
  sockets[0].emit('event',{type:'session.input_transcript.delta',delta:'Count'})
  sockets[0].emit('event',pcm)
  assert.equal(live.step(input)[0],3)
  input[0]=1
  assert.equal(live.step(input)[0],0)
  input[0]=0
  sockets[1].emit('event',{type:'session.started'})
  sockets[0].emit('event',pcm)
  sockets[1].emit('event',pcm) // New transport must also stay silent.
  assert.equal(live.step(input)[0],2)
  sockets[1].emit('event',{type:'session.input_transcript.delta',delta:'Hello'})
  sockets[1].emit('event',pcm)
  assert.equal(live.step(input)[0],3)
  await live.close()
})

import {Playout} from '../lib/playout.mjs'
test('adaptive reference follows actual playout, clears on stop and preserves old protocol',()=>{
  const a=new Playout(0,0),b=new Playout(16,0)
  for(let i=1;i<=200;i++){a.push(i);b.push(i)}
  assert.equal(a.reference(0),0)
  assert.equal(a.reference(12),195)
  assert.equal(a.reference(40),181)
  assert.equal(b.reference(0),184)
  assert.equal(a.reference(1),0)
  assert.equal(a.reference(2),0)
})
test('sustained clean speech cuts before transcription, delayed text and short noise cannot cut',async()=>{
  const s=new EventEmitter()
  Object.assign(s,{socket:new EventEmitter(),send:()=>{},close:()=>{}})
  let onset=false
  const gate={reset(){},push:pcm=>({pcm,onset,speaking:onset})}
  const live=liveConversation({adaptive:true,gate,lab:true,create:()=>s,send:async()=>({}),box:{},id:'test',log:()=>{}})
  const emit=(type,delta)=>s.emit('event',{type:'session.'+type,delta})
  const tick=()=>live.step(Buffer.alloc(961))[0]
  emit('started')
  emit('input_transcript.delta','Count')
  emit('output_audio.delta',Buffer.alloc(960*10,60).toString('base64'))
  assert.equal(tick(),3)
  emit('input_transcript.delta','late')
  assert.equal(tick(),3)
  const speech=Buffer.alloc(961)
  speech[0]=2 // Speaker has begun playing this reply.
  for(let i=1;i<961;i+=2)speech.writeInt16LE(150,i)
  for(let i=0;i<3;i++)assert.equal(live.step(speech)[0],3)
  assert.equal(tick(),3)
  for(let i=0;i<3;i++)assert.equal(live.step(speech)[0],3)
  onset=true
  assert.equal(live.step(speech)[0],10)
  onset=false
  emit('output_audio.delta',Buffer.alloc(960*10,60).toString('base64'))
  emit('input_transcript.delta','Stop')
  for(let i=0;i<15;i++)assert.equal(tick(),2)
  emit('output_audio.delta',Buffer.alloc(960*10,60).toString('base64'))
  assert.equal(tick(),3)
  await live.close()
})

test('a provider disconnect leaves the badge open for a second request without replay',async()=>{
  const sockets=[],messages=[]
  const create=()=>{
    const s=new EventEmitter()
    Object.assign(s,{socket:new EventEmitter(),send:x=>messages.push(x),close:()=>{}})
    sockets.push(s)
    return s
  }
  const live=liveConversation({adaptive:true,create,send:async()=>({}),box:{},id:'test',log:()=>{}})
  const emit=(s,type,delta)=>s.emit('event',{type:'session.'+type,delta})
  const tick=()=>live.step(Buffer.alloc(961))[0]
  const pcm=Buffer.alloc(960*10,60).toString('base64')
  emit(sockets[0],'started')
  emit(sockets[0],'input_transcript.delta','First')
  emit(sockets[0],'output_audio.delta',pcm)
  assert.equal(tick(),3)
  sockets[0].socket.emit('close')
  assert.equal(sockets.length,2)
  assert.equal(tick(),8)
  emit(sockets[1],'started')
  emit(sockets[0],'output_audio.delta',pcm)
  assert.equal(tick(),2)
  emit(sockets[1],'input_transcript.delta','Second')
  emit(sockets[1],'output_audio.delta',pcm)
  assert.equal(tick(),3)
  assert.ok(!JSON.stringify(messages).includes('First'))
  await live.close()
  sockets[1].socket.emit('close')
  assert.equal(sockets.length,2)
})
import {SpeakerLimit} from '../lib/speech.mjs'
test('live speaker limits overload and keeps quiet frames at normal gain',()=>{
  const limiter=new SpeakerLimit()
  const quiet=Buffer.alloc(960,1)
  limiter.apply(quiet)
  assert.equal(quiet.readInt16LE(0),257)
  const loud=Buffer.alloc(960,75)
  limiter.apply(loud)
  assert.ok(loud.readInt16LE(958)<=2050)
  for(let i=0;i<20;i++)limiter.apply(Buffer.alloc(960))
  assert.equal(limiter.gain,1)
})
test('quiet first words survive startup and listening resumes without VAD approval',async()=>{
  const messages=[],s=new EventEmitter()
  Object.assign(s,{socket:new EventEmitter(),send:x=>messages.push(x),close:()=>{}})
  const gate={failed:true,reset(){},push(){throw Error('unavailable')}}
  const live=liveConversation({adaptive:true,gate,lab:true,create:()=>s,send:async()=>({}),box:{},id:'test',log:()=>{}})
  const emit=(type,delta)=>s.emit('event',{type:'session.'+type,delta})
  const quiet=Buffer.alloc(961)
  quiet.writeInt16LE(7,1)
  const last=()=>Buffer.from(messages.at(-1).audio,'base64').readInt16LE()
  live.step(quiet)
  emit('started')
  live.step(quiet)
  assert.equal(last(),77)
  emit('input_transcript.delta','One')
  emit('output_audio.delta',Buffer.alloc(960*6,60).toString('base64'))
  for(let i=0;i<50;i++){
    await new Promise(resolve=>setTimeout(resolve,20))
    assert.equal(live.step(quiet)[0]&12,0)
    if(i===0)quiet[0]=2
    if(i===4){assert.equal(last(),0);quiet[0]=0}
  }
  assert.equal(last(),77)
  await live.close()
})

test('accepted work survives speech cuts, closed sockets and a new read-only inquiry',async()=>{
  for(const phase of ['queued','claimed']){
    const job=Object.freeze({id:'lab-only',phase,at:Date.now(),message:'lab'})
    let writes=0
    const box={privateRoute:true,load:async()=>({job}),save:async()=>{writes++}}
    const replies=[]
    for(const text of ['What is Wrath working on?', 'Any news from Wrath?','Wrath status']){
      const t=new LiveTurns({route,box,plan:async()=>({action:"get_task_status",targets:[]}),log:()=>{},report:(_,line)=>replies.push(line),remember:async()=>{}})
      t.input(text,10)
      t.tick(2000,true)
      await flush()
      t.cut()
      t.close()
    }
    assert.equal(writes,0)
    assert.ok(replies.length>=2)
    assert.match(replies.at(-1),phase==='claimed'?/accepted/:/Waiting for pickup/)
    assert.equal((await box.load()).job,job)
  }
})
