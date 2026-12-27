import {directory} from './directory.ts'
import {events,speech,enabled,quiet,heard} from './events.ts'
import {next,outbox,update} from './outbox.ts'

// Both the poll and the first authenticated microphone batch select from the
// same workspace. The badge supplies an opaque key, never text or a target.
export async function pending(id:string,allowEvents:boolean){
  const policy=await directory(id)
  const agents=policy?.incoming??enabled()
  const incoming=allowEvents&&agents.length&&!quiet(policy?.quiet??process.env.MINUTE_QUIET)?
    speech(await events(id).load(),agents):undefined
  const q=await outbox(id).load()
  return {policy,incoming,q,item:incoming??next(q)}
}

export type LiveOpening=NonNullable<Awaited<ReturnType<typeof openingFor>>>
export async function openingFor(id:string,key:string){
  const {incoming,item}=await pending(id,true)
  if(!item?.text||item.key!==key)return
  const job='participants' in item?item:undefined
  return {key,text:item.text,participants:job?.participants??[],kind:job?.kind,question:!!incoming?.question,
    async finish(interrupted:boolean){
      if(!incoming)return update(id,key,'supersede')
      const store=events(id),q=await store.load()
      const agents=(await directory(id))?.incoming??enabled()
      if(!heard(q,key,agents,Date.now(),interrupted))return false
      await store.save(q)
      return true
    }}
}
