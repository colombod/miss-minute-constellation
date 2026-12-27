import {z} from 'zod'
const revision=z.number().int().nonnegative()
const role=z.object({id:z.string().min(1),name:z.string(),domain:z.string(),purpose:z.string()})
const task=z.strictObject({revision,roles:z.array(role.strict()).min(1),via:z.array(z.string()).min(1)})
const organization=z.strictObject({config:revision,revision,
  roles:z.array(role.extend({channel:z.enum(['voice','tasks']),template:z.string().optional()}).strict()),
  relationships:z.array(z.strictObject({peer:z.string(),roles:z.array(z.string()).min(1),
    send:z.boolean(),receive:z.boolean(),details:z.boolean()}))})
export type Binding={name:string,label:string,pin:string,huddle?:string,task?:z.infer<typeof task>}

export function taskScope(policy:Directory,binding:Binding){
  const org=policy.organization
  if(!org||!binding.task)return
  return [org.config,org.revision,binding.task.revision]
}

// Number only the current decision's evidence. Peer role text is descriptive
// data and is never appended to the operator's instructions or the job body.
export function assignments(policy?:Directory){
  const entries:{id:number,text:string,peer?:string,role?:string}[]=[]
  const text=policy?.routing?.instructions
  if(text){
    const sentences=new Intl.Segmenter(undefined,{granularity:'sentence'})
    for(const {segment} of sentences.segment(text))entries.push({id:entries.length+1,text:segment})
  }
  for(const b of policy?.bindings??[]){
    for(const r of b.task?.roles??[])entries.push({id:entries.length+1,peer:b.name,role:r.name,
      text:[r.name,r.domain,r.purpose].filter(Boolean).join(' · ')})
  }
  return entries
}
export function listAgents(policy?:Directory){
  if(!policy?.at||!valid(policy)||policy.at<=Date.now()/1000-150)return []
  return policy.roster.map(name=>{
    const binding=policy.bindings?.find(b=>b.name===name)
    return {name,label:binding?.label??name,incoming:policy.incoming.includes(name),
      ...(policy.organization?{task:!!binding?.task,roles:binding?.task?.roles.map(r=>r.name)??[]}:{}),
      outgoing:!!binding&&policy.outgoing.includes(name),huddle:!!binding?.huddle&&policy.outgoing.includes(name)}
  })
}
import {blob} from './store.ts'

export type Directory = {
  organization?:z.infer<typeof organization>, routing?:{revision:number,instructions:string}, bindings?:Binding[], at:number, reachable?:number, roster:string[], incoming:string[], outgoing:string[], quiet:string
}
export const empty=():Directory=>({at:0,roster:[],incoming:[],outgoing:[],quiet:''})
export const managed=()=>Boolean(process.env.MINUTE_DIRECTORY)
export const inventory=(id:string)=>blob('minute/directory/'+id+'.json',empty)

export function valid(data:Directory){
  if(!data || !Number.isSafeInteger(data.at) || !Array.isArray(data.roster) || data.roster.length>256 ||
     !data.roster.every(x=>typeof x==='string' && x.length>0 && x.length<=160 && !/\p{C}/u.test(x)) ||
     typeof data.quiet!=='string'||data.quiet.length>96)return false
  if(data.routing!==undefined){
    const r=data.routing
    if(!r||!Number.isSafeInteger(r.revision)||r.revision<0||typeof r.instructions!=='string'||
       !r.instructions.trim()||Object.keys(r).some(k=>k!=='revision'&&k!=='instructions'))return false
  }
  if(data.bindings!==undefined){
    const rows=data.bindings
    if(!Array.isArray(rows)||rows.length>data.roster.length||rows.some(b=>!b||!data.roster.includes(b.name)||
       typeof b.label!=='string'||!b.label||b.label.length>160||/\p{C}/u.test(b.label)||
       !/^[a-f0-9-]{36}$/.test(b.pin)||(b.huddle!==undefined&&!/^[\w-]{1,64}$/.test(b.huddle)))||
       new Set(rows.map(b=>b.name)).size!==rows.length||new Set(rows.map(b=>b.pin)).size!==rows.length)return false
  }
  if(data.organization!==undefined){
    const parsed=organization.safeParse(data.organization)
    if(!parsed.success||data.routing&&data.routing.revision!==parsed.data.config)return false
    const {roles,relationships}=parsed.data
    const channels=new Map(roles.map(r=>[r.id,r.channel]))
    if(channels.size!==roles.length||relationships.some(r=>!data.roster.includes(r.peer)||
      r.roles.some(id=>!channels.has(id))))return false
    for(const b of data.bindings??[]){
      const grants=relationships.filter(r=>r.peer===b.name&&r.send).flatMap(r=>r.roles)
      if(!grants.some(k=>channels.get(k)==='voice')||b.huddle&&!b.task)return false
      if(b.task!==undefined&&(!task.safeParse(b.task).success||
         b.task.via.some(k=>channels.get(k)!=='tasks'||!grants.includes(k))))return false
    }
  }else if(data.bindings?.some(b=>b.task!==undefined))return false
  if(data.reachable!==undefined&&(!Number.isInteger(data.reachable)||data.reachable<0||data.reachable>data.roster.length))return false
  return [data.incoming,data.outgoing].every(list=>Array.isArray(list)&&new Set(list).size===list.length&&
    list.every(name=>typeof name==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(name)&&
      !/^(?:me|rath|profile|directory)$/i.test(name)&&data.roster.includes(name)&&
      data.roster.filter(x=>x.toLowerCase()===name.toLowerCase()).length===1))
}

// Missing, stale or unavailable policy disables messaging in managed mode.
// Never fall back to the standalone Wrath permission after losing contact.
export async function directory(id:string,now=Date.now()/1000,open=inventory){
  if(!managed())return undefined
  if(process.env.MINUTE_DIRECTORY!=='observatory')return empty()
  try{
    const data=await open(id).load()
    if(valid(data)&&data.at<=now+10&&now-data.at<150)return data
  }catch{}
  return empty()
}
