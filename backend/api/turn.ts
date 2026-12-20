import {randomUUID} from 'node:crypto'
import {memoryIntent,nativeMemory} from '../lib/memory.mjs'
import {meteredTurn} from '../lib/metered-turn.ts'
import {mailbox} from './wrath.ts'
import {route} from '../lib/wrath.ts'
import {session} from '../lib/store.ts'
import {collect,respond,command,style} from '../lib/review.mjs'
import {publicKey} from '../lib/paired.ts'
import {workspace} from '../lib/access.ts'
import {handler,type Store} from '../lib/turn.ts'

async function run(request:Request){
  const id=workspace(request.headers.get('authorization'),publicKey)
  if(!id)return new Response(null,{status:401,headers:{'Cache-Control':'no-store'}})
  const memory=async(text:string,key:string)=>{
    if(!memoryIntent(text)||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key))
      throw Error('Expected memory command')
    return nativeMemory(request.headers.get('authorization'),id,key,text,AbortSignal.timeout(21000))
  }
  const store=session('minute/work/'+id+'.json')
  if(request.method==='GET'){
    if(new URL(request.url).searchParams.get('handoff')==='status'){
      const {job}=await mailbox(id).load()
      return Response.json({agent:job?.recipient??'Wrath',phase:job?.phase||'none',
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
        return json({style:style(state.journal),history:Date.now()-state.updated<86400000?state.turns.filter(t=>!memoryIntent(t.user)):[]})
      }
      // Direct client sessions bypass the relay reservation and usage ledger.
      if(data.op==='open')return json({error:'Use the metered voice socket'},403)
      if(typeof data.user!=='string'||!data.user.trim()||data.user.length>4000)return json({},400)
      if(data.op==='memory')return json({line:await memory(data.user,data.key)})
      if(data.op==='review'&&command(data.user)){
        const state=await store.load()
        const journal=state.journal??={}
        const result=respond(journal,data.user,data.heard)
        await store.save(state)
        return json(result)
      }
      if(data.op==='route')return json({line:await route(data.user,mailbox(id))})
      if(data.op==='remember'&&typeof data.assistant==='string'&&data.assistant.length<=6000){
        const state=await store.load()
        if(memoryIntent(data.user))return json({ok:true})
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
    meteredTurn(id,async text=>(await route(text,mailbox(id)))??(memoryIntent(text)?
      memory(text,randomUUID()).catch(()=>'I could not verify Constellation Memory.'):undefined)))(request)
}
export const GET=run
export const POST=run
export const DELETE=run
