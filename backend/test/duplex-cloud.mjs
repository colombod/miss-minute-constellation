// Explicit check header. The deployed replay route has no model or storage access.
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import WebSocket from 'ws'
import assert from 'node:assert/strict'
import {convert} from '../lib/ima.mjs'
import {setTimeout as delay} from 'node:timers/promises'

const token=readFileSync(new URL('../../.private/test-a.token',import.meta.url),'utf8').trim()
const url='wss://miss-minute-constellation-agent.vercel.app/api/voice'
for(const name of process.argv.slice(2)){
  const read=ext=>readFileSync(new URL('../../.private/duplex-research/fd-'+name+'.'+ext,import.meta.url))
  const audio=read('pcm'),e=read('events')
  const socket=new WebSocket(url,{headers:{Authorization:'Bearer '+token,'X-Minute-Check':'1',
    'X-Minute-Lab':'1','X-Minute-Audio':'fd1','X-Minute-Buffer':'adaptive',
    'X-Minute-Codec':'ima3','X-Minute-Sparse':'1'},handshakeTimeout:10000})
  const sent=[],rtt=[],cuts=[]
  let index=0,voiced=0
  socket.on('message',data=>{
    rtt.push(Math.round(performance.now()-sent[rtt.length]))
    for(let i=0;i<data.length;){
      const flags=data[i]
      if(flags&1)voiced++
      if(flags&8)cuts.push(index*20)
      index++
      i+=(flags&1)?244:1
    }
  })
  try{
    await once(socket,'open')
    let first=performance.now()
    for(let k=0;k+2<e.length;k+=3){
      const blocks=[]
      for(let j=k;j<k+3;j++){
        const block=Buffer.alloc(961)
        audio.copy(block,1,960*j,960*(j+1))
        block[0]=j>12&&!(e[j-1]&2)?10:0
        const packet=convert(block,true)
        packet[243]|=(8|(e[j]&5)|(e[j-1]&2))<<4
        blocks.push(packet)
      }
      await delay(Math.max(0,first+20*k-performance.now()))
      sent.push(performance.now())
      socket.send(Buffer.concat(blocks))
    }
    for(let n=0;n<100&&rtt.length<sent.length;n++)await delay(20)
    const sorted=rtt.toSorted((a,b)=>a-b)
    console.log(name,{returned:rtt.length,sent:sent.length,voiced,cuts,p95:sorted[Math.floor(sorted.length*.95)],max:sorted.at(-1)})
    assert.equal(rtt.length,sent.length)
    assert.ok(voiced>20)
    assert.equal(cuts.length,name.includes('talk')?2:0)
  }finally{socket.terminate()}
}
