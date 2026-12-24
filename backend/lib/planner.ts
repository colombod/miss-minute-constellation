import {reserve} from './budget.ts'
import {luna} from './meter.mjs'
import {decide} from './decision.mjs'
import {listAgents,type Directory} from './directory.ts'
import type {Plan} from './wrath.ts'

export async function propose(id:string,user:string,directory:Directory|undefined,
  context:object={},signal?:AbortSignal):Promise<Plan>{
  const settle=await reserve(id,'decision')
  const rows:Parameters<typeof settle>[0]=[]
  try{
    return await decide({user,directory:listAgents(directory),...context},
      (usage:Parameters<typeof luna>[0])=>rows.push(luna(usage)),signal)
  }finally{await settle(rows,rows.length===1)}
}
