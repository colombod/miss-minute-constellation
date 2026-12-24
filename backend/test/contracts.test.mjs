import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {allow,audible} from '../lib/guard.mjs'
import {route,workerAction} from '../lib/wrath.ts'
const expected=readFileSync(new URL('../../contracts/allow.txt',import.meta.url),'utf8').trim()
test('Lean confirmation relation, all boolean inputs',()=>{
  let trace=''
  for(let i=0;i<64;i++) trace+=Number(allow(...Array.from({length:6},(_,k)=>!!(i&(1<<k)))))
  assert.equal(trace,expected)
  assert.equal(allow(true,true,'true',true,true,true),false)
})
test('late commentary stays discarded across later turns',()=>{
  for(let i=0;i<128;i++){
    assert.ok(audible(true,i,i))
    assert.ok(!audible(false,i,i))
    for(let n=1;n<80;n++)assert.ok(!audible(true,i,i+n))
  }
})
import {verifyCaller} from '../../eve/identity.ts'
import {signCaller} from '../lib/eve-auth.mjs'
test('eve rejects unsigned, stale and forged principal and keeps stable identity',()=>{
  const key='sample'.repeat(10),id='a'.repeat(32)
  const header='Bearer '+signCaller(id,key)
  assert.equal(verifyCaller(header,key),id)
  for(const s of [null,'Bearer '+id,header.replace(id,'b'.repeat(32)),'Bearer '+signCaller(id,key,1700000000)])
    assert.equal(verifyCaller(s,key),null)
  assert.equal(verifyCaller(header,'different'.repeat(8)),null)
})
test('a stream grant cannot create a session or read a different stream',()=>{
  const key='sample'.repeat(10),id='a'.repeat(32)
  const header='Bearer '+signCaller(id,key,undefined,'stream:one')
  assert.equal(verifyCaller(header,key,'stream:one'),id)
  assert.equal(verifyCaller(header,key,'stream:two'),null)
  assert.equal(verifyCaller(header,key),null)
})
