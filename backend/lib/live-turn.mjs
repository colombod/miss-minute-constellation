import {policy} from './voice-policy.mjs'
import {audible} from './guard.mjs'
export class LiveTurns {
  generation=0
  open=true
  constructor(options){Object.assign(this,options)}
  cut(disconnected=false){
    this.draft=undefined
    this.reviewed=undefined
    this.questionKey=''
    if(!disconnected&&this.turn?.key)this.settle?.(this.turn.key)
    this.generation++
    this.abort?.abort()
    this.turn=this.delegation=undefined
  }
  close(){this.open=false;this.cut(true);this.heard=this.pendingJob=undefined}
  input(delta,at=Date.now()){
    if(!this.open)return
    if(!this.turn && !delta.trim())return
    if(this.turn?.sealed){
      if(!/[\p{L}\p{N}]/u.test(delta))return
      if(this.turn.key)this.settle?.(this.turn.key)
      this.generation++
      this.abort?.abort()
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
  }
  tick(at,drained){
    const t=this.turn
    if(!t)return
    if(!t.sealed&&at-t.at>=policy.sealMs){
      t.sealed=true
      t.pending=true
      this.fulfill(t).catch(()=>this.log('turn failed')).finally(()=>{t.pending=false})
    }
    if(t.sealed&&!t.pending&&drained&&t.lastOutput&&at-t.lastOutput>policy.quietMs&&!t.saved&&t.spoken.trim()){
      t.saved=true
      if(t.draft&&t.spoken===t.expected)this.draft=t.draft
      if(t.review&&t.spoken.includes(t.phrase))this.reviewed=t.review
      if(t.key){this.settle?.(t.key);t.key=undefined}
      if(t.action==='conversation'&&!t.receipt)this.remember(t.text.trim(),t.spoken.trim()).catch(()=>this.log('history unavailable'))
    }
  }
  async fulfill(t){
    const generation=this.generation
    const current=()=>this.turn===t&&audible(this.open,generation,this.generation)
    const user=t.text.trim()
    if(!user)return
    if(!this.plan){t.action='conversation';return}
    const draft=this.draft
    this.draft=undefined
    this.abort=new AbortController()
    const signal=this.abort.signal
    let line
    try{
      const directory=await this.box.directory?.()
      if(!current())return
      const proposal=await this.plan(user,directory,{heard:this.heard,boundQuestion:!!t.questionKey,playedDraft:!!draft,
        pending:this.pendingJob?.participants},signal)
      if(!current())return
      const action=t.action=proposal.action
      this.log('voice decision '+action)
      const mic={draft,offer:d=>{t.draft=d},current,source:'mic',questionKey:t.questionKey,heard:this.heard,
        previous:this.previous,sending:()=>{t.sending=true},queued:job=>{
          this.previous=job
          if(this.open)this.pendingJob=job
          this.heard=undefined
        }}
      if(t.questionKey)line=await this.route(proposal,this.box,mic,user,directory)
      else if(action==='conversation'&&!t.delegation||action==='paced_count'||action==='resume_count'){
        t.number=proposal.number
        return
      }else if(action==='conversation'||action==='reason'){
        t.key=crypto.randomUUID()
        line=await this.consult(user,signal,t.key)
      }else if(['remember','recall_memory','forget_memory'].includes(action)){
        t.memory=true
        line=await this.memory(proposal,signal)
      }else if(action==='review'){
        const result=await this.review(proposal,this.reviewed)
        if(!current())return
        this.reviewed=undefined
        t.review=result.review
        t.phrase=result.phrase
        line=result.line
      }else line=await this.route(proposal,this.box,mic,user,directory)
    }catch{
      this.log('voice decision or execution unavailable')
      line='I could not verify the outcome. Please check the status before trying again.'
    }
    if(!current())return
    t.expected=line
    t.receipt=t.routed=true
    t.spoken=''
    t.lastOutput=undefined
    await this.report(t.delegation??null,line||'I could not verify that request.')
  }
}
