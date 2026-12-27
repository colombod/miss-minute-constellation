import {assignments,listAgents,taskScope,type Directory} from './directory.ts'
import {answer,active,type events} from './events.ts'
import {createHash, randomUUID, verify} from 'node:crypto'

export type Job={id:string,phase:'draft'|'queued'|'claimed'|'done'|'unknown'|'cancelled',
  message:string,at:number,reply?:string,recipient?:string,assignmentRevision?:number,participants?:string[],kind?:string}
export type Snapshot={job?:Job,version?:string}
export interface Mailbox {
  privateRoute:boolean
  forwardSSH?:boolean
  directory?:()=>Promise<Directory|undefined>
  events?:ReturnType<typeof events>
  load():Promise<Snapshot>
  save(state:Snapshot):Promise<void>
}
export function workerWorkspace(auth:string|null,publicKey:string){
  const m=/^Bearer (mma1\.worker-wrath\.([0-9a-f]{32}))\.([a-zA-Z0-9_-]{86})$/.exec(auth||'')
  if(!m||!publicKey)return null
  const sig=Buffer.from(m[3],'base64url')
  return sig.toString('base64url')===m[3]&&verify(null,Buffer.from(m[1]),publicKey,sig)?m[2]:null
}
export type Plan={assignment?:number,action:string,targets:string[],body:string,key:string,journal:string,number:number}
type Draft={key:string,agent:string,text:string}
type Live={draft?:Draft,offer?:(draft:Draft)=>void,current:()=>boolean,source:'mic',questionKey?:string,heard?:{peers:string[],reply:string},
  result?:(job:Job)=>void,queued:(job:Job)=>void,sending:()=>void,previous?:Job}
export const statusLine=(job?:Job)=>{
  if(!job)return 'No requests on record.'
  const name=job.participants?.join(' and ')||job.recipient||'The agent'
  switch(job.phase){
    case 'done':return job.kind==='start_huddle'?job.reply:name+' replied. '+job.reply
    case 'queued':return 'Waiting for pickup by '+name+'.'
    case 'claimed':return 'The worker accepted the request for '+name+'. No verified result yet.'
    case 'unknown':return 'Delivery is uncertain. I will not resend automatically.'
    case 'cancelled':return 'Cancelled before pickup.'
    case 'draft':return 'The old draft was never sent.'
  }
}
export const sends=new Set(['message_agent','request_agent_task','start_huddle'])
// Validate attributed names as data. No prefix or phonetic recipient selection.
function named(text:string,name:string){
  const words=(s:string)=>s.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const a=words(text),b=words(name).join('')
  return a.some((_,i)=>a.slice(i,i+1).join('')===b||a.slice(i,i+2).join('')===b||
    a.slice(i,i+words(name).length).join('')===b)
}
// Operator guidance selects a specialist. Only a current, pinned outgoing
// relationship can authorize delivery, independently of the model.
export function assignedPeer(plan:Plan,policy?:Directory){
  if(plan.action!=='request_agent_task'||plan.targets.length!==1||!plan.assignment)return
  const evidence=assignments(policy)[plan.assignment-1]
  if(!evidence)return
  const [name]=plan.targets
  const agent=listAgents(policy).find(a=>a.name===name&&a.outgoing)
  if(!agent||agent.task===false)return
  if(evidence.peer?evidence.peer===name:named(evidence.text,name)||named(evidence.text,agent.label))return agent
}
export async function route(plan:Plan,box:Mailbox,live:Live|undefined,user:string,observed?:Directory){
  const {action,body,targets}=plan
  const policy=await box.directory?.()
  const agents=listAgents(policy)
  if(!live?.questionKey&&(action==='draft_reply'||action==='confirm_reply')){
    if(!live||live.source!=='mic'||!box.events)return 'No active question.'
    const q=await box.events.load(),e=active(q)
    if(!e||!policy?.incoming.includes(e.agent)||!live.current())return 'No active question.'
    if(action==='draft_reply'){
      if(targets.some(name=>name!==e.agent)||!body||body.length>220||!user.includes(body))return 'Nothing sent.'
      live.offer?.({key:e.key,agent:e.agent,text:body})
      return 'Reply to '+e.agent+'. '+body+' Say Confirm reply, or Cancel.'
    }
    const draft=live.draft
    if(draft?.key!==e.key||draft.agent!==e.agent||!answer(q,draft.key,draft.agent,draft.text))return 'No verified draft.'
    await box.events.save(q)
    return 'Reply ready for '+e.agent+'.'
  }
  if(live?.questionKey||action==='reply_to_agent'){
    if(!live?.questionKey||action!=='reply_to_agent'||!box.events||live.source!=='mic')return 'Nothing sent.'
    const q=await box.events.load(),e=active(q)
    if(!e||e.key!==live.questionKey||!policy?.incoming.includes(e.agent)||
      targets.some(x=>x!==e.agent)||!user.includes(body)||!live.current()||!answer(q,e.key,e.agent,body))
      return 'I could not verify that answer. Nothing sent.'
    await box.events.save(q)
    return 'Reply ready for '+e.agent+'.'
  }
  if(action==='list_agents'){
    if(!policy?.at)return 'The directory is unavailable.'
    const allowed=agents.filter(a=>a.outgoing)
    if(targets.length)return targets.map(name=>allowed.some(a=>a.name===name)?'Messaging is enabled for '+name+'.':'I cannot verify permission for that agent.').join(' ')
    return allowed.length?'You can contact '+allowed.map(a=>a.label).join(', ')+'.':'No messaging permissions are active.'
  }
  if(action==='get_task_status'){
    const {job}=await box.load()
    if(targets.some(x=>!job?.participants?.includes(x)&&job?.recipient!==x))return 'I have no current result for that agent.'
    if(job?.phase==='done'&&job.reply)live?.result?.(job)
    return statusLine(job)
  }
  if(action==='cancel')return 'I did not send a new request. Already accepted work may continue.'
  if(action==='clarify')return 'I didn’t catch the request. Could you say it again?'
  if(!sends.has(action))return
  if(!live||live.source!=='mic'||!live.current()||!policy?.at||!box.privateRoute)return 'I cannot verify a live connection. Nothing sent.'
  const room=action==='start_huddle'
  if(!body.trim()||body.length>220||!targets.length||(!room&&targets.length!==1)||
    new Set(targets).size!==targets.length)return 'Please specify the recipients and a short request.'
  if(agents.some(a=>!targets.includes(a.name)&&(named(user,a.name)||named(user,a.label))))
    return 'Please clarify who should receive the request. Nothing sent.'
  const assigned=assignedPeer(plan,policy)
  if(plan.assignment&&(!assigned||assignedPeer(plan,observed)?.name!==assigned.name||
     observed?.routing?.revision!==policy.routing?.revision||observed?.routing?.instructions!==policy.routing?.instructions))
    return 'I could not verify the current assignment. Nothing sent.'
  const participants=[]
  for(const name of targets){
    const agent=agents.find(a=>a.name===name)
    const binding=policy.bindings?.find(b=>b.name===name)
    const before=observed?.bindings?.find(b=>b.name===name)
    if(!agent?.outgoing||!binding||before?.pin!==binding.pin||room&&(!agent.huddle||before.huddle!==binding.huddle))
      return 'I could not verify the current permissions for every participant. Nothing sent.'
    if(assigned?.name!==name&&!named(user,name)&&!named(user,agent.label)&&!(targets.length===1&&live.heard?.peers.length===1&&live.heard.peers[0]===name))
      return 'Which agent did you mean?'
    const scope=action!=='message_agent'?taskScope(policy,binding):undefined
    if(action!=='message_agent'&&policy.organization&&(!scope||!observed||
       JSON.stringify(scope)!==JSON.stringify(taskScope(observed,before))))
      return 'I could not verify the task relationship. Nothing sent.'
    participants.push({name,pin:binding.pin,...(scope?{scope}:{}),...(room?{huddle:binding.huddle}:{})})
  }
  const message=JSON.stringify({v:2,action,participants,body})
  if(Buffer.byteLength(message)>880)return 'Please shorten the request or use fewer participants.'
  const {job,version}=await box.load()
  if(job&&['claimed','queued','unknown'].includes(job.phase))return statusLine(job)
  if(job&&live.previous?.id===job.id&&live.previous.message===message)return statusLine(job)
  if(!live.current()||!listAgents(policy).length)return 'The request expired. Nothing sent.'
  const next:Job={id:randomUUID(),phase:'queued',...(assigned&&policy.routing?{assignmentRevision:policy.routing.revision}:{}),kind:action,participants:targets,recipient:targets[0],message,at:Date.now()}
  live.sending()
  await box.save({job:next,version})
  live.queued(next)
  return 'Queued for '+targets.join(' and ')+'.'
}

