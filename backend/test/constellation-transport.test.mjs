import assert from 'node:assert/strict'
import {generateKeyPairSync,sign,randomUUID} from 'node:crypto'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

// Use the same HTTP handlers and signatures as the deployed services. Only
// private storage, the reservation and external audio generation are replaced.
const {publicKey,privateKey}=generateKeyPairSync('ed25519')
const principal='1'.repeat(32)
const bearer=text=>'Bearer '+text+'.'+sign(null,Buffer.from(text),privateKey).toString('base64url')
const badge=bearer('mma1.miss-minute.'+principal)
const agent=bearer('mma1.events.'+principal+'.Flask.2000000000')
const profile=bearer('mma1.profile.'+principal+'.2000000000')
const fixtures={
  'paired.ts':'export const publicKey='+JSON.stringify(publicKey.export({format:'pem',type:'spki'})),
  'store.ts':`export function blob(path,empty){
    return {load:async()=>structuredClone(globalThis.saved.get(path)??empty()),
      save:async item=>globalThis.saved.set(path,structuredClone(item))}
  }
  export const session=()=>{throw Error('Unexpected session')}`,
  'wrath.ts':'export const mailbox=()=>({load:async()=>({})})',
  'budget.ts':'export const reserve=async()=>async()=>{}',
  'realtime.ts':`export async function reply(text){
    globalThis.spoken.push(text)
    return {pcm:Buffer.alloc(960,4)}
  }`,
  'eve.mjs':`export async function begin(id,text){
    globalThis.profiles.push([id,text])
    return {delivery:{result:async()=>({status:'completed',reply:'Test reply'})},session:{async *stream(){}}}
  }`
}
const hook=registerHooks({resolve(specifier,ctx,next){
  const key=specifier.split('/').at(-1)
  if(Object.hasOwn(fixtures,key))
    return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(fixtures[key])}
  return next(specifier,ctx)
}})
const {POST:publish}=await import('../api/events.ts')
const {GET,POST}=await import('../api/inbox.ts')
const {openingFor}=await import('../lib/opening.ts')
hook.deregister()
const req=(token,headers={},data)=>new Request('https://fixture.invalid/api/inbox',{
  method:data?'POST':'GET',headers:{authorization:token,'content-type':'application/json',...headers},
  body:data?JSON.stringify(data):undefined})
test('roaming badge receives an MCP event after reconnect and retries until exact playback ACK',async()=>{
  process.env.MINUTE_AGENTS='Flask'
  delete process.env.MINUTE_QUIET
  globalThis.saved=new Map()
  globalThis.spoken=[]
  const key=randomUUID()
  const send=()=>publish(req(agent,{},{
    jsonrpc:'2.0',id:1,method:'tools/call',
    params:{name:'minute_speak',arguments:{kind:'question',text:'When should I check?',key}}}))
  assert.equal((await send()).status,200)
  const headers={'x-minute-events':'1'}
  assert.equal((await GET(req(agent,headers))).status,401)
  assert.equal((await GET(req(badge))).status,204)
  process.env.MINUTE_QUIET='00-00 UTC'
  assert.equal((await GET(req(badge,headers))).status,204)
  assert.equal(globalThis.spoken.length,0)
  delete process.env.MINUTE_QUIET
  for(let n=0;n<2;n++){
    const audio=await GET(req(badge,headers))
    assert.equal(audio.status,200)
    assert.equal(audio.headers.get('x-minute-event'),'question')
    assert.equal(audio.headers.get('x-minute-item'),key)
    assert.equal((await audio.arrayBuffer()).byteLength,960)
    assert.equal(globalThis.spoken[n],'Flask asks. When should I check?')
  }
  const ack=(token,k)=>POST(req(token,{'x-minute-ack':k,'x-minute-event':'played'},{}))
  assert.equal((await ack(profile,key)).status,401)
  assert.equal((await ack(badge,randomUUID())).status,409)
  assert.equal((await ack(badge,key)).status,204)
  assert.equal((await ack(badge,key)).status,204)
  assert.equal((await GET(req(badge,headers))).status,204)
  assert.match(JSON.stringify(await (await send()).json()),/played/)
})
test('shared profile requests preserve principal without posting to the badge inbox',async()=>{
  globalThis.saved=new Map()
  globalThis.profiles=[]
  const body={key:randomUUID(),user:'What is my theme?'}
  const ask=()=>POST(req(profile,{},body))
  assert.equal((await GET(req(profile))).status,401)
  assert.deepEqual(await (await ask()).json(),{line:'Test reply'})
  assert.equal((await ask()).status,409)
  assert.deepEqual(globalThis.profiles,[[principal,body.user]])
  assert.equal((await GET(req(badge))).status,204)
})

