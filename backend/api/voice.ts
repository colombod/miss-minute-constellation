import {Numerals} from '../lib/numerals.mjs'
import {reserve} from '../lib/budget.ts'
import {mini} from '../lib/meter.mjs'
import {reply} from '../lib/realtime.ts'
import {waitUntil} from '@vercel/functions'
import {unpack,BatchOrder,downlink,voiceFailure} from '../lib/wire.mjs'
import {convert,speakerBlock} from '../lib/ima.mjs'
import {Playout} from '../lib/playout.mjs'
import {update,outbox} from '../lib/outbox.ts'
import {propose} from '../lib/planner.ts'
import {nativeMemory} from '../lib/memory.mjs'
import type {Directory} from '../lib/directory.ts'
import {route,type Plan} from '../lib/wrath.ts'
import {createServer} from 'node:http'
import {WebSocketServer} from 'ws'
import * as sdk from '@openai/agents-realtime'
import {workspace} from '../lib/access.ts'
import {publicKey} from '../lib/paired.ts'
import {POST} from './turn.ts'
import {conversation} from '../lib/conversation.mjs'
import {duplexCheck} from '../lib/duplex-check.mjs'
import {liveConversation} from '../lib/live.mjs'
import {mailbox} from './wrath.ts'
import {openingFor} from '../lib/opening.ts'
import {uuid} from '../lib/events.ts'
import {Echo} from '../lib/echo.mjs'

