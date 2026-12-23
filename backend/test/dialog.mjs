// Feed a delayed, clipped copy of live speaker output back into the real gateway.
// Synthetic waveform only, lab mode disables all tools and durable history.
import WebSocket from 'ws'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
const dir=new URL('../../.private/',import.meta.url)
const read=name=>readFileSync(new URL(name,dir))
const headers={authorization:'Bearer '+read('test-a.token').toString().trim(),'x-minute-lab':'1','x-minute-buffer':'adaptive'}
const socket=new WebSocket('wss://miss-minute-constellation-agent.vercel.app/api/voice',{headers,perMessageDeflate:false})
await new Promise((ok,fail)=>{socket.once('open',ok);socket.once('error',fail)})
const mic=Buffer.alloc(22*48000),out=Buffer.alloc(mic.length),replies=[]
for(const [ms,name] of [[700,'count'],[7800,'stop'],[14500,'follow']]){
 const clip=read('eve-audio/'+name+'.pcm')
 assert.ok(clip.length>4000)
 clip.copy(mic,ms*48)
}
let played=0,next=0,cuts=[],underruns=0
socket.on('message',d=>{
 assert.equal(d.length,961)
 assert.equal(d[0]&4,0)
 if(d[0]&8){next=replies.length;cuts.push(replies.length*20)}
 replies.push(d)
})
let seed=123
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648-1)
const start=Date.now()
for(let i=0;i<1100;i++){
 const packet=Buffer.alloc(961)
 packet[0]=played?2*(i+1-played):0
 for(let k=0;k<480;k++){
   const j=i*480+k
   const f=d=>j>=d?out.readInt16LE(2*(j-d)):0
   const noise=i>=230&&i<280?9000*Math.exp(-(j%9600)/750)*Math.sin(j*.09):
     i>=300&&i<350?1400*rand()*(.5+.5*Math.sin(j*.001)):0
   const x=noise+mic.readInt16LE(j*2)/16+1.6*(f(607)-.52*f(616)+.33*f(703)+.12*f(998))
   packet.writeInt16LE(Math.round(Math.min(32767,Math.max(-32768,x))),1+2*k)
 }
 socket.send(packet)
 played=0
 if(i-next>=15){
   if(next>=replies.length)underruns++
   else{
     const d=replies[next++]
     if(d[0]&1){d.copy(out,i*960,1);played=next}
   }
 }
 await delay(Math.max(0,start+20*(i+1)-Date.now()))
}
await delay(1000)
socket.close()
console.log({received:replies.length,cuts,underruns})
writeFileSync(new URL('eve-audio/room-dialog.pcm',dir),out)
assert.equal(replies.length,1100)
assert.equal(cuts.length,1,'expected one spoken interruption')
assert.ok(cuts[0]>=7800&&cuts[0]<=8600,'unexpected cut outside spoken interruption')
