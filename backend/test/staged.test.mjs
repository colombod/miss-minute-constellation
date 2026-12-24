import {Numerals} from '../lib/numerals.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {liveConversation} from '../lib/live.mjs'
import {CountProgress} from '../lib/count-progress.mjs'

function staged(t,send=async()=>({}),numerals=undefined,recover=undefined,directory=undefined,plan=undefined){
  t.mock.timers.enable({apis:['Date'],now:100000})
  const sockets=[],logs=[],count=new CountProgress()
  function create(){
    const s=Object.assign(new EventEmitter(),{socket:new EventEmitter(),sent:[],send(x){this.sent.push(x)},close(){}})
    s.emitDelta=(kind,delta)=>s.emit('event',{type:'session.'+kind,delta})
    sockets.push(s)
    return s
  }
  const live=liveConversation({plan,recover,numerals,adaptive:true,duplex:true,scoped:true,lab:!directory,count,create,
    gate:{reset(){},push:pcm=>({pcm,onset:true})},box:{directory},id:'test',route:async()=>undefined,send,log:x=>logs.push(x)})
  t.after(()=>live.close())
  const emit=(...args)=>sockets.at(-1).emitDelta(...args)
  const tick=(age=0,evidence=8,sample=1)=>{
    t.mock.timers.tick(20)
    const b=Buffer.alloc(961)
    b.writeInt16LE(sample,1)
    return live.step(b,undefined,age*2,evidence)[0]
  }
  emit('started')
  return {emit,tick,logs,sockets,count,tap:()=>live.step(Buffer.from([1,...Buffer.alloc(960)])),voice:n=>emit('output_audio.delta',Buffer.alloc(960*n,10).toString('base64'))}
}
test('scoped resume after 6–11 accepts late receipts once, not the next unplayed number',t=>{
  const {tick,emit,voice,count,sockets}=staged(t)
  count.startAt(6,50)
  emit('input_transcript.delta','Resume counting')
  emit('output_transcript.delta','6 7 8 9 10 11 12')
  // Voiced run lengths from the six electrical regions. Delay frame 2 until the word ends. Omit the final two tail receipts on 11.
  for(const [j,n] of [20,27,16,24,23,30].entries()){
    voice(n)
    for(let i=0;i<n;i++)assert.ok(tick(i===0||j===5&&i===n-1?0:j===0&&i===2?2:1)&1)
    tick(j===5?0:1)
    if(j===0)tick(n) // late frame 2, after duplicate frame 1
    if(j!==5)for(let k=0;k<15;k++)tick()
  }
  voice(10);tick()
  assert.ok(tick(1,1)&8);tick()
  emit('started');emit('input_transcript.delta','How many days in a week?')
  emit('output_transcript.delta','Seven.')
  emit('input_transcript.delta','Continue the count through fifty')
  assert.equal(count.resume(),12)
})
test('unrecognized replacement has a bounded failure signal and keeps sending mic',t=>{
  const {tick,emit,voice,logs,sockets}=staged(t)
  emit('input_transcript.delta','Count');voice(10);tick()
  tick(1,1,71);tick(0,8,72);emit('started')
  const flags=Array.from({length:260},(_,i)=>tick(0,8,73+i))
  assert.equal(flags.filter(f=>f===130).length,1)
  assert.equal(logs.filter(l=>l==='handoff unrecognized').length,1)
  assert.ok(!logs.includes('handoff recognized'))
  const pcm=sockets[1].sent.filter(x=>x.type==='session.input_audio.append').map(x=>Buffer.from(x.audio,'base64').readInt16LE())
  assert.deepEqual(pcm,Array.from({length:262},(_,i)=>(71+i)*11))
  emit('input_transcript.delta','Resume');voice(10)
  assert.ok(tick()&1)
  assert.ok(!logs.includes('handoff recognized'))
})

test('first transport observation survives subsequent idle timeout and 1006',async()=>{
  const {voiceFailure}=await import('../lib/wire.mjs')
  const seen=[]
  const first=voiceFailure((...info)=>seen.push(info))
  first('socket error',4023,100)
  first('idle timeout',4023,7100)
  first('abnormal close',4023,7300)
  assert.deepEqual(seen,[['socket error',4023,100]])
})

