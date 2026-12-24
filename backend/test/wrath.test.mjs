import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {workspace} from '../lib/access.ts'
import {workerWorkspace,workerAction,route} from '../lib/wrath.ts'

function box(){
  let data={}
  return {privateRoute:true,load:async()=>data,save:async s=>{
    if(data.version!==s.version)throw Error('conflict')
    data={job:s.job,version:String(Number(s.version||0)+1)}
  }}
}
test('only signed worker credentials can claim and only device credentials can speak',()=>{
  const keys=generateKeyPairSync('ed25519')
  const key=keys.publicKey.export({format:'pem',type:'spki'})
  const id='a'.repeat(32)
  function token(role){
    const data='mma1.'+role+'.'+id
    return 'Bearer '+data+'.'+sign(null,Buffer.from(data),keys.privateKey).toString('base64url')
  }
  const device=token('miss-minute'),worker=token('worker-wrath')
  assert.equal(workerWorkspace(worker,key),id)
  assert.equal(workerWorkspace(device,key),null)
  assert.equal(workspace(worker,key),null)
  assert.equal(workerWorkspace(worker.replace(id,'b'.repeat(32)),key),null)
})
