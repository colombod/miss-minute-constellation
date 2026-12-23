import {route} from '../lib/wrath.ts'
// Explicit, billable synthetic tests. Local mode uses an isolated in-memory mailbox.
import {liveConversation} from '../lib/live.mjs'
import {Echo} from '../lib/echo.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {workspace} from '../lib/access.ts'
import {publicKey} from '../lib/paired.ts'
import WebSocket from 'ws'
import assert from 'node:assert/strict'
const [path,mode]=process.argv.slice(2)
const root=new URL('../../.private/',import.meta.url)
const read=name=>readFileSync(new URL(name,root))
const badge=path==='authorized-wrath'
if(badge)assert.ok(['job','handoff'].includes(mode))
const token=read((badge?'badge':'test-a')+'.token').toString().trim()
const id=workspace('Bearer '+token,publicKey)
assert.ok(id)
const clips={work:[[800,'work']],count:[[700,"count"]],interrupt:[[700,'count'],[5400,'stop']],tap:[[700,'count']],handoff:[[3400,'draft'],[21900,'confirm']],draft:[[700,'draft']],save:[[700,'save']],recall:[[700,'recall']],job:[[700,'job']]}[mode]
assert.ok(clips&&(!badge||process.env.MINUTE_WRATH_TEST==='confirmed'))
if(mode==='handoff'&&!badge&&path!=='local')throw Error('Use draft for gateway test')
// The one-shot live check must never replace active work or blindly
// confirm whatever speech recognition happened to hear.
const endpoint='https://miss-minute-constellation-agent.vercel.app/api/turn'
const authorization='Bearer '+token
async function mailboxState() {
  const r=await fetch(endpoint+'?handoff=status',{headers:{authorization},redirect:'error',signal:AbortSignal.timeout(6000)})
  assert.equal(r.status,200)
  return r.json()
}
if(badge&&mode==='handoff'){
  const {phase}=await mailboxState()
  assert.ok(['none','done','cancelled','unknown'].includes(phase),'Skip active handoff')
  console.log('Initial mailbox phase',phase)
}
async function intendedDraft(){
  const {phase,draft}=await mailboxState()
  return phase==='draft'&&draft?.toLowerCase().replace(/[^a-z]/g,'')==='replyonlywithclockready'
}
const ms={work:14500,count:16000,interrupt:12400,tap:12000,handoff:30500,draft:14500,save:24000,recall:20000,job:18000}[mode]
const pcm=Buffer.alloc(ms*48)
for(const [at,name] of clips)read('eve-audio/'+name+'.pcm').copy(pcm,at*48)
let box={},local,echo,socket,ready=0,rx=0,voice=0,out=[],spoken='',heard='',first=0,last=0
const refs=Array(11).fill(Buffer.alloc(960))
const server=[],sent=[],rtts=[],gaps=[],flags=[]
let previous
function receive(d){
  const at=performance.now()
  if(previous)gaps.push(at-previous)
  previous=at
  rtts.push(at-sent[rx])
  if(voice)server.push(at-sent[rx])
  flags.push(d[0]&1)

  assert.equal(d.length,961)
  assert.ok(!(d[0]&4),'server ended')
  if(d[0]&2)ready++
  if(d[0]&1){voice++;last=rx*20;first||=last}
  rx++
  out.push(d.subarray(1))
}
if(path==='local'){
  process.env.MINUTE_EVE_SIGNING_KEY=read('eve-signing.token').toString().trim()
  echo=new Echo()
  local=liveConversation({route,id,box:{privateRoute:true,load:async()=>box,save:async s=>{box=s}},
    send:async()=>({}),log:console.log,trace:(who,text)=>{if(who==='error')console.log(text);else if(who==='voice')spoken+=text;else heard+=text}})
}else{
  const headers={authorization:'Bearer '+token}
  if(path==='adaptive'){headers['x-minute-buffer']='adaptive';headers['x-minute-lab']='1'}
  if(path==='workcheck')headers['x-minute-buffer']='adaptive'
  if(path==='buffered')headers['x-minute-buffer']='16'
  if(path==='canary')headers['x-minute-live']='1'
  socket=new WebSocket('wss://miss-minute-constellation-agent.vercel.app/api/voice',{headers,perMessageDeflate:false,handshakeTimeout:15000})
  await new Promise((ok,fail)=>{socket.once('open',ok);socket.on('error',fail)})
}
let checked=false
const start=Date.now()
for(let i=0;i<ms/20;i++){
  if(badge&&mode==='handoff'){
    if(i===815)intendedDraft().then(ok=>{checked=ok}).catch(()=>{})
    if(i===1094){
      if(!checked||voice<60||last>20700){
        socket.close()
        throw Error('Readback or exact draft unverified. Confirmation withheld.')
      }
      console.log('Exact draft verified, sending the authorized confirmation once')
    }
  }
  const frame=Buffer.alloc(961)
  if(mode==='tap'&&i===280)frame[0]=1
  for(let n=0;n<960;n+=2)frame.writeInt16LE(Math.trunc(pcm.readInt16LE(i*960+n)/10),n+1)
  if((path==='adaptive'||path==='workcheck')&&i>=10&&!frame[0]&&flags[i-10])frame[0]=20
  sent.push(performance.now())
  if(local){
    echo.frame(frame.subarray(1),refs.shift()).copy(frame,1)
    const [flags,chunk]=local.step(frame)
    refs.push(chunk)
    receive(Buffer.concat([Buffer.from([flags]),chunk]))
  }else{
    if(i===0)socket.on('message',receive)
    assert.equal(socket.readyState,1)
    socket.send(frame)
  }
  await delay(Math.max(0,start+(i+1)*20-Date.now()))
}
if(local){
  await local.close();echo.close()
  console.log({heard,spoken,phase:box.job?.phase})
}else{
  for(let n=0;n<100&&rx<ms/20;n++)await delay(50)
  socket.close()
}
console.log("per second max RTT",Array.from({length:ms/1000},(_,i)=>Math.round(Math.max(...rtts.slice(i*50,i*50+50)))))
const stats=a=>[.5,.95,.99,1].map(q=>Math.round(a.toSorted((a,b)=>a-b)[Math.ceil(q*a.length)-1]))
console.log({path,mode,rx,ready,voice,first,last,afterSpeechStarts:stats(server),rttMs:stats(rtts),gapMs:stats(gaps),
  over320:rtts.filter(n=>n>320).length,over200:rtts.filter(n=>n>200).length,shortHoles:flags.join('').match(/(?<=1)0{1,5}(?=1)/g)?.length||0})
writeFileSync(new URL('eve-audio/'+path+'-'+mode+'.pcm',root),Buffer.concat(out))
assert.equal(rx,ms/20)
assert.ok(ready&&voice>10)
if(local&&mode==='handoff')assert.equal(box.job?.phase,'queued')
if(local&&mode==='interrupt')assert.match(spoken,/pineapple/i)
if(local&&mode==='recall')assert.match(spoken,/orchid/i)
if(mode==='tap')assert.ok(last<6000)
if(badge&&mode==='handoff'){
  let previous
  for(let n=0;n<56;n++){
    const {phase,reply}=await mailboxState()
    if(phase!==previous)console.log('Mailbox',phase)
    previous=phase
    if(phase==='done'){
      assert.ok(/clock ready/i.test(reply||''),'Missing expected acknowledgment')
      break
    }
    if(!['queued','claimed'].includes(phase))break
    await delay(2000)
  }
  assert.equal(previous,'done','No verified response. Do not retry automatically.')
}
// The native APM library owns a process-global event loop.
if(local){await delay(2100);process.exit(0)}
