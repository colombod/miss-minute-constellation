export type Binding={name:string,label:string,pin:string,huddle?:string}
export function listAgents(policy?:Directory){
  if(!policy?.at||!valid(policy)||policy.at<=Date.now()/1000-150)return []
  return policy.roster.map(name=>{
    const binding=policy.bindings?.find(b=>b.name===name)
    return {name,label:binding?.label??name,incoming:policy.incoming.includes(name),
      outgoing:!!binding&&policy.outgoing.includes(name),huddle:!!binding?.huddle&&policy.outgoing.includes(name)}
  })
}
import {blob} from './store.ts'

export type Directory = {
  bindings?:Binding[], at:number, reachable?:number, roster:string[], incoming:string[], outgoing:string[], quiet:string
}
export const empty=():Directory=>({at:0,roster:[],incoming:[],outgoing:[],quiet:''})
export const managed=()=>Boolean(process.env.MINUTE_DIRECTORY)
export const inventory=(id:string)=>blob('minute/directory/'+id+'.json',empty)

export function valid(data:Directory){
  if(!data || !Number.isSafeInteger(data.at) || !Array.isArray(data.roster) || data.roster.length>256 ||
     !data.roster.every(x=>typeof x==='string' && x.length>0 && x.length<=160 && !/\p{C}/u.test(x)) ||
     typeof data.quiet!=='string'||data.quiet.length>96)return false
  if(data.bindings!==undefined){
    const rows=data.bindings
    if(!Array.isArray(rows)||rows.length>data.roster.length||rows.some(b=>!b||!data.roster.includes(b.name)||
       typeof b.label!=='string'||!b.label||b.label.length>160||/\p{C}/u.test(b.label)||
       !/^[a-f0-9-]{36}$/.test(b.pin)||(b.huddle!==undefined&&!/^[\w-]{1,64}$/.test(b.huddle)))||
       new Set(rows.map(b=>b.name)).size!==rows.length||new Set(rows.map(b=>b.pin)).size!==rows.length)return false
  }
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
