import {createHmac} from 'node:crypto'

export async function nativeMemory(auth,workspace,id,plan,signal,request=fetch){
  const op=new Map([['remember','save'],['forget_memory','forget'],['recall_memory','read']]).get(plan.action)
  if(!op||!plan.key||typeof plan.key!=='string')throw Error('Invalid memory request')
  const message=JSON.stringify({op,key:plan.key,value:op==='save'?plan.body:''})
  const key=process.env.BLOB_READ_WRITE_TOKEN
  if(!key||!process.env.TS_AUTHKEY||!auth.startsWith('Bearer mma1.miss-minute.'+workspace+'.')||
     Buffer.byteLength(message)>880)throw Error('Memory unavailable')
  const body=JSON.stringify({id,kind:'memory',workspace,message,at:Math.floor(Date.now()/1000)})
  const binding=createHmac('sha256',auth.slice(7)).update('miss-minute/native-memory/v1').digest()
  const signature=createHmac('sha256',key).update('miss-minute/wrath/v1\n').update(body).digest('hex')
  const res=await request('https://miss-minute-constellation-agent.vercel.app/api/tunnel',{
    method:'POST',headers:{'Content-Type':'application/json','X-Minute-Signature':signature,
      'X-Minute-Memory':createHmac('sha256',binding).update(body).digest('hex')},
    body,redirect:'error',signal})
  if(res.status!==200)throw Error('Memory unavailable')
  const result=await res.json()
  if(result.id!==id||typeof result.line!=='string'||!result.line||result.line.length>220)throw Error('Unverified memory')
  return result.line
}
