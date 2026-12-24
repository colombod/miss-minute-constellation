import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign,randomUUID,createHash} from 'node:crypto'
import {endpoint} from '../api/events.ts'
import {eventAction,heard,speech,quiet,active,sender,answer} from '../lib/events.ts'
import {route,workerAction} from '../lib/wrath.ts'
import {LiveTurns} from '../lib/live-turn.mjs'

const keys=generateKeyPairSync('ed25519')
const publicKey=keys.publicKey.export({format:'pem',type:'spki'})
const principal='a'.repeat(32)
const agents=['Envy','Wrath']
function header(agent='Envy',expires=2000000000){
  const msg='mma1.events.'+principal+'.'+agent+'.'+expires
  return 'Bearer '+msg+'.'+sign(null,Buffer.from(msg),keys.privateKey).toString('base64url')
}
const question=()=>({op:'publish',key:randomUUID(),kind:'question',text:'When should I check again?'})
test('MCP identity is signed, expiring and bound to the named agent and workspace',()=>{
  assert.deepEqual(sender(header(),publicKey,agents),{agent:'Envy',workspace:principal})
  for(const auth of [header().replace('Envy','Wrath'),header('Envy',1000000000),header('Flask'),null,
      header().replace(principal,'b'.repeat(32))])assert.equal(sender(auth,publicKey,agents),undefined)
})
test('MCP publish through offline queue, badge playback, bounded readback and status',async t=>{
  const before=process.env.MINUTE_AGENTS
  process.env.MINUTE_AGENTS=agents.join(',')
  t.after(()=>{if(before===undefined)delete process.env.MINUTE_AGENTS
    else process.env.MINUTE_AGENTS=before})
  let state={items:[]}
  const store={load:async()=>structuredClone(state),save:async q=>{state=q}}
  const api=endpoint(publicKey,id=>{assert.equal(id,principal);return store})
  async function rpc(method,params,auth=header()){
    const response=await api(new Request('https://unit.invalid/',{method:'POST',
      headers:{authorization:auth,'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}))
    if(response.status!==200)return response.status
    const {result,error}=await response.json()
    return error??result
  }
  assert.equal(await rpc('initialize',{},'invalid'),401)
  assert.equal((await rpc('initialize',{})).serverInfo.name,'miss-minute')
  assert.equal((await rpc('tools/list')).tools.length,2)
  const {op,...data}=question()
  const send=args=>rpc('tools/call',{name:'minute_speak',arguments:args})
  const get=agent=>rpc('tools/call',{name:'minute_status',arguments:{key:data.key}},header(agent))
  assert.equal((await send({...data,agent:'Wrath'})).code,-32602)
  assert.match((await send(data)).content[0].text,/queued/)
  assert.match((await send(data)).content[0].text,/queued/)
  assert.equal(state.items.length,1)
  assert.equal((await send({...data,text:'replace'})).isError,true)
  assert.equal((await get('Wrath')).isError,true)
  const first=speech(state,agents)
  assert.match(first.text,/Envy asks/)
  assert.equal(speech(state,agents).key,first.key)
  assert.equal(heard(state,randomUUID(),agents),false)
  assert.equal(answer(state,first.key,'Envy','yes'),false)
  assert.ok(heard(state,first.key,agents))
  assert.equal(speech(state,agents),undefined)
  const box={directory:async()=>({incoming:agents}),events:store,load:async()=>({}),save:async()=>assert.fail()}
  const lines=[]
  const turns=new LiveTurns({route,box,plan:async user=>({
    action:user==='Confirm reply'?'confirm_reply':user==='Cancel reply'?'cancel':'draft_reply',
    targets:user.startsWith('Reply')?[user.split(' ')[2].split(',')[0]]:[],body:'tomorrow'}),log:()=>{},report:(_,line)=>lines.push(line),remember:async()=>{}})
  async function say(text,read=true){
    turns.input(text,0)
    turns.tick(2000,false)
    await new Promise(resolve=>setImmediate(resolve))
    if(read){
      turns.output(lines.at(-1),2100)
      turns.tick(4000,true)
    }
  }
  await say('Reply to NV, tomorrow')
  await say('Confirm reply')
  assert.equal(active(state).answer,undefined)
  await say('Answer this question, tomorrow',false)
  await say('Confirm reply')
  assert.equal(active(state).answer,undefined)
  await say('Reply to Wrath, tomorrow')
  await say('Confirm reply')
  assert.equal(active(state).answer,undefined)
  await say('Reply to Envy, tomorrow',false)
  await say('Confirm reply')
  assert.equal(active(state).answer,undefined)
  await say('Reply to Envy, tomorrow')
  await say('Cancel reply')
  await say('Confirm reply')
  assert.equal(active(state).answer,undefined)
  await say('Reply to Envy, tomorrow')
  await say('Confirm reply')
  assert.deepEqual(JSON.parse((await get()).content[0].text),{state:'answered',answer:'tomorrow'})
  assert.equal((await get('Wrath')).isError,true)
  assert.equal(answer(state,data.key,'Envy','no'),false)
})
test('quiet hours, interrupted delivery, late ACK and expiry cannot reopen a question',()=>{
  const q={items:[]},first=question(),next={...question(),kind:'notice'}
  eventAction(q,'Envy',first,1)
  eventAction(q,'Wrath',next,2)
  assert.equal(speech(q,agents,400).key,first.key)
  assert.ok(heard(q,first.key,agents,600))
  assert.ok(heard(q,first.key,agents,99000))
  assert.equal(speech(q,agents,100000),undefined)
  assert.equal(answer(q,first.key,'Envy','late',120601),false)
  assert.equal(speech(q,agents,120601).key,next.key)
  assert.equal(speech(q,agents,3600002),undefined)
  assert.equal(quiet('20-08 UTC',Date.UTC(2026,1,1,21)),true)
  assert.equal(quiet('20-08 UTC',Date.UTC(2026,1,1,8)),false)
  assert.equal(quiet('07-11 UTC',Date.UTC(2026,1,1,9)),true)
  assert.equal(quiet('bad policy'),true)
})
import {profilePrincipal,workspace} from '../lib/access.ts'
test('a shared Eve profile grant cannot claim the wearable or an agent identity',()=>{
  const text='mma1.profile.'+principal+'.2000000000'
  const auth='Bearer '+text+'.'+sign(null,Buffer.from(text),keys.privateKey).toString('base64url')
  assert.equal(profilePrincipal(auth,publicKey),principal)
  assert.equal(profilePrincipal(auth,publicKey,2000000000000),null)
  assert.equal(profilePrincipal(auth.replace(principal,'b'.repeat(32)),publicKey),null)
  assert.equal(profilePrincipal(header(),publicKey),null)
  assert.equal(workspace(auth,publicKey),null)
  assert.equal(sender(auth,publicKey,agents),undefined)
})


test('owner MCP discovery reads a changing directory, without publisher privileges',async()=>{
  const text='mma1.profile.'+principal+'.2000000000'
  const auth='Bearer '+text+'.'+sign(null,Buffer.from(text),keys.privateKey).toString('base64url')
  let name='NewAgent'
  const handler=endpoint(publicKey,undefined,async()=>({at:Math.floor(Date.now()/1000),quiet:'',roster:[name],incoming:[],
    outgoing:[name],bindings:[{name,label:name,pin:randomUUID()}]}))
  const rpc=async(method,params)=> (await handler(new Request('https://test.invalid',{method:'POST',
    headers:{authorization:auth,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}))).json()
  assert.deepEqual((await rpc('tools/list')).result.tools.map(t=>t.name),['list_agents'])
  for(name of ['NewAgent','Changed']){
    const got=(await rpc('tools/call',{name:'list_agents',arguments:{}})).result.structuredContent
    assert.equal(got.agents[0].name,name)
    assert.equal(got.agents[0].pin,undefined)
  }
  assert.equal((await rpc('tools/call',{name:'minute_speak',arguments:{}})).error.code,-32602)
})

import {signCaller} from '../lib/eve-auth.mjs'
test('Eve discovery cannot select another owner, publish or reuse other scopes',async t=>{
  const before=process.env.MINUTE_EVE_SIGNING_KEY
  const key=process.env.MINUTE_EVE_SIGNING_KEY=randomUUID()+randomUUID()
  t.after(()=>{
    if(before===undefined)delete process.env.MINUTE_EVE_SIGNING_KEY
    else process.env.MINUTE_EVE_SIGNING_KEY=before
  })
  const handler=endpoint(publicKey,()=>assert.fail('publisher access'),async id=>{
    assert.equal(id,principal)
    return {at:Math.floor(Date.now()/1000),quiet:'',roster:['NewPeer'],incoming:[],outgoing:[]}
  })
  const request=(grant,name='list_agents',args={})=>handler(new Request('https://fixture.invalid',{
    method:'POST',headers:{authorization:'Bearer '+grant,'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}))
  const grant=signCaller(principal,key,undefined,'list_agents')
  for(const bad of [grant.replace(principal,'b'.repeat(32)),signCaller(principal,key),
    signCaller(principal,key,1,'list_agents'),signCaller(principal,key,undefined,'stream:x')]){
    assert.equal((await request(bad)).status,401)
  }
  for(const response of [await request(grant,'minute_speak'),await request(grant,'list_agents',{owner:principal})]){
    assert.equal((await response.json()).error.code,-32602)
  }
  const [peer]=(await (await request(grant)).json()).result.structuredContent.agents
  assert.deepEqual(peer,{name:'NewPeer',label:'NewPeer',outgoing:false,incoming:false,huddle:false})
})