test('a permanently missing interior receipt must not direct a stale restart at six',t=>{
  const {tick,emit,voice,count,sockets}=staged(t)
  count.startAt(6,50)
  emit('input_transcript.delta','Resume counting')
  emit('output_transcript.delta','6 7')
  for(let n=6;n<=7;n++){
    voice(20)
    for(let i=0;i<20;i++)tick(i===0||n===6&&i===2?0:1)
    tick(1)
    if(n===6)for(let i=0;i<14;i++)tick()
  }
  assert.ok(tick(2,1)&8);tick()
  emit('started');emit('input_transcript.delta','Continue counting')
  const instruction=sockets.at(-1).sent.filter(x=>x.type==='session.instructions.append').at(-1)
  assert.equal(count.uncertain,true)
  assert.equal(count.resume(),undefined)
  assert.equal(count.last,5)
})
test('disconnect during handoff transfers only unsent frames and ignores stale recognition',t=>{
  const {tick,emit,voice,sockets,logs}=staged(t)
  emit('input_transcript.delta','Count');voice(10);tick()
  tick(1,1,71);tick(0,8,72)
  for(let i=73;i<90;i++)tick(0,8,i)
  emit('started')
  tick(0,8,90)
  sockets[1].socket.emit('close')
  sockets[1].emitDelta('input_transcript.delta','stale')
  emit('started')
  for(let i=91;i<110;i++)tick(0,8,i)
  assert.ok(!logs.includes('handoff recognized'))
  emit('input_transcript.delta','Stop')
  assert.equal(logs.filter(l=>l==='handoff recognized').length,1)
  const pcm=sockets.slice(1).flatMap(s=>s.sent.filter(x=>x.type==='session.input_audio.append')
    .map(x=>Buffer.from(x.audio,'base64').readInt16LE()))
  assert.deepEqual(pcm,Array.from({length:39},(_,i)=>(71+i)*11))
})

test('two scoped interruptions route scripted answers and resume 6 then 12 through 50',t=>{
  const {tick,emit,voice,sockets,logs,count}=staged(t)
  const input=text=>emit('input_transcript.delta',text)
  function play(text,interrupt){
    emit('output_transcript.delta',text+' ')
    voice(12)
    for(let i=0;i<12;i++)assert.ok(tick(i?1:0)&1)
    tick(1)
    if(interrupt){
      assert.ok(tick(2,1)&8)
      tick()
      emit('started')
    }else for(let i=0;i<15;i++)tick()
  }
  count.startAt(1,50)
  input('Count from one to fifty, one number per second.')
  for(let n=1;n<=50;n++){
    const cut=n===5||n===11
    play(String(n),cut)
    if(!cut)continue
    input(n===5?'What is two plus two?':'How many days in a week?')
    play(n===5?'Four.':'Seven.',false)
    input('Resume counting')
    const instruction=sockets.at(-1).sent.filter(x=>x.type==='session.instructions.append').at(-1)
    assert.equal(count.resume(),n+1)
  }
  assert.equal(sockets.length,3)
  assert.equal(logs.filter(l=>l==='handoff recognized').length,2)
  assert.equal(count.stopped,true)
  voice(12)
  assert.equal(tick()&1,0)
})

test('silent replacement transcript cannot become a completed exchange, next audible turn can',async t=>{
  const saved=[]
  const {tick,emit,voice}=staged(t,async op=>{if(op.op==='remember')saved.push(op.assistant);return {}})
  async function settle(){
    for(let i=0;i<130;i++)tick()
    await new Promise(resolve=>setImmediate(resolve))
    tick()
    await new Promise(resolve=>setImmediate(resolve))
  }
  emit('input_transcript.delta','Count')
  voice(10);tick();tick(1,1);tick();emit('started')
  emit('input_transcript.delta','Two plus two?')
  emit('output_transcript.delta','Four.')
  emit('output_audio.delta',Buffer.alloc(960*10).toString('base64'))
  await settle()
  assert.deepEqual(saved,[])
  emit('input_transcript.delta','What is three plus two?')
  emit('output_transcript.delta','Five.')
  voice(10)
  for(let i=0;i<10;i++)assert.ok(tick(i?1:0)&1)
  tick(1)
  await settle()
  assert.deepEqual(saved,['Five.'])
})