const silence=Buffer.alloc(960), empty=Buffer.alloc(961)
const sockets=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:961})
const server=createServer((_,res)=>res.writeHead(426,{'Cache-Control':'no-store'}).end())
server.on('upgrade',(req,socket,head)=>{
  const authorization=req.headers.authorization||''
  const id=workspace(authorization,publicKey)
  if(!id){
    socket.end('HTTP/1.1 401 Unauthorized\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n')
    return
  }
  const lead=req.headers['x-minute-buffer']==='16'?16:10
  const useLive=req.headers['x-minute-live']!=='legacy'
  if(!useLive){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return}
  const adaptive=useLive&&req.headers['x-minute-buffer']==='adaptive'
  const lab=useLive&&req.headers['x-minute-lab']==='1'
  const check=req.headers['x-minute-check']==='1'
  const batched=adaptive&&req.headers['x-minute-codec']==='ima3'
  const sparse=batched&&req.headers['x-minute-sparse']==='1'
  const duplex=sparse&&req.headers['x-minute-audio']==='fd1'
  const scoped=duplex&&!check&&req.headers['x-minute-scope']==='1'
  const question=req.headers['x-minute-question']
  const questionKey=scoped&&!lab&&uuid(question)?question:''
  const inbox=req.headers['x-minute-inbox']
  if(inbox!==undefined&&(!scoped||lab||question!==undefined||!uuid(inbox))){
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');return
  }
  const replay=check&&lab&&duplex
  const ping=check&&!replay
  const compact=batched||adaptive&&!check&&req.headers['x-minute-codec']==='ima1'
  sockets.handleUpgrade(req,socket,head,ws=>{
    const send=async (data:unknown)=>{
      const response=await POST(new Request('https://voice.invalid/api/turn?mode=live',{
        method:'POST',headers:{authorization,'content-type':'application/json'},body:JSON.stringify(data)
      }))
      if(!response.ok)throw Error('Voice service')
      return response.json()
    }
    let settle:Awaited<ReturnType<typeof reserve>>|undefined
    const charges:Parameters<Awaited<ReturnType<typeof reserve>>>[0]=[]
    const narrate=(line:string)=>{
      const work=(async()=>{
        const finish=await reserve(id,'tts')
        const rows:Parameters<typeof finish>[0]=[]
        let result
        try{
          result=await reply(line,[],process.env.OPENAI_API_KEY||'',undefined,undefined,undefined,usage=>{
            if(usage)rows.push(mini(usage))
          })
        }catch(error){
          await finish(rows,false)
          throw error
        }
        await finish(rows,rows.length===1)
        return result
      })()
      waitUntil(work.then(()=>{},()=>{}))
      return work
    }
    const recover=async(question:string)=>{
      // Reserve a position before opening the socket. An incomplete usage
      // event or early downstream close keeps the entire existing Live hold.
      const index=charges.push({model:'gpt-realtime-2.1-mini',feature:'recovery',usd:0,final:false})-1
      return reply({question},[],process.env.OPENAI_API_KEY||'',undefined,undefined,undefined,usage=>{
        if(usage)charges[index]={...mini(usage),feature:'recovery',final:true}
      })
    }
    const start=Date.now()
    let last=start,count=0,echo:Echo|undefined,agent:ReturnType<typeof conversation>|ReturnType<typeof liveConversation>|undefined
    let processed=0,cuts=0,longest=0,slowest=0,previous=start
    const order=new BatchOrder()
    const refs=duplex?undefined:new Playout(adaptive?0:lead,silence)
    const first=voiceFailure((event:string,frames:number,quietMs:number)=>
      console.info('voice first observation',event,frames,quietMs))
    const observe=(event:string)=>first(event,count,Date.now()-last)
    const stop=(event:string,code?:number)=>{
      observe(event)
      if(code)ws.close(code)
      else ws.terminate()
    }
    const timer=setInterval(()=>{
      if(Date.now()-last>6500)stop('idle timeout')
      else if(Date.now()-start>185000)stop('duration limit')
    },1000)
    ws.on('error',()=>stop('socket error'))
    ws.once('close',code=>{
      if(code===1006)observe('abnormal close')
      if(!check)console.info('voice ended',code,count)
      if(replay)console.info('fd replay closed',code,count,processed,cuts,longest,slowest)
      clearInterval(timer)
      echo?.close()
      const closing=agent?.close().catch(()=>console.warn('Close failed'))
      if(settle){
        const finish=settle
        waitUntil((async()=>{
          await closing
          await new Promise(resolve=>setTimeout(resolve,2100))
          if(agent&&'finishUsage' in agent)agent.finishUsage()
          await finish(charges)
        })().catch(()=>console.warn('Usage reservation held')))
      }
    })
    ws.on('message',(packet,binary)=>{
      last=Date.now()
      if(replay){longest=Math.max(longest,last-previous);previous=last}
      if(!binary||!Buffer.isBuffer(packet)||packet.length!==(ping?961:batched?732:compact?244:961)||(!adaptive&&packet[0]>1)||(count+=batched?3:1)>60+(last-start)/17||
         ws.bufferedAmount>(batched?65536:32000)||ping&&(count>150||!packet.equals(empty))||replay&&count>600){
        stop('packet policy',1008)
        return
      }
      if(ping){ws.send(empty);return}
      const processBatch=async()=>{
        if(ws.readyState!==1)return
        const began=Date.now()
        if(!agent&&check)agent=duplexCheck()
        if(!agent){
          const opening=inbox?await openingFor(id,inbox):undefined
          if(inbox&&!opening){stop('inbox changed',1008);return}
          if(ws.readyState!==1)return
          try{settle=await reserve(id,'live')}catch{stop('budget unavailable',1013);return}
          if(ws.readyState!==1){await settle([{model:'gpt-live-1.1',usd:0}]);return}
          if(!duplex)echo=new Echo(adaptive,adaptive)
          const log=(event:string)=>console.info(event)
          agent=useLive?liveConversation({questionKey,opening,
            plan:lab?undefined:(user:string,dir:Directory,context:object,signal:AbortSignal)=>propose(id,user,dir,context,signal),
            memory:lab?undefined:(plan:Plan,signal:AbortSignal)=>nativeMemory(authorization,id,crypto.randomUUID(),plan,signal),
            readReply:scoped&&!lab?async (key:string)=>(await outbox(id).load()).items.find(item=>item.key===key)?.text:undefined,
            narrate:scoped&&!lab?narrate:undefined,recover,numerals:new Numerals(),onUsage:row=>charges.push(row),adaptive,duplex,scoped,lab,route:lab?async()=>undefined:route,id,authorization:lab?'':authorization,settle:(key:string,interrupted=false)=>{
              const receipt=opening?.key===key?opening.finish(interrupted):update(id,key,'supersede')
              const saved=receipt.catch(()=>{log('receipt unavailable');return false})
              waitUntil(saved)
              return saved
            },box:mailbox(id),send:lab?async()=>({}):send,log}):conversation(sdk,send,log,false,lead)
        }
        const responses:Buffer[]=[]
        let terminal=false
        for(const {control,pcm,evidence} of unpack(packet,batched,compact,duplex)){
          if(terminal){responses.push(convert(empty,true));continue}
          if(control&1)echo?.cut()
          const clean=echo&&refs?echo.frame(pcm,refs.reference(control)):pcm
          const [flags,frame]=agent.step(Buffer.concat([Buffer.of(control&255),clean]),echo?.candidate??undefined,control,evidence)
          if(replay&&Number(flags)&8)cuts++
          const output=Buffer.concat([Buffer.of(Number(flags)),frame as Buffer])
          const wire=duplex&&!check?speakerBlock(output):compact?convert(output,true):output
          refs?.push(compact?convert(wire,false).subarray(1):frame as Buffer)
          responses.push(wire)
          terminal=!!(Number(flags)&4)
        }
        ws.send(downlink(responses,sparse),err=>{if(err)stop('write error')})
        if(terminal)ws.close(1000)
        else if(adaptive&&'classified' in agent)await agent.classified()
        if(replay){
          processed+=3
          slowest=Math.max(slowest,Date.now()-began)
          if(processed===3||processed%150===0)console.info('fd replay processed',processed,slowest)
        }
      }
      if(!order.submit(batched?3:1,processBatch,()=>stop('batch error',1011)))stop('queue full',1013)
    })
  })
})
export default server
