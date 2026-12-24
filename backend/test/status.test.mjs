import {test} from 'node:test'
import assert from 'node:assert/strict'
import {route} from '../lib/wrath.ts'

const phrases=[
  "What's Wrath working on?", "How's Wraith's work going?",
  "Can you check in on Wrath for me?", "What is my agent doing?",
  "Ask Wrath what he's working on", "Ask Wraith for an update",
  "Tell me about Wraith work", "Has Wrath finished yet?", "Any news from Wrath?",
  "Did Wrath get back to us?", "Where are we with Wrath?", "Wrath status",
  "What are we waiting for?", "Give me an update on Wrath's progress",
  "What did the agent say?", "What has Wrath been up to?"
]
test('work inquiries only read verified state in every phase', async()=>{
 for(const phase of [undefined,'draft','queued','claimed','done','cancelled','unknown']){
  for(const user of phrases){
   const job=phase?{id:'one',phase,at:Date.now(),message:'build clock',reply:'Clock ready.'}:undefined
   let loads=0
   const box={load:async()=>{loads++;return {job}},save:async()=>assert.fail(user)}
   const line=await route({action:'get_task_status',targets:[]},box,{source:'mic',current:()=>true,draft:()=>assert.fail(user)})
   assert.equal(loads,1,user)
   assert.ok(line,user)
   assert.doesNotMatch(line,/confirm send|say ask|say agent status/i,user)
   if(phase==='done')assert.match(line,/Clock ready/,user)
  }
 }
})