test('recognized interruption with silence gets one repeat signal and keeps the mic open',async t=>{
  const {tick,emit,voice,sockets}=staged(t)
  emit('input_transcript.delta','Count')
  voice(10);tick();tick(1,1);tick();emit('started')
  emit('input_transcript.delta','Two plus two?')
  const flags=[]
  for(let i=0;i<350;i++){
    if(i%10===0)emit('output_audio.delta',Buffer.alloc(960*10).toString('base64'))
    flags.push(tick())
    if(i===110)await new Promise(resolve=>setImmediate(resolve))
  }
  assert.equal(flags.filter(f=>f===130).length,1)
  assert.ok(flags.every(f=>!(f&4)))
  assert.equal(sockets.length,2)
  emit('input_transcript.delta','What is two plus two?')
  voice(10)
  assert.ok(tick()&1)
})

test('clock only accepts explicit typed count targets',()=>{
  const reader=new Numerals()
  for(const number of [31,50,99])assert.equal(reader.plan({action:'paced_count',number},{}).target,number)
  for(const number of [-1,0,100,1.2])assert.equal(reader.plan({action:'paced_count',number},{}),undefined)
  assert.equal(reader.plan({action:'conversation',number:50},{}),undefined)
})

test('clocked speech replaces mistaken model words, supports two cuts, and ends without restarting',async t=>{
  const {tick,emit,voice,sockets,logs,count}=staged(t,undefined,new Numerals(),undefined,undefined,
    async text=>({action:text==='Count from one to fifty, one number per second.'?'paced_count':
      ['Resume counting where you left off.','Continue the count through fifty.'].includes(text)?'resume_count':'conversation',number:50}))
  const input=text=>emit('input_transcript.delta',text)
  input('Count from one to fifty, ')
  input('one number per second.')
  async function plays(){
    for(let i=0;i<150;i++){
      if(frame()&1)return true
      if(i%10===0)await new Promise(r=>setImmediate(r))
    }
    return false
  }
  let age=0
  function frame(){
    const flags=tick(age)
    age=flags&1?1:0
    return flags
  }
  for(const stop of [6,12,50]){
    for(let i=0;i<3200&&!count.stopped;i++){
      if(i%30===0){emit('output_transcript.delta','twenty-nine ');voice(12)}
      frame()
      if(i%10===0)await new Promise(r=>setImmediate(r))
      if(count.words?.length===stop-count.start+1&&count.words.at(-1).heard>=12&&stop!==50)break
    }
    assert.equal(count.words.length,stop-count.start+1)
    assert.equal(count.transcript.trim().split(' ').at(-1),String(stop))
    if(stop===50)break
    assert.ok(tick(2,1)&8)
    age=0
    frame()
    assert.equal(count.last,stop)
    emit('started')
    input(stop===6?'What is two plus two?':'How many days in a week?')
    emit('output_transcript.delta',stop===6?'Four.':'Seven.')
    voice(12)
    assert.ok(await plays())
    for(let i=0;i<110;i++)frame()
    input(stop===6?'Resume counting where you left off.':'Continue the count through fifty.')
  }
  assert.equal(sockets.length,3)
  assert.equal(logs.filter(l=>l==='paced readout').length,3)
  assert.ok(count.stopped)
  for(let i=0;i<100;i++)assert.equal(frame()&1,0)
  input('Is anybody there?')
  emit('output_transcript.delta','Yes.')
  voice(12)
  assert.ok(await plays())
})

test('all 99 paced tokens have one voiced region and receipt-derived checkpoints',()=>{
  const count=new CountProgress(), reader=new Numerals()
  const next=reader.begin({first:1,target:99},count)
  const ids=new Set()
  let seq=0
  for(let i=1;i<=99;++i){
    const token=next()
    assert.equal(token.text,String(i)+' ')
    assert.equal(token.pcm.length,48000)
    ids.add(token.pcm.toString('base64'))
    count.output(token.text)
    for(let j=0;j<50;j++){
      count.offer(seq,3,token.pcm.subarray(960*j,960*(j+1)))
      count.observe(++seq,2)
    }
    assert.equal(count.words.length,i)
    assert.equal(count.checkpoint(),i===99?undefined:i+1)
    assert.equal(count.last,i)
  }
  assert.equal(next(),undefined)
  assert.equal(ids.size,99)
})

