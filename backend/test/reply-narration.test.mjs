import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {test} from 'node:test'
import {liveConversation} from '../lib/live.mjs'
import {route} from '../lib/wrath.ts'

const flush=()=>new Promise(resolve=>setImmediate(resolve))

test('spoken answers require exact narration, current scope and full rendering',async t=>{
  const original=Date.now
  const agents=process.env.MINUTE_AGENTS
  t.after(()=>{
    Date.now=original
    if(agents===undefined)delete process.env.MINUTE_AGENTS
    else process.env.MINUTE_AGENTS=agents
  })
  process.env.MINUTE_AGENTS='Envy'
  let clock=original()
  Date.now=()=>clock
  for(const mode of ['suffix','sender','altered','joined','silent','rejected','cut','early','missing','unpaired','quotedChange','inner','double','typographic','complete']){
    let state={items:[{agent:'Envy',kind:'question',at:clock,heard:clock,key:'one'}]}
    const events={load:async()=>structuredClone(state),save:async s=>{state=s}}
    let resolve,requested
    const narrate=async line=>{
      requested=line
      if(mode==='rejected')throw Error('offline')
      return new Promise(r=>{resolve=r})
    }
    const sockets=[]
    const create=()=>{
      const s=new EventEmitter()
      Object.assign(s,{socket:new EventEmitter(),send:()=>{},close:()=>{}})
      sockets.push(s)
      return s
    }
    const gate={reset(){},push:pcm=>({pcm,onset:false,speaking:false})}
    const live=liveConversation({scoped:true,duplex:true,adaptive:true,narrate,gate,create,
      box:{events,directory:async()=>({incoming:['Envy']})},route,
      plan:async text=>({action:text==='Confirm reply.'?'confirm_reply':'draft_reply',body:'green.',targets:[]}),log:()=>{},send:async()=>({})})
    const emit=(type,delta)=>sockets.at(-1).emit('event',{type:'session.'+type,delta})
    let frames=0,previous=0,repeats=0
    const step=(ms=20,control=previous&&mode!=='missing'?2:0)=>{
      clock+=ms
      const input=Buffer.alloc(961)
      input[0]=control
      const flags=live.step(input)[0]
      if(flags===130)repeats++
      previous=flags&1
      frames+=previous
    }
    emit('started')
    emit('input_transcript.delta','Answer this question, green.')
    const stray=Buffer.alloc(960*6,20).toString('base64')
    emit('output_audio.delta',stray)
    step(1800)
    await flush()
    assert.equal(requested,'Reply to Envy. green. Say Confirm reply, or Cancel.')
    assert.equal(frames,0,mode)
    if(mode==='cut'){
      step(20,1)
      emit('started')
    }
    const transcript=mode==='double'?JSON.stringify(requested):
      mode==='typographic'?'“'+requested+'”':
      mode==='unpaired'?'"'+requested:
      mode==='inner'?requested.replace('green','"green"'):
      mode==='quotedChange'?JSON.stringify(requested.replace('green','blue')):
      mode==='suffix'?'Say Confirm reply, or Cancel.':
      mode==='sender'?requested.replace('Envy','Wrath'):
      mode==='joined'?requested.replace('Confirm reply','Confirmreply'):
      mode==='altered'?requested.replace('green','red'):requested
    // A long mid-sentence silence must not earn credit for the words
    // which have not reached the output yet.
    const pcm=Buffer.alloc(960*78)
    if(mode!=='silent'){
      pcm.fill(15,0,960*8)
      pcm.fill(15,960*70)
    }
    resolve?.({pcm,turn:{assistant:transcript}})
    await flush()
    if(mode!=='rejected'&&mode!=='cut')emit('output_audio.delta',stray)
    for(let i=0;i<(mode==='early'?58:145);i++)step()
    if(['suffix','sender','altered','joined','silent','rejected','cut','unpaired','quotedChange','inner'].includes(mode))assert.equal(frames,0,mode)
    assert.equal(repeats,['suffix','sender','altered','joined','silent','rejected','unpaired','quotedChange','inner'].includes(mode)?1:0,mode)
    const accepted=['complete','double','typographic'].includes(mode)
    if(accepted)assert.ok(frames>=16)
    emit('input_transcript.delta','Confirm reply.')
    step(1800)
    await flush()
    assert.equal(state.items[0].answer,accepted?'green.':undefined,mode)
    await live.close()
  }
})
