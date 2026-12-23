import {createHmac} from 'node:crypto'
import type {Job} from './wrath.ts'

// Only the deployment can sign an outbound request. No badge, worker or
// provider credential crosses this hop. The endpoint never accepts a target.
export async function dispatch(job:Job){
  const key=process.env.BLOB_READ_WRITE_TOKEN
  if(!key||!process.env.TS_AUTHKEY||job.phase!=='queued')throw Error('Bridge offline')
  const body=JSON.stringify({id:job.id,message:job.message,at:Math.floor(Date.now()/1000)})
  const signature=createHmac('sha256',key).update('miss-minute/wrath/v1\n').update(body).digest('hex')
  const result=await fetch('https://miss-minute-constellation-agent.vercel.app/api/tunnel',{
    method:'POST',headers:{'Content-Type':'application/json','X-Minute-Signature':signature},
    body,redirect:'error',signal:AbortSignal.timeout(42000)
  })
  if(result.status!==204)throw Error('No tunnel acknowledgment')
}