async function silentQuestion(t,recover,text='Stop. What is seven plus five?'){
  const fixture=staged(t,undefined,undefined,recover,undefined,text==='Stop. What is seven plus five?'?undefined:async()=>({action:'cancel'}))
  const {tick,emit,voice}=fixture
  emit('input_transcript.delta','Tell me about clocks.')
  voice(10);tick();tick(1,1);tick();emit('started')
  emit('input_transcript.delta',text)
  emit('output_audio.delta',Buffer.alloc(960*10).toString('base64'))
  for(let i=0;i<185;i++){
    tick()
    if(i===100)await new Promise(r=>setImmediate(r))
  }
  await new Promise(r=>setImmediate(r))
  return fixture
}
const recovered=()=>({pcm:Buffer.alloc(960*10,8),turn:{assistant:'Twelve.'}})
test('a sealed silent interruption can receive one generated answer with normal render receipts',async t=>{
  const calls=[]
  const {tick,emit,voice,logs}=await silentQuestion(t,async q=>{calls.push(q);return recovered()})
  assert.deepEqual(calls,['Stop. What is seven plus five?'])
  emit('output_transcript.delta','Late primary answer.')
  voice(15)
  for(let i=0;i<10;i++)assert.ok(tick(i?1:0)&1)
  for(let i=0;i<250;i++)assert.equal(tick(i?0:1),2)
  assert.ok(logs.some(m=>m.startsWith('answer write confirmed')))
  assert.equal(calls.length,1)
  emit('input_transcript.delta','New question')
  voice(10)
  assert.ok(tick()&1)
})
for(const event of ['primary','new user','tap']){
  test('a late recovery response cannot override '+event,async t=>{
    const deferred=Promise.withResolvers()
    const {tick,emit,voice,logs,tap}=await silentQuestion(t,()=>deferred.promise)
    assert.ok(logs.includes('handoff recovery started'))
    if(event==='primary'){voice(10);assert.ok(tick()&1)}
    if(event==='new user')emit('input_transcript.delta','Never mind')
    if(event==='tap')tap()
    deferred.resolve(recovered())
    await new Promise(r=>setImmediate(r))
    assert.ok(!logs.includes('handoff recovery queued'))
  })
}
for(const text of ['Stop.','What is my saved preference?','What did Wrath say?','Confirm send.']){
  test('no generated recovery for '+text,async t=>{
    let calls=0
    const {tick}=await silentQuestion(t,async()=>{calls++;return recovered()},text)
    for(let i=0;i<240;i++)tick()
    assert.equal(calls,0)
  })
}
test('failure leaves microphone connected and gives a single repeat signal',async t=>{
  const {tick,emit,voice}=await silentQuestion(t,async()=>{throw Error('offline')})
  const frames=Array.from({length:350},()=>tick())
  assert.equal(frames.filter(x=>x===130).length,1)
  emit('input_transcript.delta','Another request.')
  voice(10)
  assert.ok(tick()&1)
})

test('a fragmented resume cannot leak the first consonant from the other voice',async t=>{
  const reader=new Numerals()
  reader.target=50
  const {tick,emit,voice,logs,count}=staged(t,undefined,reader,undefined,undefined,async()=>({action:'resume_count'}))
  count.target=50
  count.last=6
  emit('input_transcript.delta','Resume counting where')
  emit('output_transcript.delta','Seven')
  voice(4)
  for(let i=0;i<4;i++)assert.equal(tick()&1,0,'early model frame')
  emit('input_transcript.delta',' you left off.')
  for(let i=0;i<85;i++)assert.equal(tick()&1,0)
  for(let i=0;i<20;i++){tick();await new Promise(r=>setImmediate(r))}
  assert.equal(logs.filter(l=>l==='paced readout').length,1)
  assert.equal(count.transcript.trim(),'7')
})

