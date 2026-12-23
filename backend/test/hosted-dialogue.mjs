// Explicit paid test. Only pinned macOS speech synthesis fixtures may be sent.
// No microphone, serial port, physical volume change, profile or agent actions.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import {convert} from '../lib/ima.mjs'

const [mode,fixtures,stage,tokenFile,out]=process.argv.slice(2)
assert.ok(mode==='--check'||mode==='--once')
const hashes=[
 'b3a6de91c8db04faceb207bf746a6df1575fa338fc60692981001950b472c162',
 '59d601b2e9ba21c35e15d5adf80e4b03c5ddf6ff00762a9d705289899468da64',
 '45c92ca9487750f63b93af14381fe97e7310d50231f2493c13a3cc7be9184b3c',
 '1cf92a2a2fe94692aed3015ad0d1311ebf430200104284a2f25305eb6f52293e',
 'bf56e76028b6bb3ff2698d14c11d7c93bd3849cec2ccef0a8ca473c80eac702f'
]
const ids=[1,2,4,5,6]
const prompts=ids.map((k,i)=>{
  const audio=readFileSync(join(fixtures,'ask'+k+'.pcm'))
  assert.equal(createHash('sha256').update(audio).digest('hex'),hashes[i])
  // Compensate for the normal 11x microphone input gain.
  for(let j=0;j<audio.length;j+=2)audio.writeInt16LE(Math.round(audio.readInt16LE(j)/3),j)
  return audio
})
if(mode==='--check'){console.log('Five pinned synthetic inputs verified');process.exit(0)}
const host=readFileSync(join(stage,'host.private'),'utf8').trim()
assert.match(host,/^miss-minute-constellation-agent-[a-z0-9]{9}-wintermute-team\.vercel\.app$/)
const cookie=readFileSync(join(stage,'auth.private'),'utf8').trim()
if(!/^Cookie: _vercel_jwt=[!-~]+$/.test(cookie))throw Error('Missing deployment grant')
mkdirSync(out,{mode:0o700})
const headers={Cookie:cookie.slice(8),Authorization:'Bearer '+readFileSync(tokenFile,'utf8').trim(),
 'X-Minute-Lab':'1','X-Minute-Audio':'fd1','X-Minute-Buffer':'adaptive',
 'X-Minute-Codec':'ima3','X-Minute-Sparse':'1','X-Minute-Scope':'1'}
const socket=new WebSocket('wss://'+host+'/api/voice',{headers,handshakeTimeout:12000,maxPayload:732})
const stats={observations:[],cuts:[],votes:[],notices:[],sent:0,received:0,rendered:0,late:0}
const audio=[],queue=[]
let error
socket.on('error',()=>{error=Error('Voice socket error')})
socket.on('message',data=>{
  try{
    let pos=0
    for(let i=0;i<3;i++){
      const flags=data[pos],size=flags&1?244:1
      assert.ok(pos+size<=data.length)
      const pcm=flags&1?convert(data.subarray(pos,pos+size),false).subarray(1):null
      queue.push({seq:stats.received++,pcm,flags})
      pos+=size
    }
    assert.equal(pos,data.length)
  }catch{error=Error('Invalid reply batch')}
})
const silent=Buffer.alloc(960)
const peak=pcm=>{
  let p=0
  for(let i=0;i<960;i+=2)p=Math.max(p,Math.abs(pcm.readInt16LE(i)))
  return p
}
const watchdog=setTimeout(()=>socket.terminate(),150000)
try{
  await once(socket,'open')
  const start=performance.now()
  let phase=0,source=null,offset=0,begin=-1,last=-1,previous=-1,questionAt=-1,muted=false
  let complete=false
  function ask(tick){
    source=prompts[phase];offset=0
    const prompt=ids[phase++]
    stats.observations.push({prompt,onset:tick*20})
    if(prompt===2||prompt===5)questionAt=tick
    begin=last=-1
    console.log('Synthetic prompt',prompt,tick*20)
  }
  for(let tick=0;tick<6900&&!complete;tick+=3){
    await delay(Math.max(0,start+20*tick-performance.now()))
    if(error)throw error
    assert.equal(socket.readyState,WebSocket.OPEN)
    const blocks=[]
    for(let i=tick;i<tick+3;i++){
      // Start with 1.4 seconds of headroom, preserve all frames under jitter.
      const item=i>=70?queue.shift():undefined
      if(i>=70&&!item)stats.late++
      if(i>300&&!item&&stats.late>240)throw Error('No relay progress')
      if(item?.flags&8){stats.cuts.push(i*20);muted=false;previous=-1}
      if(item?.flags&128)stats.notices.push(i*20)
      if(item?.flags&4)complete=true
      let age=0,evidence=8
      if(questionAt>=0&&i-questionAt>=10){
        assert.ok(previous>=0&&i-previous<=254)
        age=i-previous;evidence=1;muted=true;questionAt=-1
        stats.votes.push(i*20)
      }
      const played=!muted&&item?.pcm
      if(played){
        age=i-item.seq
        assert.ok(age>0&&age<=254)
        previous=item.seq;stats.rendered++
      }
      const pcm=played||silent
      audio.push(pcm)
      if(!source&&questionAt<0&&!muted&&peak(pcm)>160){
        if(begin<0)begin=i
        last=i
      }
      if(!phase&&i===140)ask(i)
      else if(!source&&begin>=0&&questionAt<0&&!muted){
        if((phase===1||phase===3)&&i-begin>=250&&last===i)ask(i)
        else if((phase===2||phase===4)&&i-last>=105)ask(i)
        else if(phase===5&&i-last>=260)complete=true
      }
      const raw=Buffer.alloc(961)
      if(source){
        source.copy(raw,1,offset,offset+960)
        offset+=960
        if(offset>=source.length)source=null
      }
      raw[0]=age
      const packet=convert(raw,true)
      packet[243]|=evidence<<4
      blocks.push(packet)
    }
    socket.send(Buffer.concat(blocks));stats.sent+=3
  }
  for(let i=0;i<100&&stats.received<stats.sent;i++)await delay(20)
  assert.equal(stats.received,stats.sent)
  assert.equal(stats.observations.length,5)
  assert.equal(stats.cuts.length,2)
  assert.deepEqual(stats.notices,[])
  assert.ok(complete)
}finally{
  clearTimeout(watchdog)
  socket.close()
  writeFileSync(join(out,'report.json'),JSON.stringify(stats,null,2),{mode:0o600})
  writeFileSync(join(out,'output.pcm'),Buffer.concat(audio),{mode:0o600})
  console.log(stats)
}
