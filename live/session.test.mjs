import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'

async function run(t,mode,n,tap=0){
  const dir=mkdtempSync(join(tmpdir(),'minute-stream-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const ws=join(dir,'node_modules/ws')
  mkdirSync(ws,{recursive:true})
  mkdirSync(join(dir,'live'))
  mkdirSync(join(dir,'.private'))
  writeFileSync(join(dir,'.private/badge.token'),'fixture')
  copyFileSync(new URL('session.mjs',import.meta.url),join(dir,'live/session.mjs'))
  writeFileSync(join(ws,'package.json'),JSON.stringify({type:'module',main:'index.js'}))
  writeFileSync(join(ws,'index.js'),`
    import {EventEmitter} from 'node:events'
    import assert from 'node:assert/strict'
    export default class Socket extends EventEmitter {
      count=0
      constructor(url,options){
        super()
        assert.equal(url,'wss://miss-minute-constellation-agent.vercel.app/api/voice')
        assert.equal(options.headers.Authorization,'Bearer fixture')
        assert.equal(options.headers['X-Minute-Buffer'],'16')
        assert.equal(options.followRedirects,false)
        queueMicrotask(()=>this.emit('open'))
      }
      send(data){
        const i=++this.count
        assert.equal(data.length,961)
        assert.equal(data[0],Number(i===${tap}))
        if(process.env.MODE==='stall')return
        if(process.env.MODE==='invalid'){this.emit('message',Buffer.alloc(960),true);return}
        if(i>2){
          const out=Buffer.alloc(961,i-2)
          out[0]=3
          this.emit('message',out,true)
        }
      }
      close(){this.emit('close')}
      terminate(){}
    }
  `)
  const child=spawn(process.execPath,['live/session.mjs'],{cwd:dir,env:{MODE:mode}})
  t.after(()=>{if(child.exitCode===null)child.kill()})
  const done=once(child,'exit')
  let log=''
  child.stderr.on('data',data=>{log+=data})
  const out=[]
  child.stdout.on('data',data=>out.push(data))
  const input=Buffer.alloc(961*n)
  if(tap)input[(tap-1)*961]=1
  child.stdin.write(input.subarray(0,12))
  child.stdin.end(input.subarray(12))
  assert.equal((await done)[0],0,log)
  const data=Buffer.concat(out)
  assert.equal(data[0],82)
  assert.equal((data.length-1)%961,0)
  return Array.from({length:(data.length-1)/961},(_,i)=>data.subarray(1+i*961,1+(i+1)*961))
}

test('USB tap removes queued and in-flight audio until the next generation arrives',async t=>{
  const frames=await run(t,'ordered',45,21)
  assert.equal(frames.length,45)
  for(const [i,b] of frames.entries()){
    const heard=(i>=16&&i<20)||i>=37
    assert.equal(b[0],heard?3:2)
    assert.equal(b[1],heard?i+1-16:0)
  }
})
test('unresponsive gateway ends the USB stream within the credit bound',async t=>{
  const frames=await run(t,'stall',120)
  assert.equal(frames.length,91)
  assert.equal(frames.at(-1)[0],4)
})
test('bad packet closes with no speech output',async t=>{
  const frames=await run(t,'invalid',10)
  assert.ok(frames.every(b=>b[0]===2))
})
