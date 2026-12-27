import {reserve} from './budget.ts'
import {luna} from './meter.mjs'
import {decide} from './decision.mjs'
import {assignments,listAgents,type Directory} from './directory.ts'
import type {Plan} from './wrath.ts'

export async function propose(id:string,user:string,directory:Directory|undefined,
  context:object={},signal?:AbortSignal):Promise<Plan>{
  const settle=await reserve(id,'decision')
  const rows:Parameters<typeof settle>[0]=[]
  try{
    const agents=listAgents(directory)
    return await decide({...context,user,directory:agents,organization:agents.length?directory?.organization:undefined,operator:agents.length?assignments(directory):[]},
      (usage:Parameters<typeof luna>[0])=>rows.push(luna(usage)),signal)
  }finally{await settle(rows,rows.length===1)}
}
