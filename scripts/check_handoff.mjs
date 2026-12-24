// Real relay, compact downlink, gateway and reply scope. Synthetic provider,
// onset, microphone, link timing and completed writes. No hardware or network.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {EventEmitter,once} from 'node:events'
import {createInterface} from 'node:readline'
import {liveConversation} from '../backend/lib/live.mjs'
import {convert} from '../backend/lib/ima.mjs'
import {downlink} from '../backend/lib/wire.mjs'

async function exercise(answer,dropReceipts=false){
  const sockets=[],logs=[],submitted=[],received=[]
  const create=()=>{
    const s=Object.assign(new EventEmitter(),{socket:new EventEmitter(),send(){},close(){}})
    sockets.push(s)
    return s
  }
  const live=liveConversation({adaptive:true,duplex:true,scoped:true,lab:true,create,
    gate:{reset(){},push:pcm=>({pcm,onset:true})},box:{},id:'offline',send:async()=>({}),log:x=>logs.push(x)})
  const emit=(kind,delta)=>sockets.at(-1).emit('event',{type:'session.'+kind,delta})
  const audio=(frames,value)=>emit('output_audio.delta',Buffer.alloc(960*frames,value).toString('base64'))
  const child=spawn(process.argv[2],['handoff'],{stdio:['pipe','pipe','inherit'],timeout:5000})
  const exited=once(child,'exit')
  let n=0,cuts=0,batch=[]
  const now=Date.now
  try{
    Date.now=()=>100000+n*20
    emit('started')
    emit('input_transcript.delta','Count')
    for await(const line of createInterface({input:child.stdout})){
      const [age,evidence,owner,ack,sample,total]=line.split(' ').map(Number)
      cuts=total
      if(ack&&sample){
        if(n<105)assert.equal(owner,1)
        else {assert.equal(owner,2);assert.ok(sample<0);submitted.push(ack)}
      }
      if(n%20===0&&n<105)audio(20,5)
      if(n===159){assert.equal(sockets.length,2);emit('started')}
      if(n===164)audio(3,0)
      if(n===224)emit('input_transcript.delta','What is two plus two?')
      if(n===228)audio(10,0)
      if(n===245&&answer){emit('output_transcript.delta','Four.');audio(12,250)}
      const withheld=dropReceipts&&n+1-age>=246&&evidence!==1
      if(!withheld&&age&&evidence!==1&&n+1-age>=246)received.push(n+1-age)
      const input=Buffer.alloc(961)
      input.writeInt16LE(1,1)
      const [flags,pcm]=live.step(input,undefined,withheld?0:age*2,evidence)
      assert.equal(flags&4,0)
      batch.push(convert(Buffer.concat([Buffer.of(flags),pcm]),true))
      if(++n%3===0){
        const body=downlink(batch,true),size=Buffer.alloc(2)
        size.writeUInt16LE(body.length)
        child.stdin.write(Buffer.concat([size,body]))
        batch=[]
      }
    }
    assert.equal((await exited)[0],0)
    assert.equal(n,360)
    assert.equal(cuts,1)
    assert.ok(logs.includes('handoff recognized'))
    assert.equal(logs.filter(x=>x==='first audio received').length,2)
    // The original count and its replacement must earn independent receipts.
    const reports=['answer nonquiet offered 1','answer write confirmed 1']
    if(answer)reports.push('answer nonquiet offered 246')
    if(answer&&!dropReceipts)reports.push('answer write confirmed 246')
    assert.deepEqual(logs.filter(x=>x.startsWith('answer ')),reports)
    const expected=answer?Array.from({length:12},(_,i)=>246+i):[]
    assert.deepEqual(submitted,expected)
    assert.deepEqual(received,dropReceipts?[]:expected)
  }finally{
    Date.now=now
    child.kill()
    await live.close()
  }
}
await exercise(false)
await exercise(true,true)
await exercise(true)
