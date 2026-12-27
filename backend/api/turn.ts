import {randomUUID} from 'node:crypto'
import {nativeMemory} from '../lib/memory.mjs'
import {meteredTurn} from '../lib/metered-turn.ts'
import {mailbox} from './wrath.ts'
import {assignedPeer,route} from '../lib/wrath.ts'
import {session} from '../lib/store.ts'
import {collect,respond,style} from '../lib/review.mjs'
import {publicKey} from '../lib/paired.ts'
import {propose} from '../lib/planner.ts'
import {directory} from '../lib/directory.ts'
import {workspace,profilePrincipal} from '../lib/access.ts'
import {handler,type Store} from '../lib/turn.ts'

async function run(request:Request){
  const principal=profilePrincipal(request.headers.get('authorization'),publicKey)
  if(principal&&request.method==='POST'&&new URL(request.url).searchParams.get('mode')==='proposal'){
    try{
      const {user}=await request.json()
      if(typeof user!=='string'||!user.trim()||user.length>3000)return new Response(null,{status:400})
      const policy=await directory(principal)
      const plan=await propose(principal,user,policy,{},request.signal)
      const {assignment,...publicPlan}=plan
      const delegate=assignedPeer(plan,policy)?.label
      return Response.json({...publicPlan,delegate},{headers:{'Cache-Control':'private, no-store'}})
    }catch{return new Response(null,{status:503})}
  }
  const id=workspace(request.headers.get('authorization'),publicKey)
  if(!id)return new Response(null,{status:401,headers:{'Cache-Control':'no-store'}})
  const box=mailbox(id)
  let privateTurn=true
  async function readOnly(user:string){
    const plan=await propose(id!,user,await box.directory?.(),{},request.signal)
    privateTurn=plan.action!=='conversation'
    if(plan.action==='recall_memory')return nativeMemory(request.headers.get('authorization'),id,randomUUID(),plan,request.signal)
    if(plan.action==='remember'||plan.action==='forget_memory')return 'Please use a live call or Observatory for memory changes.'
    return route(plan,box,undefined,user)
  }
  const store=session('minute/work/'+id+'.json')
  if(request.method==='GET'){
    if(new URL(request.url).searchParams.get('handoff')==='status'){
      const {job}=await mailbox(id).load()
      return Response.json({agent:job?.recipient,phase:job?.phase||'none',participants:job?.participants,kind:job?.kind,
        draft:job?.phase==='draft'&&Date.now()-job.at<120000?job.message:undefined,
        reply:job?.phase==='done'&&Date.now()-job.at<86400000?job.reply:undefined},
        {headers:{'Cache-Control':'private, no-store'}})
    }
    const state=await store.load()
    return Response.json({assistant:'miss-minute', turns:Date.now()-state.updated>86400000?0:state.turns.length},
      {headers:{'Cache-Control':'no-store'}})
  }
  if(request.method==='POST'&&new URL(request.url).searchParams.get('mode')==='live'){
    const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
    if(request.headers.get('content-type')!=='application/json'||Number(request.headers.get('content-length'))>20000)
      return json({},400)
    try{
      const data=await request.json()
      if(data.op==='history'){
        const state=await store.load()
        return json({style:style(state.journal),history:Date.now()-state.updated<86400000?state.turns:[]})
      }
      // Direct client sessions bypass the relay reservation and usage ledger.
      if(data.op==='open')return json({error:'Use the metered voice socket'},403)
      if(data.op==='review'&&data.proposal?.action==='review'&&typeof data.proposal.body==='string'){
        const state=await store.load()
        const journal=state.journal??={}
        const result=respond(journal,data.proposal,data.heard)
        await store.save(state)
        return json(result)
      }
      if(typeof data.user!=='string'||!data.user.trim()||data.user.length>4000)return json({},400)
      if(data.op==='route')return json({line:await readOnly(data.user)})
      if(data.op==='remember'&&typeof data.assistant==='string'&&data.assistant.length<=6000){
        const state=await store.load()
        const history=Date.now()-state.updated<86400000?state.turns:[]
        collect(state.journal??={},data.user)
        await store.save({...state,turns:[...history,{user:data.user,assistant:data.assistant}].slice(-8),
          updated:Date.now(),version:state.version})
        return json({ok:true})
      }
      return json({},400)
    }catch{return json({},502)}
  }
  return handler(store,publicKey,process.env.OPENAI_API_KEY||'',
    async (pcm,history,key)=>({...await meteredTurn(id,readOnly)(pcm,history,key),private:privateTurn}))(request)
}
export const GET=run
export const POST=run
export const DELETE=run
