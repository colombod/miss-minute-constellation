import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {RenderReceipts} from '../lib/voice-policy.mjs'
import {convert} from '../lib/ima.mjs'
import {liveConversation} from '../lib/live.mjs'

test('receipts are link-local, bounded, and cannot jump a missing speaker write',()=>{
  const r=new RenderReceipts()
  r.offer(3);r.offer(3)
  r.observe(2)
  assert.ok(!r.delivered)
  r.observe(4)
  assert.ok(r.delivered)
  r.reset()
  r.offer(3);r.observe(4)
  assert.ok(!r.delivered)
  for(let i=0;i<300;i++){r.observe(0);r.offer(2)}
  assert.equal(r.pending.size,0)
  assert.ok(!r.delivered)
  r.observe(1)
  assert.ok(!r.delivered)
})

function call(t){
  let now=100000,age=0,onset=false
  t.mock.method(Date,'now',()=>now)
  const writes=[],history=[],s=new EventEmitter()
  Object.assign(s,{socket:new EventEmitter(),send:x=>writes.push(x),close:()=>{}})
  const gate={reset(){},push:pcm=>({pcm,onset,speaking:onset})}
  const count=new CountProgress()
  const live=liveConversation({count,adaptive:true,gate,create:()=>s,log:()=>{},box:{},
    route:async()=>undefined,send:async x=>{if(x.op==='remember')history.push(x);return {}}})
  const emit=(type,delta)=>s.emit('event',{type:'session.'+type,delta})
  const tick=(interrupt=false,ack=true)=>{
    now+=20;onset=interrupt
    const input=Buffer.alloc(961)
    input[0]=typeof ack==='number'?ack:ack?age:0
    input.writeInt16LE(9,1)
    const [flags,frame]=live.step(convert(convert(input,true),false))
    const block=convert(convert(Buffer.concat([Buffer.from([flags]),frame]),true),false)
    assert.equal(block[0]&4,0)
    age=flags&1?2:0
    return flags
  }
  const reply=words=>{
    emit('output_transcript.delta',words)
    emit('output_audio.delta',Buffer.alloc(960*10,12).toString('base64'))
  }
  emit('started')
  return {live,tick,emit,reply,writes,history,count}
}

test('two overlapping corrections, then a hands-free question on one compact link',async t=>{
  const {live,tick,emit,reply,writes}=call(t)
  assert.equal(tick(),2)
  assert.equal(Buffer.from(writes.at(-1).audio,'base64').readInt16LE(),99)
  emit('input_transcript.delta','Count')
  for(const question of ['First question','Second question']){
    reply('speaking')
    for(let i=0;i<5;i++)assert.equal(tick(),3)
    assert.equal(tick(true),10)
    reply('stale')
    emit('input_transcript.delta',question)
    for(let i=0;i<45;i++)assert.equal(tick(),2)
  }
  reply('answer')
  assert.equal(tick(),3)
  for(let i=0;i<100;i++)tick()
  emit('input_transcript.delta','Resume')
  reply('next')
  assert.equal(tick(),3)
  assert.equal(writes.filter(x=>x.type==='session.close').length,0)
  await live.close()
})

for(const ack of [false,true])test('history requires complete render feedback, ack='+ack,async t=>{
  const {live,tick,emit,reply,history}=call(t)
  emit('input_transcript.delta','Question')
  reply('Answer')
  for(let i=0;i<150;i++){
    tick(false,ack)
    if(i===90)await new Promise(r=>setImmediate(r))
  }
  await live.close()
  assert.equal(history.length,Number(ack))
})

import {CountProgress} from '../lib/count-progress.mjs'
test('paced count resumes from device feedback across two interruptions',()=>{
  const count=new CountProgress()
  const audio=Buffer.alloc(960,10)
  count.startAt(1,50)
  count.output('One, two, three, four')
  for(let i=0;i<150;i++){
    count.offer(i,i%50<15?3:2,audio)
    if(i>=10&&i<110)count.observe(i,20)
  }
  count.interrupt()
  count.input('What is two plus two?')
  count.output('Four')
  assert.equal(count.resume(),3)
  count.output('Three, four, five')
  for(let i=200;i<215;i++){
    count.offer(i,3,audio)
    count.observe(i+12,24)
  }
  count.interrupt()
  assert.equal(count.resume(),4)
})

