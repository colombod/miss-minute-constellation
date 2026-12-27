import {verify} from 'node:crypto'
import {publicKey} from '../lib/paired.ts'
import {inventory,valid} from '../lib/directory.ts'

const status=(n:number)=>new Response(null,{status:n,headers:{'Cache-Control':'private, no-store'}})

// Only the dedicated expiring directory credential can update this workspace.
// A profile, worker, sender or wearable credential cannot change permissions.
export function endpoint(key:string,open=inventory){
  return async(req:Request)=>{
    if(process.env.MINUTE_DIRECTORY!=='observatory')return status(404)
    const m=/^Bearer (mma1\.directory\.([a-f0-9]{32})\.(\d{10}))\.([\w-]{86})$/.exec(req.headers.get('authorization')??'')
    const now=Date.now()/1000
    if(!m||Number(m[3])<=now||req.headers.has('origin'))return status(401)
    const sig=Buffer.from(m[4],'base64url')
    if(sig.toString('base64url')!==m[4]||!verify(null,Buffer.from(m[1]),key,sig))return status(401)
    if(!req.headers.get('content-type')?.startsWith('application/json'))return status(400)
    if(Number(req.headers.get('content-length'))>65536)return status(413)
    try{
      const payload=await req.text()
      if(payload.length>65536)return status(413)
      const data=JSON.parse(payload)
      if(!valid(data)||Math.abs(data.at-now)>10)return status(400)
      const store=open(m[2]),prev=await store.load()
      if(prev.at>=data.at)return status(409)
      const {at,roster,incoming,outgoing,quiet,bindings,reachable,routing,organization}=data
      await store.save({at,roster,incoming,outgoing,quiet,bindings,reachable,routing,organization,version:prev.version})
      return status(204)
    }catch{return status(409)}
  }
}
export const POST=endpoint(publicKey)