export class ReceiptConflict extends Error {}
export async function workerAction(input:unknown,box:Mailbox){
  if(!input||typeof input!=='object'||!('op' in input))throw Error('invalid operation')
  const {job,version}=await box.load()
  if(!job||!box.privateRoute)return null
  if(input.op==='next'||input.op==='claim'){
    if(job.phase!=='queued'||!job.participants?.length)return null
    const policy=await box.directory?.()
    if(job.assignmentRevision!==undefined&&job.assignmentRevision!==policy?.routing?.revision)return null
    const envelope=JSON.parse(job.message)
    if(!listAgents(policy).length||envelope.v!==2||!sends.has(envelope.action)||!policy?.at||
       envelope.participants.length!==job.participants.length||
       !job.participants.every((name,i)=>policy.outgoing.includes(name)&&envelope.participants[i].name===name&&
         policy.bindings?.some(b=>b.name===name&&b.pin===envelope.participants[i].pin&&
         (envelope.action==='message_agent'||(!policy.organization&&!envelope.participants[i].scope)||
            (!!b.task&&JSON.stringify(taskScope(policy,b))===JSON.stringify(envelope.participants[i].scope)))&&
         (envelope.action!=='start_huddle'||b.huddle&&b.huddle===envelope.participants[i].huddle))))return null
    if(input.op==='next')return box.forwardSSH?{id:job.id,message:job.message,at:Math.floor(Date.now()/1000)}:null
    if(!('v' in input)||input.v!==2||!('id' in input)||input.id!==job.id||
       !('digest' in input)||input.digest!==createHash('sha256').update(job.message).digest('hex'))return null
    await box.save({job:{...job,phase:'claimed',at:Date.now()},version})
    return {id:job.id,v:2}
  }
  if(input.op!=='finish'||!('id' in input)||job.id!==input.id)throw new ReceiptConflict('unmatched job')
  const reply='reply' in input&&typeof input.reply==='string'?input.reply.trim().slice(0,1200):''
  if(job.phase==='unknown'&&!reply)return {ok:true}
  if(job.phase==='done'&&job.reply===reply){
    await box.save({job,version}) // repair an interrupted outbox publication
    return {ok:true}
  }
  if(job.phase!=='claimed')throw new ReceiptConflict('unmatched job')
  await box.save({job:{...job,phase:reply?'done':'unknown',message:'',reply,at:Date.now()},version})
  return {ok:true}
}
