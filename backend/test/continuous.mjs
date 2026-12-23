// Explicit, billable lab. No human microphone, durable profile or external tools.
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {liveConversation} from '../lib/live.mjs'
import {Playout} from '../lib/playout.mjs'
import {Echo} from '../lib/echo.mjs'
import {convert} from '../lib/ima.mjs'
import WebSocket from 'ws'
import assert from 'node:assert/strict'
const sparse=process.argv[2]==='sparse'
const batch=sparse||process.argv[2]==='batch'
const remote=batch||process.argv[2]==='gateway'
const dir=new URL('../../.private/',import.meta.url)
const read=n=>readFileSync(new URL(n,dir))
const length=batch?93:95, mic=Buffer.alloc(length*48000),out=Buffer.alloc(mic.length)
const schedule=[[600,'fifty'],[10800,'stop'],[16700,'follow'],[22200,'resume'],[32400,'follow'],[38500,'finish']]
for(const [ms,name] of schedule){
 const clip=read('eve-audio/'+name+'.pcm')
 assert(clip.length>4000)
 clip.copy(mic,ms*48)
}
let bytes=0
let socket,echo,live,played=0,next=0,stalls=0,i=0
const sending=[],delays=[],replies=[],cuts=[],refs=new Playout(0,Buffer.alloc(960))
function receive(payload){
 delays.push(Date.now()-start-replies.length*20)
 const frame=convert(payload,false)
 assert(!(frame[0]&4),'unexpected stop')
 if(frame[0]&8){next=replies.length;cuts.push(next*20);console.log('cut',next*20)}
 replies.push(frame)
}
if(remote){
 const headers={authorization:'Bearer '+read('test-a.token').toString().trim(),'x-minute-lab':'1','x-minute-buffer':'adaptive','x-minute-codec':batch?'ima3':'ima1'}
 if(sparse)headers['x-minute-sparse']='1'
 socket=new WebSocket('wss://miss-minute-constellation-agent.vercel.app/api/voice',{headers,perMessageDeflate:false})
 await new Promise((ok,fail)=>{socket.once('open',ok);socket.once('error',fail)})
 socket.on('message',d=>{
   bytes+=d.length
   if(sparse){
     let pos=0
     for(let j=0;j<3;j++){
       assert(pos<d.length)
       const size=d[pos]&1?244:1
       assert(pos+size<=d.length)
       const block=Buffer.alloc(244)
       d.copy(block,0,pos,pos+size)
       receive(block)
       pos+=size
     }
     assert.equal(pos,d.length)
     return
   }
   assert.equal(d.length,batch?732:244)
   for(let j=0;j<d.length;j+=244)receive(d.subarray(j,j+244))
 })
}else{
 echo=new Echo(true,true)
 live=liveConversation({adaptive:true,lab:true,route:async()=>undefined,send:async()=>({}),box:{},log:console.log,
 trace:(who,t)=>{if(who!=='error')process.stdout.write(' '+i*20+' '+who+' '+t)}})
}
const start=Date.now()
for(;i<length*50;i++){
 const packet=Buffer.alloc(961)
 packet[0]=played?(batch?1:2)*(i+1-played):0
 for(let k=0;k<480;k++){
   const j=i*480+k
   const f=d=>j>=d?out.readInt16LE(2*(j-d)):0
   const noise=i>=400&&i<465?9000*Math.exp(-(j%9600)/750)*Math.sin(j*.09):0
   const x=noise+mic.readInt16LE(j*2)/12+1.6*(f(607)-.52*f(616)+.33*f(703)+.12*f(998))
   packet.writeInt16LE(Math.round(Math.min(32767,Math.max(-32768,x))),1+2*k)
 }
 const wire=convert(packet,true)
 if(remote){
   assert.equal(socket.readyState,1)
   sending.push(wire)
   if(sending.length===(batch?3:1))socket.send(Buffer.concat(sending.splice(0)))
 }
 else{
   const raw=convert(wire,false)
   echo.frame(raw.subarray(1),refs.reference(raw[0])).copy(raw,1)
   const [flags,chunk]=live.step(raw,echo.candidate)
   const returned=convert(Buffer.concat([Buffer.of(flags),chunk]),true)
   receive(returned)
   refs.push(replies.at(-1).subarray(1))
 }
 played=0
 if(i-next>=15){
   if(next>=replies.length)stalls++
   else{
     const d=replies[next++]
     if(d[0]&1){d.copy(out,i*960,1);played=next}
   }
 }
 await delay(Math.max(0,start+20*(i+1)-Date.now()))
}
if(remote){await delay(1600);socket.close()}else{await live.close();echo.close()}
const delaysByFrame=delays.slice()
delays.sort((a,b)=>a-b)
console.log({bytes,received:replies.length,cuts,stalls,p95:delays[Math.floor(delays.length*.95)],max:delays.at(-1)})
writeFileSync(new URL('eve-audio/'+(remote?'room':'local')+'-dialog.pcm',dir),out)
assert.equal(replies.length,length*50)
if(sparse){
 assert(bytes<244*length*50)
 assert.equal(cuts.length,2,'expected only two interruptions')
 for(const [index,start] of [10800,32400].entries()){
   const arrival=cuts[index]+delaysByFrame[cuts[index]/20]
   assert(cuts[index]>=start&&arrival-start<=800,'unexpected or late interruption at '+arrival)
 }
}
process.exit(0)
