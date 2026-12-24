import assert from 'node:assert/strict'
import test from 'node:test'
import {route} from '../lib/wrath.ts'

for(const variant of ['valid','mismatch','late','interrupted','wrong peer','invented','cancel','instead of send','write failure']){
  test('bound question '+variant,async()=>{
    const now=Date.now()
    const item={agent:'Neon',kind:'question',at:now,heard:now,key:'one'}
    const state={items:[item]}
    let saved
    const box={events:{load:async()=>structuredClone(state),save:async q=>{
      if(variant==='write failure')throw Error('offline')
      saved=q.items[0].answer
    }},directory:async()=>({incoming:['Neon']}),save:assert.fail}
    if(variant==='late')item.heard-=86400000
    const mic={source:'mic',current:()=>variant!=='interrupted',questionKey:variant==='mismatch'?'two':'one'}
    const plan={action:variant==='cancel'?'cancel':variant==='instead of send'?'message_agent':'reply_to_agent',
      body:variant==='invented'?'orange':'green',targets:variant==='wrong peer'?['Blue']:[]}
    const call=()=>route(plan,box,mic,'I said green')
    if(variant==='write failure')await assert.rejects(call())
    else await call()
    assert.equal(saved,variant==='valid'?'green':undefined)
  })
}
