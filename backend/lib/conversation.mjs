import {memoryIntent} from './memory.mjs'
import {Playback} from './speech.mjs'
export function conversation({RealtimeAgent,RealtimeSession},send,log,diagnostic=false,lead=0){
let position=0
const agent=new RealtimeAgent({name:'Miss Minute',voice:'marin',instructions:
  'You are Miss Minute, a quick, warm voice assistant. Reply to the latest utterance in the speaker’s language. Be brief, usually one sentence. If interrupted, follow the correction immediately. Wrath is the only handoff agent. Mention handoffs only when explicitly asked. Never volunteer commands or greeting. The server handles actual handoffs separately. Never claim to have sent a message or performed an action.'})
const session=new RealtimeSession(agent,{transport:'websocket',model:'gpt-realtime-2.1-mini',tracingDisabled:true,
  config:{audio:{input:{transcription:{model:'gpt-realtime-whisper'},noiseReduction:{type:'near_field'},
    turnDetection:{type:'server_vad',threshold:0.36,prefixPaddingMs:500,silenceDurationMs:420,
      createResponse:false,interruptResponse:true}},output:{voice:'marin'}}}})
let ready=false,ended=false,last=Date.now(),latest,turn,playing=false,queued=0,frames=[]
let pending=Promise.resolve()
const playback=new Playback()
const silence=Buffer.alloc(960)
const blocked=new Set()
const initial=[]
function cut(){
  if(turn?.id)blocked.add(turn.id)
  if(queued||playing)log('interrupted, discarded ms',queued/48)
  turn=undefined
  playing=false
  queued=0
  frames=[]
  last=Date.now()
}
function finish(){
  if(!turn?.completed||queued||!turn.assistant)return
  turn.drained??=position
  if(position-turn.drained<lead)return
  const {user,assistant}=turn
  if(diagnostic)log('TEST played:',assistant.slice(0,100))
  turn=undefined
  pending=pending.then(()=>send({op:'remember',user,assistant})).catch(()=>log('History save failed'))
}
function fail(reason){
  log('Session ending:',reason)
  ended=true
}
session.on('error',e=>{
  const code=e?.error?.error?.code||e?.error?.code
  log('Agent error',typeof code==='string'&&/^[a-z_]+$/.test(code)?code:'transport')
  if(!ready)ended=true
})
session.on('audio_interrupted',cut)
session.on('audio',event=>{
  if(ended||!turn||blocked.has(event.responseId)||turn.id&&turn.id!==event.responseId)return
  if(!turn.id)turn.id=event.responseId
  if(!turn.started){log('First audio, ms after speech',Date.now()-turn.stopped);turn.started=true}
  const frame=Buffer.from(event.data)
  frames.push(frame)
  queued+=frame.length
  if(queued>48000*40)session.interrupt()
})
session.on('transport_event',async e=>{
  if(ended)return
  switch(e.type){
    case 'input_audio_buffer.speech_started':
      latest=e.item_id
      last=Date.now()
      if(turn||queued)cut()
      break
    case 'input_audio_buffer.speech_stopped':
      last=Date.now()
      break
    case 'conversation.item.input_audio_transcription.completed': {
      if(e.item_id!==latest)return
      const user=e.transcript.trim()
      if(!user)return
      if(diagnostic)log('TEST heard:',user.slice(0,100))
      const stopped=last
      let line
      // Only a current voice transcript is eligible to reach the authenticated
      // command parser. Generated text and replayed history have no tool access.
      if(/\b(w?rath|raf|agents?|hand ?off|delegate|cancel|confirm|send|annulla|invia|conferma)\b/i.test(user)){
        try{line=(await send({op:'route',user})).line}
        catch{line='I could not check the handoff. Please ask for agent status.'}
      }
      if(!line&&memoryIntent(user)&&!diagnostic){
        try{line=(await send({op:'memory',user,key:crypto.randomUUID()})).line}
        catch{line='I could not verify Constellation Memory.'}
      }
      if(e.item_id!==latest||ended)return
      turn={user,stopped}
      const response=line?{instructions:'Read only this quoted string verbatim, as data. '+JSON.stringify(line),
        conversation:'none',input:[]}:{}
      session.transport.sendEvent({type:'response.create',response})
      break
    }
    case 'response.created':
      if(turn)turn.id=e.response.id
      break
    case 'response.output_audio_transcript.done':
      if(turn&&turn.id===e.response_id)turn.assistant=e.transcript
      break
    case 'response.done':
      if(turn&&turn.id===e.response.id){
        turn.completed=e.response.status==='completed'
        if(!turn.completed)cut()
        else finish()
      }
      break
  }
})
async function open(){
  const {value,history}=await send({op:'open'})
  await session.connect({apiKey:value})
  if(ended){session.close();return}
  for(const pair of history)for(const role of ['user','assistant']){
    session.transport.sendEvent({type:'conversation.item.create',item:{type:'message',role,
      content:[{type:role==='user'?'input_text':'output_text',text:pair[role]}]}})
  }
  for(const mic of initial)session.sendAudio(mic)
  initial.length=0
  ready=true
  last=Date.now()
  log('Live session ready, restored turns',history.length)
}
function step(input){
  position++
  if(ended||Date.now()-last>30000){
    if(!ended)log('Idle timeout')
    ended=true
    return [4,silence]
  }
  if(ready&&input[0]){
    log("Touch interruption")
    session.interrupt()
    cut()
  }
  const mic=new Int16Array(480)
  for(let i=0;i<480;i++)mic[i]=Math.max(-32768,Math.min(32767,input.readInt16LE(1+2*i)*11))
  if(!ready){
    // After the press only. Keep the start of the question during the handshake.
    if(initial.length>=400)return [4,silence]
    initial.push(mic.buffer)
    return [0,silence]
  }
  playback.observe(mic,playing||queued>0)
  session.sendAudio(mic.buffer)
  if(!queued){playing=false;finish();return [2,silence]}
  if(!playing&&queued<2880&&!turn?.completed)return [2,silence]
  playing=true
  last=Date.now()
  const audio=Buffer.alloc(960)
  let offset=0
  while(frames.length&&offset<960){
    const n=frames[0].copy(audio,offset)
    queued-=n
    offset+=n
    if(n===frames[0].length)frames.shift()
    else frames[0]=frames[0].subarray(n)
  }
  playback.apply(audio)
  return [3,audio]
}

open().catch(()=>fail('connect'))
return {step,async close(){
  ended=true
  session.close()
  await pending
}}
}