import {unpack} from '../lib/wire.mjs'
import {Playout} from '../lib/playout.mjs'
test('batched compact mic packets preserve full ages, tap and frame order',()=>{
  const refs=new Playout(0,-1)
  for(let n=0;n<300;n++)refs.push(n)
  const batch=Buffer.concat([240,1,255].map((age,i)=>{
    const x=Buffer.alloc(961)
    x[0]=age
    x.writeInt16LE(i+1,1)
    return convert(x,true)
  }))
  const frames=unpack(batch,true,true)
  assert.deepEqual(frames.map(f=>f.pcm.readInt16LE()),[1,2,3])
  assert.deepEqual(frames.map(f=>f.control),[480,2,1])
  assert.deepEqual(frames.map(f=>refs.reference(f.control)),[60,299,-1])
  assert.equal(refs.reference(2),-1)
  assert.equal(unpack(batch.subarray(0,244),false,true)[0].control,240)
})

import {BatchOrder} from '../lib/wire.mjs'
import {SpeechGate} from '../lib/vad.mjs'
test('a 2.4 second TCP burst cannot reset inference or duplicate a cut',async()=>{
  const order=new BatchOrder(),gate=new SpeechGate(async()=>.99)
  let cuts=0
  const seen=[],errors=[]
  const frame=Buffer.from(Array.from({length:960},(_,i)=>i*i%253))
  for(let j=0;j<40;j++)assert.ok(order.submit(3,async()=>{
    seen.push(j)
    for(let i=0;i<3;i++)if(gate.push(frame).onset)cuts++
    await gate.chain
  },e=>errors.push(e)))
  assert.equal(order.submit(121,()=>{},()=>{}),false)
  await order.chain
  assert.deepEqual(errors,[])
  assert.deepEqual(seen,Array.from({length:40},(_,i)=>i))
  assert.equal(order.queued,0)
  assert.equal(gate.tick,120)
  assert.equal(cuts,1)
})

import {downlink} from '../lib/wire.mjs'
test('a queued response cannot classify the trailing words of an ordinary request as a cut',async t=>{
  const {live,tick,emit,reply,writes}=call(t)
  emit('input_transcript.delta','Resume where you left off')
  reply('voice in transit')
  for(let i=0;i<6;i++) {
    assert.equal(tick(true,false),3)
    assert.equal(Buffer.from(writes.at(-1).audio,'base64').readInt16LE(),99)
  }
  assert.equal(tick(true,true),10)
  await live.close()
})
test('sparse replies preserve all eight speech masks and silent controls',()=>{
  for(let mask=0;mask<8;mask++){
    const blocks=[10,2,20].map((flags,i)=>{
      const b=Buffer.alloc(244)
      if(mask>>i&1){b.fill(i+1);b[0]=3}else b[0]=flags
      return b
    })
    assert.deepEqual(downlink(blocks,false),Buffer.concat(blocks))
    const result=downlink(blocks,true)
    let offset=0
    for(const block of blocks){
      const size=block[0]&1?244:1
      assert.deepEqual(result.subarray(offset,offset+size),block.subarray(0,size))
      offset+=size
    }
    assert.equal(offset,result.length)
  }
})

test('late speaker feedback counts only the last segment, never an intervening answer',()=>{
  const count=new CountProgress(),voice=Buffer.alloc(960,10)
  count.startAt(1,20)
  count.output('One two three')
  for(let i=0;i<60;i++){
    if(i%25<12)count.offer(i,3,voice)
    if(i<28)count.observe(i+1,2)
  }
  assert.equal(count.interrupt(),2)
  for(let i=28;i<54;i++)count.observe(i+40,80)
  count.input('What is two plus two?')
  count.output('Four')
  for(let i=90;i<120;i++){count.offer(i,3,voice);count.observe(i+1,2)}
  assert.equal(count.resume(),3)
  for(let i=54;i<60;i++)count.observe(i+100,200)
  count.output('Three, four')
  assert.equal(count.firstNumber(),3)
  assert.equal(count.last,2)
})