test('Observatory-managed senders are scoped to this workspace at publish, playback and ACK',async t=>{
  process.env.MINUTE_DIRECTORY='observatory'
  t.after(()=>{delete process.env.MINUTE_DIRECTORY})
  globalThis.saved=new Map()
  globalThis.spoken=[]
  const auth=bearer('mma1.events.'+principal+'.Lust.2000000000')
  const key=randomUUID()
  const submit=()=>publish(req(auth,{},{
    jsonrpc:'2.0',id:1,method:'tools/call',
    params:{name:'minute_speak',arguments:{kind:'question',text:'When?',key}}}))
  const folder='minute/directory/'+principal+'.json'
  const snapshot={at:Math.floor(Date.now()/1000),reachable:2,roster:['Lust','Wrath'],outgoing:['Wrath'],incoming:[],quiet:''}
  globalThis.saved.set(folder,snapshot)
  assert.equal((await submit()).status,401)
  snapshot.incoming=['Lust']
  assert.equal((await submit()).status,200)
  const poll=()=>GET(req(badge,{'x-minute-events':'1'}))
  snapshot.quiet='00-00 UTC'
  assert.equal((await poll()).status,204)
  snapshot.quiet=''
  const heard=await poll()
  assert.equal(heard.status,200)
  assert.equal(heard.headers.get('x-minute-roster'),snapshot.at+' 2 2 1 1')
  assert.deepEqual(globalThis.spoken,['Lust asks. When?'])
  snapshot.incoming=[]
  assert.equal((await poll()).status,204)
  assert.equal((await POST(req(badge,{'x-minute-event':'played','x-minute-ack':key},{}))).status,409)
})

test('Auto Live offers an opaque key, rechecks permission and cannot answer a cut question',async()=>{
  process.env.MINUTE_AGENTS='Flask'
  delete process.env.MINUTE_QUIET
  globalThis.saved=new Map()
  globalThis.spoken=[]
  const key=randomUUID()
  const result=await publish(req(agent,{},{
    jsonrpc:'2.0',id:1,method:'tools/call',
    params:{name:'minute_speak',arguments:{kind:'question',text:'When?',key}}}))
  assert.equal(result.status,200)
  const poll=()=>GET(req(badge,{'x-minute-events':'1','x-minute-live':'1'}))
  const offered=await poll()
  assert.equal(offered.status,204)
  assert.equal(offered.headers.get('x-minute-live'),'1')
  assert.equal(offered.headers.get('x-minute-item'),key)
  assert.deepEqual(globalThis.spoken,[])
  assert.equal(await openingFor('2'.repeat(32),key),undefined)
  assert.equal(await openingFor(principal,randomUUID()),undefined)
  process.env.MINUTE_QUIET='00-00 UTC'
  assert.equal(await openingFor(principal,key),undefined)
  delete process.env.MINUTE_QUIET
  process.env.MINUTE_AGENTS=''
  assert.equal(await openingFor(principal,key),undefined)
  process.env.MINUTE_AGENTS='Flask'
  const first=await openingFor(principal,key)
  assert.equal(first.question,true)
  assert.equal(first.text,'Flask asks. When?')
  assert.ok(await first.finish(true))
  assert.equal((await poll()).headers.get('x-minute-item'),null)
  const item=globalThis.saved.get('minute/constellation/'+principal+'.json').items[0]
  assert.ok(item.interrupted)
  assert.equal(item.heard,undefined)
})

test('Auto Live preserves a late result until speaker receipt and carries its peer context',async()=>{
  globalThis.saved=new Map()
  globalThis.spoken=[]
  const key=randomUUID(),text='A long status update. '.repeat(20)
  globalThis.saved.set('minute/outbox/'+principal+'.json',{items:[
    {key,text,at:Date.now(),participants:['Flask'],kind:'request_agent_task'}],closed:[]})
  const poll=()=>GET(req(badge,{'x-minute-live':'1'}))
  for(let i=0;i<2;i++)assert.equal((await poll()).headers.get('x-minute-item'),key)
  assert.deepEqual(globalThis.spoken,[])
  const item=await openingFor(principal,key)
  assert.equal(item.text,text)
  assert.deepEqual(item.participants,['Flask'])
  assert.ok(await item.finish(false))
  assert.equal(await openingFor(principal,key),undefined)
  assert.equal((await poll()).headers.get('x-minute-item'),null)
})
