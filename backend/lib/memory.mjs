import {createHmac} from 'node:crypto'

// Only classify the current human utterance. Do not inspect a model's answer,
// a delegation payload, a received notification or conversation history.
export function memoryIntent(text){
  return /\b(?:remember|recall|forget|profile|preference|favorite|favourite|preferred|saved|my goals?|my name|ricorda\w*|dimentica\w*|preferit\w*|profilo)\b/i.test(text)||
    /^(?:(?:hey |hi )?miss minutes?[, ]+)?(?:please )?(?:(?:can|could|would) you )?(?:what(?: is| are| was|['’]s) my |what do I (?:prefer|like)|tell me my |(?:store|save) (?:my |that )|qual è (?:il mio|la mia) )/i.test(text.trim())
}

export async function nativeMemory(auth,workspace,id,message,signal,request=fetch){
  const key=process.env.BLOB_READ_WRITE_TOKEN
  if(!key||!process.env.TS_AUTHKEY||!auth.startsWith('Bearer mma1.miss-minute.'+workspace+'.')||
     !memoryIntent(message)||Buffer.byteLength(message)>880)throw Error('Memory unavailable')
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