test('an unrelated continuation releases buffered speech after disambiguation',t=>{
  const reader=new Numerals()
  reader.target=50
  const {tick,emit,voice,logs,count}=staged(t,undefined,reader)
  count.target=50
  count.last=6
  emit('input_transcript.delta','Continue')
  voice(4)
  emit('input_transcript.delta',' the story about the ocean.')
  let audio=0
  for(let i=0;i<110;i++)audio+=tick()&1
  assert.equal(audio,4)
  assert.ok(!logs.includes('paced readout'))
})

async function firstQuestion(t,recover,text='What is two plus two?',directory=undefined){
  const fixture=staged(t,undefined,undefined,recover,directory,['What is two plus two?','How many days in a week?'].includes(text)?undefined:async()=>({action:'cancel'}))
  const {emit,tick}=fixture
  emit('input_transcript.delta',text)
  emit('output_audio.delta',Buffer.alloc(960*6).toString('base64'))
  for(let i=0;i<210;i++){
    assert.equal(tick()&1,0)
    if(i===100)await new Promise(r=>setImmediate(r))
  }
  await new Promise(r=>setImmediate(r))
  return fixture
}

test('a silent first factual question recovers once and confirms a badge write',async t=>{
  const calls=[]
  const {tick,logs,voice}=await firstQuestion(t,async q=>{
    calls.push(q)
    return {pcm:Buffer.alloc(960*8,8),turn:{assistant:'Four.'}}
  })
  assert.deepEqual(calls,['What is two plus two?'])
  voice(15)
  for(let i=0;i<8;i++)assert.ok(tick(i?1:0)&1)
  for(let i=0;i<320;i++)assert.equal(tick(i?0:1),2)
  assert.equal(logs.filter(l=>l.startsWith('answer nonquiet offered')).length,1)
  assert.equal(logs.filter(l=>l.startsWith('answer write confirmed')).length,1)
})

test('silent first question gives one repeat indication on failure and keeps listening',async t=>{
  const {tick,emit,voice}=await firstQuestion(t,async()=>{throw Error('offline')})
  assert.equal(Array.from({length:350},()=>tick()).filter(f=>f===130).length,1)
  emit('input_transcript.delta','What is three plus four?')
  voice(10)
  assert.ok(tick()&1)
})

test('a delayed answer to the first question cannot talk over a new turn',async t=>{
  const wait=Promise.withResolvers()
  const {tick,emit,logs}=await firstQuestion(t,()=>wait.promise)
  emit('input_transcript.delta','Never mind')
  wait.resolve(recovered())
  await new Promise(r=>setImmediate(r))
  assert.equal(tick(),2)
  assert.ok(!logs.includes('handoff recovery queued'))
})

for(const text of ['Yeah, tell Roy what time it is?', 'What is my favorite color?', 'What is the agent status?', 'Stop.']){
  test('no ordinary speech retry or repeat prompt for '+text,async t=>{
    let calls=0
    const {tick}=await firstQuestion(t,async()=>{calls++;return recovered()},text)
    for(let i=0;i<350;i++)assert.equal(tick(),2)
    assert.equal(calls,0)
  })
}

test('ordinary recovery respects the managed roster and fails closed without it',async t=>{
  for(const roster of [['Roy Mustang'],null]){
    await t.test(String(roster),async sub=>{
      let calls=0
      const {tick}=await firstQuestion(sub,async()=>{calls++;return recovered()},'Where is Roy?',async()=>roster?{at:1,roster,outgoing:[]}:undefined)
      for(let i=0;i<250;i++)assert.equal(tick(),2)
      assert.equal(calls,0)
    })
  }
})

test('the normal voice wins over a pending ordinary recovery',async t=>{
  const wait=Promise.withResolvers()
  const {tick,voice,logs}=await firstQuestion(t,()=>wait.promise,'How many days in a week?',async()=>({at:1,roster:['Roy'],outgoing:['Roy']}))
  assert.ok(logs.includes('handoff recovery started'))
  voice(10)
  assert.ok(tick()&1)
  wait.resolve(recovered())
  await new Promise(r=>setImmediate(r))
  assert.ok(!logs.includes('handoff recovery queued'))
})
