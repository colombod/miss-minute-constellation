import {Client} from './eve-client.mjs'
import {signCaller} from './eve-auth.mjs'
export const eveUrl='https://miss-minute-constellation-eve.vercel.app'
export async function begin(id,message,signal,key=process.env.MINUTE_EVE_SIGNING_KEY){
  // One capability per creation. Only the server-issued ID can become a stream grant.
  let scope='create'
  const client=makeClient(id,key,()=>scope)
  const run=await client.sessions.create({message},{signal})
  scope='stream:'+run.session.state.sessionId
  return run
}
export function makeClient(id,key,scope=()=>'create'){
  return new Client({baseUrl:eveUrl,auth:{bearer:()=>signCaller(id,key,undefined,scope())}})
}
export async function consult(id,message,signal){
  const {delivery}=await begin(id,message,signal)
  const result=await delivery.result({signal})
  if(result.status!=='completed'||!result.reply)throw Error('Profile unavailable')
  return result.reply.slice(0,1200)
}
