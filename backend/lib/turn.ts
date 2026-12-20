import {memoryIntent} from './memory.mjs'
import {workspace} from './access.ts'
import {reply, type Turn} from './realtime.ts'
export type State={turns:Turn[], updated:number, journal?:Record<string,unknown>, version?:string}
export interface Store {
  load():Promise<State>
  save(state:State):Promise<void>
  reset():Promise<void>
}
const headers={'Cache-Control':'private, no-store'}
const error=(status:number)=>new Response(null,{status,headers})
// Do not return or log upstream messages, credentials, or transcripts.
function failure(stage:string,err:unknown){
  const reason=err instanceof Error ? err.message : ''
  if(stage==='voice'&&reason==='budget_unavailable')return error(429)
  const code=stage==='save'&&err instanceof Error&&/^(?:Blob[A-Za-z]+Error|TypeError|Error)$/.test(err.constructor.name)
    ?'save_'+err.constructor.name:stage==='voice' && /^(?:empty_transcription|transcription|too_long|incomplete|timeout|transport|protocol|disconnected|realtime_[a-z0-9_]{1,60})$/.test(reason)?reason:stage
  console.warn('turn_failed',code)
  return new Response(null,{status:502,headers:{...headers,'X-Minute-Error':code}})
}
export function handler(store:Store, publicKey:string, key:string, voice:(pcm:Buffer,history:Turn[],key:string)=>ReturnType<typeof reply>=reply){
  return async (request:Request)=>{
    if(!publicKey || !key) return error(503)
    if(!workspace(request.headers.get('authorization'),publicKey))return error(401)
    let stage="input"
    try{
      if(Number(request.headers.get('content-length'))>48000*12)return error(413)
      const pcm=Buffer.from(await request.arrayBuffer())
      if(request.method==='DELETE'){await store.reset();return error(204)}
      if(request.method!=='POST')return error(405)
      if(request.headers.get('content-type')!=='application/octet-stream')return error(415)
      if(pcm.length<12000 || pcm.length%2 || pcm.length>48000*12) return error(400)
      stage="load"
      const state=await store.load()
      if(Date.now()-state.updated<1500)return error(429)
      const turns=Date.now()-state.updated>86400000?[]:state.turns
      stage="voice"
      const result=await voice(pcm,turns,key)
      if(memoryIntent(result.turn.user))return new Response(new Uint8Array(result.pcm),{headers:{...headers,'Content-Type':'application/octet-stream'}})
      const next=[...turns,result.turn].slice(-8)
      stage="save"
      await store.save({...state,turns:next,updated:Date.now(),version:state.version})
      return new Response(new Uint8Array(result.pcm),{headers:{...headers,
        'Content-Type':'application/octet-stream','Content-Length':String(result.pcm.length),
        'X-Minute-Turns':String(next.length)}})
    }catch(err){
      return failure(stage,err)
    }
  }
}
