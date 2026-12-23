import {readFileSync} from 'node:fs'
import {randomUUID,createHmac} from 'node:crypto'
import assert from 'node:assert/strict'
const read=n=>readFileSync(new URL('../../.private/'+n,import.meta.url),'utf8').trim()
const token=read('review-lab.token'),id=token.split('.')[2]
const base='https://miss-minute-constellation-agent.vercel.app/api/'
const headers={authorization:'Bearer '+token,'content-type':'application/json'}
const post=(path,data)=>fetch(base+path,{headers,method:'POST',body:JSON.stringify(data),redirect:'error'})
const get=()=>fetch(base+'inbox',{headers,redirect:'error'})
const ack=key=>fetch(base+'inbox',{method:'POST',headers:{...headers,'x-minute-ack':key}})
const turn=async data=>{
 const r=await post('turn?mode=live',data)
 assert.equal(r.status,200)
 return r.json()
}
if(process.argv[2]==='dream'){
 assert.equal((await post('dream',{})).status,401)
 for(const user of ['Explain this in fewer words please.','Keep your answers brief when discussing my demo.'])
  await turn({op:'remember',user,assistant:'Understood.'})
 const key=read('eve-signing.token'),t=Date.now()
 const sig=createHmac('sha256',key).update('minute-review-v1/'+t+'/'+id).digest('hex')
 const r=await fetch(base+'dream',{method:'POST',headers:{authorization:'Bearer '+t+'.'+id+'.'+sig},redirect:'error'})
 console.log('review',r.status,await r.text())
 const p=await turn({op:'review',user:'What did you learn?'})
 console.log(p.line)
 assert.ok(p.review)
 await turn({op:'review',user:'Accept lesson',heard:p.review})
 assert.equal((await turn({op:'history'})).style,'keep answers brief')
 assert.equal((await fetch(base+'turn',{headers,method:'DELETE'})).status,204)
}else{
 assert.equal((await fetch(base+'inbox')).status,401)
 const keys=[randomUUID(),randomUUID()]
 for(const key of keys){
  const res=await post('inbox',{key,user:'Say only hello clock.'})
  console.log('queued',res.status)
  assert.ok(res.ok)
 }
 async function receive(key){
  const r=await get()
  console.log('delivery',r.status,r.headers.get('content-type'),(await r.arrayBuffer()).byteLength)
  assert.equal(r.headers.get('x-minute-item'),key)
 }
 await receive(keys[0])
 assert.equal((await ack(keys[1])).status,409)
 await receive(keys[0])
 assert.equal((await ack(keys[0])).status,204)
 assert.equal((await ack(keys[0])).status,204)
 await receive(keys[1])
 assert.equal((await ack(keys[1])).status,204)
 assert.equal((await get()).status,204)
}
console.log('PASS')
