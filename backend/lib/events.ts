import {verify} from 'node:crypto'
import {blob} from './store.ts'

export const names=['Wrath','Envy','Flask','Winry'] as const
export type Agent=string
export const enabled=():Agent[]=>names.filter(name=>process.env.MINUTE_AGENTS?.split(',').includes(name))
export function publisher(header:string|null,key:string,now=Date.now()){
  const m=/^Bearer (mma1\.events\.([a-f0-9]{32})\.([A-Za-z][A-Za-z0-9_]{0,47})\.(\d{10}))\.([\w-]{86})$/.exec(header||'')
  if(!m||Number(m[4])*1000<=now)return
  const sig=Buffer.from(m[5],'base64url')
  if(sig.toString('base64url')!==m[5]||!verify(null,Buffer.from(m[1]),key,sig))return
  return {workspace:m[2],agent:m[3] as Agent}
}

export function sender(header:string|null,key:string,agents=enabled(),now=Date.now()){
  const who=publisher(header,key,now)
  return who&&agents.includes(who.agent)?who:undefined
}

type Event={key:string,agent:Agent,text:string,kind:'notice'|'question',at:number,heard?:number,answer?:string}
type State={items:Event[],version?:string}
export const events=(id:string)=>blob<State>('minute/constellation/'+id+'.json',()=>({items:[]}))
export const uuid=(key:unknown):key is string=>typeof key==='string'&&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(key)
export function active(q:State,now=Date.now()){
  return q.items.find(e=>e.kind==='question'&&e.heard&&!e.answer&&now-e.heard<120000)
}
export function eventAction(q:State,agent:Agent,input:any,now=Date.now()){
  if(!uuid(input?.key))throw Error('key')
  q.items=q.items.filter(e=>now-e.at<86400000)
  const found=q.items.find(e=>e.key===input.key)
  if(found&&found.agent!==agent)throw Error('conflict')
  if(input.op==='publish'){
    const {key,text,kind}=input
    if(!['notice','question'].includes(kind)||typeof text!=='string'||!text.trim()||
       text.length>135||/\p{C}/u.test(text))throw Error('content')
    if(found&&(found.kind!==kind||found.text!==text))throw Error('conflict')
    if(!found){
      if(q.items.length>=96||q.items.filter(e=>!e.heard&&now-e.at<3600000).length>=8)throw Error('full')
      q.items.push({key,agent,text,kind,at:now})
      return {state:'queued',changed:true}
    }
  }else if(input.op!=='status')throw Error('operation')
  if(!found)throw Error('unknown')
  const state=found.answer?'answered':found.heard?
    found.kind==='question'&&now-found.heard>=120000?'expired':'played':
    now-found.at>=3600000?'expired':'queued'
  return {state,answer:found.answer,changed:false}
}

export function quiet(policy:string|undefined,now=Date.now()){
  if(!policy)return false
  const match=/^(\d\d)-(\d\d) (\S+)$/.exec(policy)
  if(!match||+match[1]>23||+match[2]>23)return true
  const [,start,end,zone]=match
  try{
    const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',hourCycle:'h23'}).format(now))
    return start<end?hour>=+start&&hour<+end:hour>=+start||hour<+end
  }catch{return true}
}
export function speech(q:State,agents:readonly Agent[],now=Date.now()){
  if(active(q,now))return
  const e=q.items.find(x=>!x.heard&&agents.includes(x.agent)&&now-x.at<3600000)
  if(!e)return
  const question=e.kind==='question'
  return {key:e.key,question,text:question?
    e.agent+' asks. '+e.text:
    'Message from '+e.agent+'. '+e.text}
}
export function heard(q:State,key:string,agents:readonly Agent[],now=Date.now()){
  const e=q.items.find(e=>e.key===key)
  if(!e||!agents.includes(e.agent))return false
  if(e.heard)return true
  if(speech(q,agents,now)?.key!==key)return false
  e.heard=now
  return true
}
export function answer(q:State,key:string,agent:Agent,text:string,now=Date.now()){
  const target=active(q,now)
  if(!target||target.key!==key||target.agent!==agent||!text.trim()||text.length>220)return false
  target.answer=text
  return true
}

