import {voiceCommand,capabilityQuestion} from './voice-command.mjs'
import type {Directory} from './directory.ts'
import {voiceAnswer,type ReplyDraft,type Agent,type events} from './events.ts'
import {allow} from './guard.mjs'
import {createHash, randomUUID, verify} from 'node:crypto'

export type Job = {id:string, phase:'draft'|'queued'|'claimed'|'done'|'unknown'|'cancelled',
  message:string, at:number, reply?:string, bound?:boolean,recipient?:Agent}
export type Snapshot = {job?:Job, version?:string}
export interface Mailbox {
  privateRoute:boolean
  forwardSSH?:boolean
  recipients?:Agent[]
  directory?:()=>Promise<Directory|undefined>
  events?:ReturnType<typeof events>
  load():Promise<Snapshot>
  save(state:Snapshot):Promise<void>
}
export function workerWorkspace(auth:string|null,publicKey:string){
  const m=/^Bearer (mma1\.worker-wrath\.([0-9a-f]{32}))\.([a-zA-Z0-9_-]{86})$/.exec(auth||'')
  if(!m || !publicKey)return null
  const sig=Buffer.from(m[3],'base64url')
  return sig.toString('base64url')===m[3] && verify(null,Buffer.from(m[1]),publicKey,sig)?m[2]:null
}

