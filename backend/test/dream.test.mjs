import {test} from 'node:test'
import assert from 'node:assert/strict'
import {change,next} from '../lib/outbox.ts'
import {reflect,collect,respond,style,authorize} from '../lib/review.mjs'
import {Playback} from '../lib/speech.mjs'
import {createHmac} from 'node:crypto'
test('offline arrivals queue, stale ack and duplicate finish cannot consume new replies',()=>{
 const q={items:[],closed:[]}
 change(q,'a','begin');change(q,'a','finish','first');change(q,'b','finish','second')
 assert.equal(change(q,'b','ack'),false)
 assert.equal(next(q).text,'first')
 change(q,'a','ack')
 assert.equal(change(q,'a','ack'),false)
 assert.equal(change(q,'a','finish','old'),false)
 assert.equal(next(q).text,'second')
 change(q,'b','ack')
 change(q,'c','supersede')
 assert.equal(change(q,'c','finish','late'),false)
 assert.equal(next(q),undefined)
})
test('review accumulates separate evidence, rejects hallucinated ids and requires matching spoken review',async()=>{
 const j={}
 collect(j,'password hello') // action and memory turns never reach collection
 assert.equal(j.pending,undefined)
 const model=rows=>({summary:'Reviewed design',evidence:[...rows, ...rows,{id:'invented'}].map(({id})=>({id,mode:'short'}))})
 collect(j,'Make this shorter.')
 await reflect(j,model)
 assert.equal(j.proposal,undefined)
 collect(j,'Please keep it brief.')
 await reflect(j,model)
 const {review}=respond(j,{journal:'review'})
 assert.ok(review)
 respond(j,{journal:'accept'},'wrong')
 assert.equal(style(j),'')
 respond(j,{journal:'accept'},review)
 assert.equal(style(j),'keep answers brief')
 assert.equal(await reflect(j,model),false)
 respond(j,{journal:'add',body:'test audio'})
 respond(j,{journal:'reset'})
 assert.equal(style(j),'')
 assert.match(respond(j,{journal:'tasks'}).line,/test audio/)
})
test('review signatures expire and cannot widen scope',()=>{
 const t=Date.now(),key='x'.repeat(50),id='a'.repeat(32)
 const h='Bearer '+t+'.'+id+'.'+createHmac('sha256',key).update('minute-review-v1/'+t+'/'+id).digest('hex')
 assert.equal(authorize(h,key,t),id)
 assert.equal(authorize(h.replace(id,'all'),key,t),undefined)
 assert.equal(authorize(h,key,t+61000),undefined)
})
test('a single noisy frame cannot duck the speaker, sustained interruption still can',()=>{
 const p=new Playback(),a=new Int16Array(480).fill(200)
 p.observe(a,true);p.apply(Buffer.alloc(960));assert.equal(p.gain,1)
 p.observe(a,true);p.observe(a,true);p.apply(Buffer.alloc(960));assert.ok(p.gain<0.4)
})