test('the next resume instruction uses the completed playback while the cut travelled',async t=>{
  const {live,tick,emit,reply,writes,count}=call(t)
  count.startAt(1,10)
  emit('input_transcript.delta','Count from one to ten')
  reply('One')
  // Only six voiced frames have returned when the server orders a cut.
  for(let i=0;i<7;i++)assert.equal(tick(),3)
  assert.equal(tick(true,false),10)
  tick(false,4) // the seventh voiced frame was written before the badge cut
  emit('input_transcript.delta','What time is it?')
  for(let i=0;i<45;i++)tick()
  reply('Noon')
  for(let i=0;i<60;i++)tick()
  emit('input_transcript.delta','Resume counting')
  assert.equal(count.resume(),2)
  assert.equal(count.target,10)
  await live.close()
})
test('text alone cannot arm a paced count',()=>{
  const count=new CountProgress()
  count.input('Count from one through fifty')
  assert.equal(count.running,false)
})
test('number-only output recovers a clipped count request without treating an answer as a command',()=>{
  const voice=Buffer.alloc(960,10)
  for(const [deltas,played,expected] of [
    [[' One',' two',' three',' four'],true,4],
    [[' 1,',' 2,',' 3,',' 4'],true,4],
    [[' One',' two',' three'],false,undefined],
    [[' One',' moment',' please'],true,undefined],
    [[' One',' two'],true,undefined]
  ]){
    const c=new CountProgress()
    c.input('... at a steady pace')
    for(const [i,t] of deltas.entries()){
      c.output(t)
      for(let j=0;j<12;j++){
        const seq=i*50+j
        c.offer(seq,3,voice)
        if(played&&i<3)c.observe(seq+2,4)
      }
    }
    assert.equal(c.interrupt(),expected)
    assert.equal(c.input('What time is it?'),undefined)
    assert.equal(c.resume(),expected)
  }
})

test('a half-rendered final word cannot move the resume past it',()=>{
  const voice=Buffer.alloc(960,10)
  const c=new CountProgress()
  c.startAt(1,50)
  c.output('One two three')
  for(let i=0;i<22;i++){
    c.offer(i,3,voice)
    c.observe(i+1,2)
  }
  for(let i=50;i<72;i++){
    c.offer(i,3,voice)
    if(i<62)c.observe(i+1,2)
  }
  assert.equal(c.interrupt(),2)
  assert.equal(c.resume(),2)
})

test('resume uses contiguous receipts, including a weak trailing consonant, across two questions',()=>{
  const c=new CountProgress()
  let seq=0
  function play(n,received=18,tail=180){
    c.output(' '+n)
    for(let i=0;i<23;i++){
      const audio=Buffer.alloc(960)
      audio.fill(Buffer.from(i<18||tail===1800?[8,7]:[180,0]))
      c.offer(seq,3,audio)
      if(i<received)c.observe(seq+1,2)
      seq++
    }
    seq+=15
  }
  c.startAt(1,50)
  for(let i=1;i<=6;i++)play(i,i===6?18:23)
  assert.equal(c.target,50)
  assert.equal(c.interrupt(),7)
  c.input('What is two plus two?')
  c.output('Four')
  c.input('How many days in a week?')
  c.output('Seven')
  assert.equal(c.resume(),7)
  for(let i=7;i<=32;i++)play(i,i===32?18:23)
  assert.equal(c.interrupt(),33)
  assert.equal(c.resume(),33)
  const gap=new CountProgress()
  gap.startAt(1,50)
  gap.output('One two')
  for(let i=0;i<60;i++){
    if(i%30>=20)continue
    gap.offer(i,3,Buffer.alloc(960,10))
    if(i!==5)gap.observe(i+1,2)
  }
  assert.equal(gap.interrupt(),undefined,'a receipt hole must block later words')
  for(let i=33;i<=50;i++)play(i,23)
  assert.equal(c.interrupt(),undefined)
  assert.equal(c.last,50)
  assert.equal(c.resume(),undefined)
  c.output('Finished')
  c.startAt(1,50)
  for(let i=1;i<=32;i++)play(i,23)
  play(33,18,1800)
  play(34,23)
  assert.equal(c.interrupt(),33,'later playback must not skip the missing end of 33')
})

test('clock uses the typed target without extracting digits from the transcript',()=>{
  for(const target of [1,23,32,50,51,99]){
    const c=new CountProgress()
    c.startAt(1,target)
    c.output('One')
    assert.equal(c.target,target)
  }
})
test('queued overshoot is suppressed without muting the next answer',async t=>{
  const {live,tick,emit,reply,count}=call(t)
  count.startAt(1,3)
  try{
    emit('input_transcript.delta','Count through three')
    emit('output_transcript.delta','One. Two. Three. Four.')
    const word=Buffer.alloc(960*14,12),pause=Buffer.alloc(960*16)
    emit('output_audio.delta',Buffer.concat([word,pause,word,pause,word,pause,word]).toString('base64'))
    const played=Array.from({length:120},()=>tick()&1)
    assert.equal(played.filter(Boolean).length,3*19)
    assert.equal(played.slice(85).some(Boolean),false)
    emit('input_transcript.delta','.')
    reply('Five')
    assert.equal(tick()&1,0)
    emit('input_transcript.delta','What is two plus two?')
    reply('Four')
    assert.equal(tick()&1,1)
  }finally{await live.close()}
})
