import WebSocket from 'ws'
import {readFileSync} from 'node:fs'

const diagnostic=process.argv.includes('--test')
const token=readFileSync(new URL('../.private/'+(diagnostic?'test-b':'badge')+'.token',import.meta.url),'utf8').trim()
const lead=16, size=961
const headers={Authorization:'Bearer '+token,'X-Minute-Buffer':String(lead)}
if(diagnostic)headers['X-Minute-Lab']='1'
const socket=new WebSocket('wss://miss-minute-constellation-agent.vercel.app/api/voice',{
  headers,handshakeTimeout:1750,maxPayload:size,followRedirects:false,perMessageDeflate:false
})
const silent=Buffer.alloc(size),end=Buffer.alloc(size)
silent[0]=2
end[0]=4
let buffer=Buffer.alloc(0),sent=0,received=0,retired=0,done=false
const responses=new Map()
function close(){
  if(done)return
  done=true
  responses.clear()
  socket.close()
  process.stdin.pause()
  setTimeout(()=>socket.terminate(),1200).unref()
}
socket.on('error',()=>close())
socket.on('close',()=>close())
socket.on('message',(data,binary)=>{
  if(done)return
  if(!binary||data.length!==size||++received>sent||data[0]&~7)return close()
  if(data[0]&4)return close()
  if(received>retired)responses.set(received,data)
})
socket.once('open',()=>{
  if(done)return
  process.stdin.on('data',data=>{
    buffer=Buffer.concat([buffer,data])
    while(buffer.length>=size&&!done){
      const packet=buffer.subarray(0,size)
      buffer=buffer.subarray(size)
      if(packet[0]>1||sent-received>=90||socket.bufferedAmount>size*90){
        process.stdout.write(end)
        return close()
      }
      ++sent
      if(packet[0]){
        // In-flight packets have no turn ID. Their ordered positions still
        // identify every response belonging to the pre-tap window.
        retired=sent
        responses.clear()
      }
      socket.send(packet)
      const due=sent-lead
      process.stdout.write(responses.get(due)??silent)
      responses.delete(due)
      retired=Math.max(retired,due)
    }
  })
  process.stdin.once('end',close)
  process.stdout.write('R')
})
