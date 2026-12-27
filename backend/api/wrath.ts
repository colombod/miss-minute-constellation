import {directory,managed} from '../lib/directory.ts'
import {events,enabled} from '../lib/events.ts'
import {update} from '../lib/outbox.ts'
import {waitUntil} from '@vercel/functions'
import {dispatch} from '../lib/dispatch.ts'
import {get,put} from '@vercel/blob'
import {publicKey} from '../lib/paired.ts'
import {ReceiptConflict,statusLine,workerWorkspace,workerAction,type Mailbox} from '../lib/wrath.ts'

export function mailbox(id:string):Mailbox{
  const mode=process.env.MINUTE_HANDOFF_TRANSPORT??'push'
  const forwardSSH=mode==='ssh'
  const path='minute/wrath/'+id+'.json'
  return {
    directory:managed()?()=>directory(id):undefined,
    events:managed()||enabled().length?events(id):undefined,
    forwardSSH,
    privateRoute:forwardSSH||(mode==='push'&&!!process.env.TS_AUTHKEY),
    async load(){
      const r=await get(path,{access:'private',useCache:false,headers:{'Accept-Encoding':'identity'}})
      if(!r)return {}
      if(r.statusCode!==200)throw Error('mailbox unavailable')
      return {job:await new Response(r.stream).json(),version:r.blob.etag}
    },
    async save({job,version}){
      // Keep the claim until the result is durable. A replay of finish for
      // the same key cannot reopen acknowledged speech or enqueue it twice.
      if(job?.phase==='done'&&job.reply)await update(id,job.id,'finish',statusLine(job),
        {kind:job.kind,participants:job.participants})
      const saved=await put(path,JSON.stringify(job),{access:'private',addRandomSuffix:false,
        contentType:'application/json',...(version?{ifMatch:version}:{allowOverwrite:false})})
      if(job?.phase==='queued'&&mode==='push'){
        waitUntil(dispatch(job).catch(async()=>{
          // A claim or cancellation wins the race against a late failure.
          try{
            await put(path,JSON.stringify({...job,phase:'unknown',message:'',at:Date.now()}),
              {access:'private',addRandomSuffix:false,contentType:'application/json',ifMatch:saved.etag})
          }catch{console.warn('Handoff state changed or unavailable')}
        }))
      }
    }
  }
}
export async function POST(request:Request){
  const headers={'Cache-Control':'private, no-store'}
  const id=workerWorkspace(request.headers.get('authorization'),publicKey)
  if(!id)return new Response(null,{status:401,headers})
  if(Number(request.headers.get('content-length'))>4096)return new Response(null,{status:413,headers})
  const input=await request.json().catch(()=>null)
  if(!input)return new Response(null,{status:400,headers})
  try{
    const result=await workerAction(input,mailbox(id))
    return result?Response.json(result,{headers}):new Response(null,{status:204,headers})
  }catch(error){
    const temporary=input.op==='finish'&&!(error instanceof ReceiptConflict)
    return new Response(null,{status:temporary?503:409,headers})
  }
}
