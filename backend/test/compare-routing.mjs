// Explicit online evaluation only. No tool execution, mailbox, worker or private conversation.
import {execFileSync} from 'node:child_process'
import {LiveWS} from 'openai/resources/live/ws'
import OpenAI from 'openai'
import {decide,settings,parseProposal} from '../lib/decision.mjs'
import {setTimeout as delay} from 'node:timers/promises'
if(process.argv[2]!=='--synthetic')throw Error('Supply --synthetic and a fixture manifest')
const {directory,clips}=JSON.parse((await import('node:fs')).readFileSync(process.argv[3]))
for(const {file,expected} of clips){
  const audio=execFileSync('ffmpeg',['-loglevel','error','-i',file,'-ar','24000','-ac','1','-f','s16le','-'],{maxBuffer:2000000})
  const ws=new LiveWS(new OpenAI())
  let user='',native,delegated=false,end,elapsed,fail,spoken=false
  ws.on('error',e=>{fail=e.code||e.error?.code||'upstream'})
  ws.on('event',e=>{
    if(e.type==='session.input_transcript.delta')user+=e.delta
    if(e.type==='session.output_transcript.delta')spoken=true
    if(e.type==='session.delegation.created')delegated=true
    if(e.type==='response.event'&&e.event.type==='response.output_item.done'&&e.event.item.type==='function_call'){
      native=parseProposal(e.event.item);elapsed=Date.now()-end
    }
  })
  await new Promise((resolve,reject)=>{ws.socket.once('open',resolve);ws.socket.once('error',reject)})
  ws.send({type:'session.start',session:{model:'gpt-live-1.1',
    instructions:'Speak naturally for ordinary chat. Always delegate work, memory, messages, agent questions, Huddles and status. Wait for results.',
    audio:{format:{type:'audio/pcm',rate:24000},output:{voice:'marin'}},
    delegation:{type:'responses',responses:{...settings,instructions:settings.instructions+' Directory: '+JSON.stringify(directory)}}}})
  try{
    end=Date.now()+audio.length/48
    for(let i=0;!fail&&!native&&i<audio.length+48000*12;i+=4800){
      ws.send({type:'session.input_audio.append',audio:(i<audio.length?audio.subarray(i,i+4800):Buffer.alloc(4800)).toString('base64')})
      await delay(100)
    }
  }finally{ws.socket.close()}
  if(!user){console.log({expected,fail,delegated,spoken});continue}
  const at=Date.now()
  const b=await decide({user,directory},()=>{})
  console.log({user,expected,delegated,spoken,native:native?.action,targets:native?.targets,elapsed,
    gateway:b.action,peers:b.targets,decisionMs:Date.now()-at})
}