export type ReplyDraft={key:string,agent:Agent,text:string}
type Mic={source:'mic',current:()=>boolean,heardId?:string,questionKey?:string,receipt?:()=>void,
  draft:(id:string,message:string,response?:ReplyDraft)=>void,response?:ReplyDraft,clear?:()=>void}
export async function voiceAnswer(text:string,store:ReturnType<typeof events>,live:Mic,agents=enabled()){
  const offer=/^reply to (\w+)\b[\s,:.-]+(.+)$/is.exec(text)
  // The only implicit recipient is the question the badge acknowledged.
  // Never guess an agent from a partial name or a speech-recognition alias.
  const currentQuestion=/^answer this question[\s,:.\-–—]+(.+)$/is.exec(text)
  const confirm=/^confirm reply[.!]?$/i.test(text)
  const discard=/^cancel(?: reply)?[.!]?$/i.test(text)
  if(live.response&&discard){live.clear?.();return 'Reply discarded.'}
  const named=/^tell\s+(\w+)\b[\s,:.\-–—]+(.+)$/is.exec(text)
  const bound=!!live.questionKey
  if(!bound&&named&&!agents.some(name=>name.toLowerCase()===named[1].toLowerCase()))return
  if(!bound&&!named&&!offer&&!currentQuestion&&!confirm)return
  if(live.source!=='mic'||!live.current())return
  const q=await store.load()
  if(!live.current())return
  const e=active(q)
  // The badge identifies the acknowledged question on one automatic turn.
  // Never infer a recipient from the last conversation or a model response.
  if(bound&&(!e||e.key!==live.questionKey))return 'That question has ended. Nothing sent.'
  if(!e&&named&&!bound)return // ordinary "Tell Envy ..." still needs a handoff
  if(!e||!agents.includes(e.agent))return 'No active question. Nothing sent.'
  if(bound&&/^(?:cancel(?: reply)?|stop|never mind|nevermind|skip|(?:don['’]t|do not) (?:send|reply))[.!?]*$/i.test(text)){
    live.clear?.()
    return 'OK, nothing sent.'
  }
  if(named&&named[1].toLowerCase()!==e.agent.toLowerCase())return 'That agent did not ask this question. Nothing sent.'
  // Forward a conversational answer as data. Never dispatch an instruction
  // or interpret a bare reply as a tool approval or a new handoff.
  const value=(named?.[2]??text).trim()
  if(named&&/^(?:please\s+)?to\b/i.test(value))return
  if(bound&&/^(?:please\s+)?(?:ask|message|send|hand off|agent status|confirm send|send it)\b/i.test(text))return
  if(!offer&&!currentQuestion&&!confirm&&(bound||named)){
    if(!/[\p{L}\p{N}]/u.test(value)||value.length>220||/^(?:tell|reply to|confirm|cancel|stop|repeat|what did|who asked)\b/i.test(value))
      return 'Nothing sent. You can say Tell '+e.agent+' and your answer.'
    if(!live.current()||!answer(q,e.key,e.agent,value))return 'That question has ended. Nothing sent.'
    live.clear?.()
    try{await store.save(q)}catch{
      live.receipt?.()
      return 'I could not verify delivery. Please check with '+e.agent+'.'
    }
    live.receipt?.()
    return 'OK, I passed that on to '+e.agent+'.'
  }
  if(offer||currentQuestion){
    live.clear?.()
    const value=(offer?.[2]??currentQuestion?.[1]??'').trim()
    if(offer&&offer[1].toLowerCase()!==e.agent.toLowerCase())return 'That agent has no active question.'
    if(!value||value.length>220)return 'Please keep the reply within 220 characters.'
    const line='Reply to '+e.agent+'. '+value
    live.draft(e.key,line,{agent:e.agent,key:e.key,text:value})
    return line+' Say Confirm reply, or Cancel.'
  }
  const draft=live.response
  if(!draft||live.heardId!==draft.key||!answer(q,draft.key,draft.agent,draft.text))
    return 'Please dictate your reply and wait for the full readback before confirming.'
  live.clear?.()
  await store.save(q)
  return 'Reply ready for '+draft.agent+' to collect.'
}
