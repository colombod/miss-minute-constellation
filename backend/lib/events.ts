import {verify} from 'node:crypto'
import {blob} from './store.ts'

export type Agent=string
export const enabled=():Agent[]=>process.env.MINUTE_AGENTS?.split(',').filter(Boolean)??[]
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

type Event={key:string,agent:Agent,text:string,kind:'notice'|'question',at:number,heard?:number,interrupted?:number,answer?:string}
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
      if(q.items.length>=96||q.items.filter(e=>!e.heard&&!e.interrupted&&now-e.at<3600000).length>=8)throw Error('full')
      q.items.push({key,agent,text,kind,at:now})
      return {state:'queued',changed:true}
    }
  }else if(input.op!=='status')throw Error('operation')
  if(!found)throw Error('unknown')
  const state=found.interrupted?'interrupted':found.answer?'answered':found.heard?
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
  const e=q.items.find(x=>!x.heard&&!x.interrupted&&agents.includes(x.agent)&&now-x.at<3600000)
  if(!e)return
  const question=e.kind==='question'
  return {key:e.key,question,text:question?
    e.agent+' asks. '+e.text:
    'Message from '+e.agent+'. '+e.text}
}
export function heard(q:State,key:string,agents:readonly Agent[],now=Date.now(),interrupted=false){
  const e=q.items.find(e=>e.key===key)
  if(!e||!agents.includes(e.agent))return false
  if(e.heard)return true
  if(speech(q,agents,now)?.key!==key)return false
  if(interrupted)e.interrupted=now
  else e.heard=now
  return true
}
export function answer(q:State,key:string,agent:Agent,text:string,now=Date.now()){
  const target=active(q,now)
  if(!target||target.key!==key||target.agent!==agent||!text.trim()||text.length>220)return false
  target.answer=text
  return true
}
