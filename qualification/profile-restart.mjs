// Cold process for each operation. Only the Blob client and channel registration
// are substituted. Each child has an empty environment apart from fixture values.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {signCaller} from '../backend/lib/eve-auth.mjs'

const [,script,operation,principal,expected]=process.argv
const first='Preferred clock theme is Amber'
const revised='Preferred clock theme is Indigo'
if(!operation){
  const dir=mkdtempSync(join(tmpdir(),'minute-restart-'))
  const a=randomBytes(16).toString('hex'),b=randomBytes(16).toString('hex')
  const env={VERCEL:'1',VERCEL_PROJECT_ID:'prj_fixture',VERCEL_ENV:'production',
    EVE_MEMORY_BLOB_STORE_ID:'fixture',MINUTE_EVE_SIGNING_KEY:randomBytes(32).toString('hex')}
  function step(op,id,value=''){
    execFileSync(process.execPath,[script,op,id,value],{cwd:dir,env,stdio:'inherit',timeout:15000})
  }
  try{
    step('save',a)
    step('read',a,first)
    step('read',b)
    step('replace',a,first)
    step('read',a,revised)
    step('read',b)
    step('remove',a,revised)
    step('read',a)
    console.log('Eve profile passed 8 cold processes with isolated local Blob fixture')
  }finally{rmSync(dir,{recursive:true,force:true})}
}else{
  assert.equal(process.env.EVE_MEMORY_BLOB_STORE_ID,'fixture')
  globalThis.fetch=()=>{throw Error('Network disabled for profile test')}
  registerHooks({resolve(specifier,context,next){
    if(specifier==='eve/channels/eve')
      return {shortCircuit:true,url:'data:text/javascript,export const eveChannel=x=>x'}
    if(specifier==='#compiled/@vercel/blob/index.js'&&context.parentURL.endsWith('/memory/file/backends/vercel-blob.js'))
      return {shortCircuit:true,url:new URL('profile-blob.mjs',import.meta.url).href}
    return next(specifier,context)
  }})
  const {default:profile}=await import('../eve/agent/memory/profile.ts')
  const {default:channel}=await import('../eve/agent/channels/eve.ts')
  const {createMemoryScope}=await import('../eve/node_modules/eve/dist/src/shared/memory-state.js')
  const {defaultNamespace}=await import('../eve/node_modules/eve/dist/src/public/memory/index.js')
  const url='https://fixture.invalid/eve/v1/session'
  const headers={authorization:'Bearer '+signCaller(principal,process.env.MINUTE_EVE_SIGNING_KEY)}
  const authenticate=channel.auth[0]
  assert.equal(await authenticate(new Request(url,{method:'POST'})),null)
  const current=await authenticate(new Request(url,{method:'POST',headers}))
  assert.equal(current.principalId,principal)
  const session={id:randomUUID(),auth:{current}}
  const slot='profile',node='__root__',appRoot=fileURLToPath(new URL('../eve/',import.meta.url))
  const namespace=defaultNamespace({slot,node,appRoot})
  const scope=createMemoryScope({namespace,slot,scope:profile.scope({session})})
  const ctx={session,memory:{slot,scope},abortSignal:AbortSignal.timeout(5000)}
  const result=await profile.provider.recall['turn.started'](ctx)
  const recalled=result?.messages.map(m=>m.content).join(' ')??''
  for(const text of [first,revised])assert.equal(recalled.includes(text),text===expected)
  const tools=await profile.provider.tools(ctx)
  if(operation==='save')await tools.save_memory.execute({text:first},ctx)
  else if(operation==='replace'){
    await tools.remove_memory.execute({index:0},ctx)
    await tools.save_memory.execute({text:revised},ctx)
  }else if(operation==='remove')await tools.remove_memory.execute({index:1},ctx)
  else assert.equal(operation,'read')
}
