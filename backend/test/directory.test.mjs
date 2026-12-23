import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign,createHash} from 'node:crypto'
import {directory,empty,valid} from '../lib/directory.ts'
import {endpoint} from '../api/directory.ts'
import {route,workerAction} from '../lib/wrath.ts'

const key=generateKeyPairSync('ed25519')
const pub=key.publicKey.export({format:'pem',type:'spki'})
const id='1'.repeat(32)
const now=Math.floor(Date.now()/1000)
const policy=()=>({at:now,roster:['Lust','Pride','Wrath'],incoming:[],outgoing:['Wrath'],quiet:''})
function token(role,expires=now+120){
  const text='mma1.'+role+'.'+id+'.'+expires
  return 'Bearer '+text+'.'+sign(null,Buffer.from(text),key.privateKey).toString('base64url')
}

test('directory changes require a dedicated signed workspace grant and expire closed',async t=>{
  const before=process.env.MINUTE_DIRECTORY
  t.after(()=>{if(before===undefined)delete process.env.MINUTE_DIRECTORY
    else process.env.MINUTE_DIRECTORY=before})
  let saved=empty()
  const open=workspace=>{
    assert.equal(workspace,id)
    return {load:async()=>structuredClone(saved),save:async value=>{saved=value}}
  }
  const api=endpoint(pub,open)
  const update=async(auth,data=policy())=>(await api(new Request('https://unit.invalid/',{method:'POST',
    headers:{authorization:auth,'Content-Type':'application/json'},body:JSON.stringify(data)}))).status
  delete process.env.MINUTE_DIRECTORY
  assert.equal(await update(token('directory')),404)
  process.env.MINUTE_DIRECTORY='observatory'
  for(const auth of [token('profile'),token('worker-wrath'),token('directory',now-1),token('directory').replace(id,'2'.repeat(32))])
    assert.equal(await update(auth),401)
  const owner=token('directory')
  assert.equal(await update(owner,{...policy(),incoming:['Ghost']}),400)
  assert.equal(valid({...policy(),roster:['Wrath','wrath']}),false)
  assert.equal(await update(owner),204)
  assert.equal(await update(owner),409)
  assert.deepEqual((await directory(id,now,open)).outgoing,['Wrath'])
  assert.deepEqual(await directory(id,now+150,open),empty())
  assert.deepEqual(await directory(id,now,()=>{throw Error('offline')}),empty())
})

test('discover everyone, edit permission in either direction, never default a blocked target to Wrath',async()=>{
  let state={},settings=policy()
  const box={directory:async()=>settings,privateRoute:true,forwardSSH:true,
    load:async()=>state,save:async next=>{state=next}}
  const mic={source:'mic',current:()=>true,draft(id){this.heardId=id}}
  assert.match(await route('Which agents can you see?',box,mic),/Lust, Pride, Wrath/)
  await route('Ask Pride to check',box,mic)
  assert.equal(state.job,undefined)
  settings.outgoing=['Pride']
  await route('Ask Wrath to check',box,mic)
  assert.equal(state.job,undefined)
  assert.match(await route('Ask Pride to check',box,mic),/Queued for Pride/)
  assert.equal(state.job.phase,'queued')
  assert.equal(state.job.recipient,'Pride')
  const {id,message}=state.job
  const claim={op:'claim',id,digest:createHash('sha256').update(message).digest('hex'),agents:['Pride']}
  settings.outgoing=[]
  assert.equal(await workerAction({op:'next'},box),null)
  assert.equal(await workerAction(claim,box),null)
  settings.outgoing=['Pride']
  assert.deepEqual(await workerAction(claim,box),{id,recipient:'Pride'})
  state={job:{id,message,phase:'queued',at:Date.now()}}
  settings.outgoing=['Wrath']
  assert.equal(await workerAction(claim,box),null)
  settings=empty()
  assert.equal(await workerAction(claim,box),null)
  assert.match(await route('List agents',box,mic),/unavailable/)
})

test('voice names route directly and are checked again at worker claim',async()=>{
  const roster=['Alphonse','Edward','Envy','Flask','Gluttony','Greed','Hawkeye','Lust',
    'Maes','Olivier','Pride','Roy','Sloth','Winry','Wrath']
  const full={Roy:'Roy Mustang',Maes:'Maes Hughes',Olivier:'Olivier Mira Armstrong'}
  const settings={...policy(),roster,outgoing:roster}
  assert.ok(valid(settings))
  for(const recipient of roster){
    for(const name of new Set([recipient,full[recipient]??recipient])){
      let state={}
      const box={directory:async()=>settings,privateRoute:true,
        load:async()=>state,save:async next=>{state=next}}
      const mic={source:'mic',current:()=>true,draft(){assert.fail('unexpected draft')}}
      assert.equal(await route('Tell '+name+' to reply with ready',box,mic),'Queued for '+recipient+'.')
      const {id,message}=state.job
      assert.equal(state.job.phase,'queued')
      const claim={op:'claim',id,digest:createHash('sha256').update(message).digest('hex'),agents:roster}
      assert.deepEqual(await workerAction(claim,box),{id,recipient})
    }
  }
})
