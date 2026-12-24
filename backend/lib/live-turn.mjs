import {voiceCommand} from './voice-command.mjs'
import {policy} from './voice-policy.mjs'
import {command} from './review.mjs'
import {audible} from './guard.mjs'

const normalize=s=>s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'')
import {memoryIntent} from './memory.mjs'
// Only input transcript events append to a request. Neither agent output,
// saved conversation nor a delegation's metadata may issue an action.
export class LiveTurns {
  generation=0
  open=true
  constructor({questionKey="",route,box,consult,review,settle,report,remember,log}) {
    Object.assign(this,{questionKey,route,box,consult,review,settle,report,remember,log})
  }
  cut(disconnected=false){
    this.reviewed=undefined
    this.questionKey=''
    if(!disconnected&&this.turn?.key)this.settle?.(this.turn.key)
    this.generation++
    this.abort?.abort()
    this.draft=this.turn=this.delegation=undefined
  }
  close(){this.open=false;this.cut(true)}
  input(delta,at=Date.now()){
    if(!this.open)return
    if(!this.turn && !delta.trim())return
    if(this.turn?.sealed){
      if(!/[\p{L}\p{N}]/u.test(delta))return
      if(this.turn.key)this.settle?.(this.turn.key)
      this.generation++
      this.abort?.abort()
      if(this.draft&&!this.draft.heard)this.draft=undefined
      this.turn=undefined
    }
    const turn=this.turn??={text:'',spoken:'',at,delegation:this.delegation,questionKey:this.questionKey}
    this.questionKey=''
    this.delegation=undefined
    turn.text+=delta
    turn.at=at
    if(turn.text.length>4000)this.cut()
  }
  delegate(id){
    if(this.turn&&!this.turn.sealed)this.turn.delegation=id
    else if(!this.turn)this.delegation=id
  }
  output(delta,at=Date.now()){
    const t=this.turn
    if(!t)return
    t.spoken=(t.spoken+delta).slice(-6000)
    t.lastOutput=at
    if(this.draft&&!this.draft.heard)this.draft.words+=delta
  }
  tick(at,drained){
    const t=this.turn
    if(!t)return
    // Input arrives as fragments with no final marker. Allow a longer
    // gap inside an outbound command before committing an external action.
    const delay=this.box?.directory&&voiceCommand(t.text,true)?3000:policy.sealMs
    if(!t.sealed&&at-t.at>=delay){
      t.sealed=true
      t.pending=true
      this.fulfill(t).catch(()=>this.log('turn failed')).finally(()=>{t.pending=false})
    }
    if(t.sealed&&!t.pending&&drained&&t.lastOutput&&at-t.lastOutput>policy.quietMs){
      if(this.draft&&!this.draft.heard){
        const words=normalize(this.draft.words)
        const body=normalize(this.draft.message)
        const offset=words.indexOf(body)
        const suffix=words.slice(offset+body.length)
        this.draft.heard=this.draft.choice?words===body:offset>=0 &&
          (this.draft.response?suffix.includes('confirmreply'):/confirmsend|confermainvio/.test(suffix))
      }
      if(!t.saved&&t.spoken.trim()){
        t.saved=true
        if(t.review&&normalize(t.spoken).includes(normalize(t.phrase)))this.reviewed=t.review
        if(t.key){this.settle?.(t.key);t.key=undefined}
        if(!t.memory)this.remember(t.text.trim(),t.spoken.trim()).catch(()=>this.log('history unavailable'))
      }
    }
  }
  async fulfill(t){
    const generation=this.generation
    const current=()=>audible(this.open,generation,this.generation)
    const text=t.text.trim()
    if(!text)return
    // A recipient answer belongs only to the next uninterrupted mic turn.
    const choice=this.draft?.heard?this.draft.choice:undefined
    if(this.draft?.choice)this.draft=undefined
    const mic={source:'mic',current,questionKey:t.questionKey,choice,
      previous:this.previous,queued:job=>{this.previous=job;t.outgoing=job.id},
      sending:()=>{if(current())t.sending=true},
      clarify:(choice,prompt)=>{
        if(!current())return
        this.draft={choice,message:prompt,words:'',heard:false}
        t.replyDraft=this.draft
      },
      receipt:()=>{if(current())t.receipt=true},
      heardId:this.draft?.heard?this.draft.id:undefined,
      response:this.draft?.response,
      clear:()=>{if(current())this.draft=undefined},
      draft:(id,message,response)=>{
        if(!current())return
        this.draft={id,message,response,words:'',heard:false}
        if(response)t.replyDraft=this.draft
      }}
    let line
    try{
      const follow=Date.now()-this.lastWork<60000&&/^(?:anything back yet|any word back|any updates|did (?:he|they) (?:reply|get back to us|finish)|what did (?:he|they) say)[.?!]*$/i.test(text)
      line=await this.route(!t.questionKey&&follow?'Agent status':text,this.box,mic)
      if(!current())return
      if(line){
        this.lastWork=Date.now()
        this.log('handoff result')
      }else if(this.review&&command(text)){
        const result=await this.review(text,this.reviewed)
        if(!current())return
        this.reviewed=undefined
        t.review=result.review
        t.phrase=result.phrase
        line=result.line
      }else if(!t.questionKey && (t.delegation||memoryIntent(text))){
        t.memory=memoryIntent(text)
        this.abort=new AbortController()
        const signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(24000)])
        const key=crypto.randomUUID()
        if(!t.memory)t.key=key
        line=await this.consult(text,signal,key)
        this.log(t.memory?'native memory result':'eve result')
      }
    }catch{
      line=t.memory?'I could not verify Constellation Memory. Please check Observatory.':'I could not verify the result. Please check the status before trying again.'
      this.log('lookup unavailable')
    }
    if(!line||!current())return
    t.routed=true
    t.spoken=''
    t.lastOutput=undefined
    await this.report(t.delegation??null,line)
  }
}