const help='Wrath is the only connected agent. I can check our latest handoff or prepare a message.'
// A status inquiry takes precedence over verbs like "ask" or "check".
// Aliases here are for reads only. They never broaden send authority.
export function workInquiry(text:string){
  const cmd=text.toLowerCase().replace(/’/g,"'").replace(/[.,!?:;]+/g,' ').replace(/\s+/g,' ').trim()
    .replace(/\b(?:w?rath|w?raith|raff?|raph|rat|(?:my |the )?agent)\b/g,'wrath')
  if(/^(?:what are we waiting (?:on|for)(?: from wrath)?|(?:check )?(?:the )?pending (?:tasks|handoffs)|(?:check )?(?:the )?(?:handoff|message) status)$/.test(cmd))return true
  if(!/\bwrath\b/.test(cmd))return false
  const inquiry=cmd.replace(/^(?:please )?ask wrath /,'')
  if(inquiry!==cmd){
    if(/^(?:for |to give (?:me |us )?)(?:an? |the )?(?:(?:status|progress|work) )?(?:update|report|status|progress)\b/.test(inquiry))return true
    if(!/^(?:what|how|where|when|whether|if)\b/.test(inquiry))return false
    if(/^how (?:it's|it is|things are) going$/.test(inquiry))return true
  }
  if(/^(?:please )?(?:tell wrath|message|send|hand off|chiedi a)\b/.test(cmd))return false
  return /\b(?:work|working|doing|done|waiting|status|progress|updates?|report|news|finished|finish|completed|complete|say|said|reply|replied|respond|responded|answer|answered|heard|back|busy|tasks?|assignments?|handoff|up to|check in|check on|stato|detto)\b/.test(cmd)||
    /^(?:how(?:'s| is) wrath|where are we with wrath|what about wrath)$/.test(cmd)
}
const draftTime=120000, queueTime=600000
const fresh=(job:{at:number},ms:number)=>Date.now()-job.at<ms

// Only keep a pending recipient on the originating live connection. It has
// no mailbox entry and cannot be resumed from history or by another caller.
type RecipientChoice = {message:string, suggestion?:string, at:number, version?:string, jobId?:string}

// Similarity may select a question, never a destination.
function suggestedName(spoken:string, names:string[]){
  const near=names.filter(label=>{
    const name=label.toLowerCase()
    if((name==='envy'&&spoken==='nv')||(name==='wrath'&&/^(?:rath|wraith)$/.test(spoken)))return true
    if(spoken.length<3||Math.abs(name.length-spoken.length)>1)return false
    // A single insertion, deletion or substitution.
    let i=0
    while(i<spoken.length&&name[i]===spoken[i])i++
    return spoken.slice(i+Number(spoken.length>=name.length))===name.slice(i+Number(name.length>=spoken.length))
  })
  return near.length===1?near[0]:undefined
}

function singleName(names:string[],spoken:string){
  const matches=names.filter(name=>name.toLowerCase()===spoken)
  return matches.length===1?matches[0]:undefined
}

async function managedSend(box:Mailbox,live:LiveTurn,policy:Directory,spoken:string,message:string,choice?:RecipientChoice){
  if(!live.current()||live.source!=='mic')return
  live.clear?.()
  live.receipt?.()
  if(live.questionKey)return 'Please start a new call for that request. Nothing sent.'
  if(!policy.at)return 'The Observatory directory is unavailable. Nothing sent.'
  if(!policy.outgoing.length)return 'No handoffs are enabled right now. Nothing sent.'
  if(!box.privateRoute)return 'The private link is offline. Nothing sent.'
  if(!/[\p{L}\p{N}]/u.test(message))return 'Please say the agent name and your message together.'
  if(message.length>220)return 'Please shorten your message to 220 characters.'
  const {job,version}=await box.load()
  if(!live.current())return
  if(choice&&(!fresh(choice,draftTime)||choice.version!==version||choice.jobId!==job?.id))
    return 'That request has expired or changed. Nothing sent.'
  if(job?.phase==='claimed'||job?.phase==='queued'&&fresh(job,queueTime))
    return (job.recipient??'Wrath')+' already has a request in progress.'
  const name=singleName(policy.roster,spoken)
  if(name&&!policy.outgoing.includes(name))return 'You cannot send to '+name+' right now. Nothing sent.'
  // Do not mistake a second possible addressee for the start of the message.
  const alternative=/^or\s+(\w+)[\s,:.–—]+(.+)$/is.exec(message)
  if(alternative&&name){
    const other=singleName(policy.roster,alternative[1].toLowerCase())
    if(other&&other!==name&&policy.outgoing.includes(other)){
      const prompt='Did you mean '+name+' or '+other+'?'
      live.clarify?.({message:alternative[2].trim(),at:Date.now(),version,jobId:job?.id},prompt)
      return prompt
    }
  }
  const correction=/^(?:(?:instead|actually|i mean|no|sorry)[, ]+)?(\w+)\b/i.exec(message)
  if(/^(?:and|or|versus)\b/i.test(message)||
     (correction&&singleName(policy.roster,correction[1].toLowerCase())&&/^(?:instead|actually|i mean|no|sorry)\b|^\w+[,]/i.test(message))||
     /\b(?:i mean|make that|rather than)\s+/i.test(message))
    return 'Please repeat the request with one agent name. Nothing sent.'
  if(!name){
    if(choice||policy.roster.some(n=>n.toLowerCase()===spoken))return 'Please repeat the request with one exact agent name. Nothing sent.'
    const suggestion=suggestedName(spoken,policy.outgoing)
    const prompt=suggestion?'Did you mean '+suggestion+'?':'Which agent did you mean?'
    live.clarify?.({message,suggestion,at:Date.now(),version,jobId:job?.id},prompt)
    return prompt
  }
  // One compare-and-swap. A direct command never creates a confirmable draft.
  const now=Date.now()
  if(now/1000-policy.at>=150||policy.at>now/1000+10)return 'The Observatory directory is unavailable. Nothing sent.'
  // A second recognition in the same call may contain only a prefix of
  // the just-delivered request. Never enqueue that fragment as a new job.
  const prior=live.previous
  if(prior&&job&&prior.id===job.id&&job.recipient===name&&now-prior.at<15000){
    const normalize=(s:string)=>s.toLowerCase().replace(/[.,!?]+$/,'').trim()
    const body=normalize(message)
    if(body&&normalize(prior.message).startsWith(body)){
      if(job.phase==='done')return name+' already replied, “'+job.reply+'”'
      if(job.phase==='unknown')return 'Delivery is uncertain. I did not send a second message.'
    }
  }
  const id=randomUUID()
  live.sending?.()
  await box.save({version,job:{id,phase:'queued',message,at:now,recipient:name}})
  live.queued?.({id,message,at:now})
  return 'Queued for '+name+'.'
}

// Only current press-to-talk transcripts reach this parser. No model output,
// previous conversation or agent reply can trigger a dispatch.
type RecentSend = {id:string,message:string,at:number}
export type LiveTurn = {
  previous?:RecentSend,queued?:(job:RecentSend)=>void,
  source:'mic', heardId?:string, current:()=>boolean, questionKey?:string, receipt?:()=>void,
  response?:ReplyDraft,clear?:()=>void,choice?:RecipientChoice,sending?:()=>void,
  clarify?:(choice:RecipientChoice,prompt:string)=>void,
  draft:(id:string,message:string,response?:ReplyDraft)=>void
}
export async function route(transcript:string, box:Mailbox, live?:LiveTurn):Promise<string|undefined>{
  const text=transcript.trim().replace(/^(?:hey |hi )?miss minutes?[,!:. ]+/i,'').trim()
  const cmd=text.toLowerCase().replace(/[.,!?:;]+/g,' ').replace(/\s+/g,' ').trim()
  const policy=await box.directory?.()
  if(box.directory&&!policy)return 'The Observatory directory is unavailable.'
  if(live&&box.events){
    const response=await voiceAnswer(text,box.events,live,policy?.incoming)
    if(response||!live.current())return response
  }
  const named=voiceCommand(transcript,!!policy)
  const requested=policy&&capabilityQuestion(transcript)
  if(policy&&requested){
    live?.receipt?.()
    if(!policy.at)return 'The Observatory directory is unavailable right now.'
    const name=singleName(policy.roster,requested.toLowerCase())
    if(!name)return 'I cannot identify that agent in Observatory.'
    if(!policy.outgoing.includes(name))return 'Sending to '+name+' is disabled in Observatory.'
    return box.privateRoute?'Yes, I can send a message to '+name+'.':'The private link is offline.'
  }
  if(policy&&live){
    if(live.source!=='mic'||!live.current())return
    const pending=live.choice
    if(pending){
      if(/^(?:no|no thanks|cancel|stop|never mind|nevermind)$/.test(cmd)){
        live.receipt?.()
        return 'OK, nothing sent.'
      }
      const yes=/^(?:yes|yes please|correct|that[’']s right|confirm|confirm send|send it)$/.test(cmd)
      const answer=cmd.replace(/^(?:yes |no )?/,'').replace(/^(?:i meant |i mean |it[’']s |to )/,'')
      const recipient=yes?pending.suggestion:singleName(policy.roster,answer)
      if(recipient)return managedSend(box,live,policy,recipient.toLowerCase(),pending.message,pending)
      if(yes){
        live.receipt?.()
        return 'Please repeat the request with one agent name. Nothing sent.'
      }
    }
    if(named){
      const spoken=named[1].toLowerCase()
      const instruction=named[0].toLowerCase()
      const status=workInquiry(instruction)&&/^(?:please )?ask (?:w?rath|w?raith|my agent|the agent)\b/.test(instruction)
      if(!status){
        const body=(named[2]??'').trim().replace(/^to (?=reply\b)/i,'')
        return managedSend(box,live,policy,spoken,body)
      }
    }
  }
  const recipients=policy?.outgoing.filter(name=>name!=='Wrath')??box.recipients??[]
  if(policy&&/^(?:who|which|list|show|what).*(?:agents|constellation|observatory)/i.test(cmd)&&!/(?:hand ?off|message|send|contact)/i.test(cmd)){
    if(!policy.at)return 'The Observatory directory is unavailable right now.'
    return policy.roster.length?'I see '+policy.roster.join(', ')+'.':'No other agents are registered.'
  }
  const menu=policy?(policy.outgoing.length?'You can send a request to '+policy.outgoing.join(', ')+'.':
    'No handoffs are enabled right now. Check Miss Minute in Observatory.'):recipients.length?'Available agents are Wrath, '+recipients.join(', ')+'. Say Ask and the agent name.':help
  // Unmanaged installations keep their existing draft/confirmation protocol.
  const ask=!policy&&named&&named[2]&&/^(?:wrath|rath|my agent|the agent|il mio agente|flask|envy|winry)$/i.test(named[1])?named:null
  if(policy&&named&&!live&&!workInquiry(text))return menu
  const confirm=/^(?:confirm send|send it|confirm send to (?:w?rath|my agent)|conferma invio|invia il messaggio)$/.test(cmd)
  const cancel=/^(?:cancel|cancel (?:the )?(?:handoff|message|draft)|annulla|annulla il messaggio)$/.test(cmd)
  const target=recipients.find(name=>name.toLowerCase()===ask?.[1].toLowerCase())
  if(ask&&/^(flask|envy|winry)$/i.test(ask[1])&&(!target||!live))return menu
  const destination=target??'Wrath'
  const inquiry=recipients.find(name=>[name.toLowerCase()+' status','check '+name.toLowerCase()+' status'].includes(cmd))
  const status=!target&&(inquiry!==undefined||workInquiry(cmd))
  if(!ask&&!confirm&&!cancel&&!status){
    if(/\b(?:hand ?off|agents?|delegate|w?rath)\b/i.test(cmd) &&
       /^(?:who|which|how|what|can |chi |quali |come |hand ?off|ask |message |send |tell |w?rath$)/i.test(cmd))return menu
    return
  }
  const {job,version}=await box.load()
  if(live && (!live.current()||live.source!=='mic'))return
  const update=async(next:Job)=>box.save({job:next,version})
  const who=job?.recipient??'Wrath'
  if(inquiry&&inquiry!==who)return 'The latest handoff was not to '+inquiry+'.'
  if(status&&who!=='Wrath'&&/\bw?rai?th\b/i.test(cmd))return 'The latest handoff was not to Wrath.'
  const active=job?.phase==='queued'&&fresh(job,queueTime)
  if(ask&&!status){
    if(active||job?.phase==='claimed')return who+' already has a request in progress.'
    // Normalize the spoken introduction once, before both readback and dispatch.
    const message=ask[2].trim().replace(/^to (?=reply\b)/i,'')
    if(!/[\p{L}\p{N}]/u.test(message))return help
    if(message.length>220)return 'Please shorten the message for '+destination+' to 220 characters.'
    const id=randomUUID()
    await update({id,phase:'draft',message,...(target?{recipient:target}:{}),at:Date.now(),...(live?{bound:true}:{})})
    live?.draft(id,'Draft to '+destination+'. '+message)
    return 'Draft to '+destination+'. '+message+' Say Confirm send, or Cancel.'
  }
  if(confirm){
    if(policy)return 'There is no pending recipient question. Nothing sent.'
    if(active||job?.phase==='claimed')return 'That request is already in progress.'
    if(job?.phase!=='draft'||!fresh(job,draftTime))return 'There’s no pending message to send.'
    if(live?.response||job.recipient&&(!recipients.includes(job.recipient)||cmd.startsWith('confirm send to ')))
      return 'Recipient mismatch. Nothing was sent.'
    if(!box.privateRoute)return 'The private link to '+who+' is offline. Nothing was sent.'
    if((live||job.bound)&&!allow(live?.source==='mic',confirm,!!live?.heardId,
        live?.heardId===job.id, fresh(job,draftTime),box.privateRoute))
      return 'Please dictate the draft again and wait for the full readback before confirming.'
    await update({...job,phase:'queued',at:Date.now()})
    return 'Queued for '+who+'. I’ll let you know when the reply arrives.'
  }
  if(cancel){
    if(job?.phase==='claimed')return 'The worker already picked this up. I cannot stop '+who+' from here.'
    if(job?.phase!=='draft'&&!active)return 'There is no draft or queued message to cancel.'
    await update({...job,phase:'cancelled',message:'',at:Date.now()})
    return 'Cancelled before dispatch.'
  }
  if(!job)return 'I have no work on record for Wrath yet.'
  switch(job.phase){
    case 'draft':return fresh(job,draftTime)?'The latest request is still a draft. '+who+' hasn’t received it.':'I have no current update from '+who+'. The last request expired.'
    case 'queued':return active?who+' hasn’t picked up the request yet. I’m waiting for a reply.':'The message expired before pickup.'
    case 'claimed':return fresh(job,120000)?who+' picked up the request. I’m waiting for the result.':'Delivery is uncertain. I will not resend automatically.'
    case 'done':return fresh(job,86400000)?who+' last said, “'+job.reply+'”':'I have no current update. The last reply is more than a day old.'
    case 'unknown':return 'I could not verify the reply. I will not resend automatically.'
    case 'cancelled':return 'The message was cancelled.'
  }
}

export async function workerAction(input:unknown,box:Mailbox){
  if(!input||typeof input!=='object'||!('op' in input))throw Error('invalid operation')
  const {job,version}=await box.load()
  const policy=await box.directory?.()
  if(policy&&job&&(input.op==='next'||input.op==='claim')){
    const name=job.recipient??'Wrath'
    if(!policy.outgoing.includes(name))return null
    if(input.op==='claim'&&(!('agents' in input)||!Array.isArray(input.agents)||!input.agents.includes(name)))return null
  }
  const recipients=policy?.outgoing??box.recipients
  // A forwarder can only retrieve an explicitly confirmed, live envelope.
  // Its read grants no dispatch right. The destination must still claim it.
  if(input.op==='next'){
    if(!box.forwardSSH||!box.privateRoute||job?.phase!=='queued'||!fresh(job,queueTime))return null
    if(job.recipient&&!recipients?.includes(job.recipient))return null
    return {id:job.id,message:job.message,at:Math.floor(Date.now()/1000)}
  }
  if(input.op==='claim'){
    if(job?.phase!=='queued'||!fresh(job,queueTime))return null
    if(!box.privateRoute||!('id' in input)||input.id!==job.id||
       !('digest' in input)||input.digest!==createHash('sha256').update(job.message).digest('hex'))return null
    if(job.recipient&&(!recipients?.includes(job.recipient)||!('agents' in input)||
      !Array.isArray(input.agents)||!input.agents.includes(job.recipient)))return null
    await box.save({job:{...job,phase:'claimed',at:Date.now()},version})
    return {id:job.id,...(job.recipient?{recipient:job.recipient}:{})}
  }
  if(input.op!=='finish'||!job||job.phase!=='claimed'||!('id' in input)||job.id!==input.id)
    throw Error('unmatched job')
  const reply='reply' in input&&typeof input.reply==='string'?input.reply.trim().slice(0,320):''
  await box.save({job:{...job,phase:reply?'done':'unknown',message:'',reply,at:Date.now()},version})
  return {ok:true}
}
