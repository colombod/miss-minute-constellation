// Offline by default. --live calls Responses on synthetic text only.
import assert from 'node:assert/strict'
import {decide} from '../lib/decision.mjs'
const directory=[{name:'Robin',label:'Robin Fox',outgoing:true,huddle:true},
  {name:'Sky',label:'Sky',outgoing:true,huddle:true}]
const heard={peers:['Robin'],reply:'Robin suggested checking the two lighthouse logs for updates.'}
const cases=[
  ['Stop. What color is the sky on a clear day?','conversation',[]],
  ['What color is grass?','conversation',[]],
  ['What color is the sky?','conversation',[],heard],
  ['Stop. What is the capital of France?','conversation',[],heard],
  ['Could Robin Fox check the lighthouse logs for changes?','request_agent_task',['Robin']],
  ['Then tell him to go ahead and check them.','request_agent_task',['Robin'],heard],
  ['What? Stop. Tell Robin Fox, ask Robin Fox to check the logs.','request_agent_task',['Robin']],
  ['Bring Sky and Robin together for a huddle on the tides.','start_huddle',['Robin','Sky']],
  ['Tell Sky hello.','message_agent',['Sky']],
  ['Tell him to check them.','clarify',[]],
  ['Tell Robbin to reply ready.','clarify',[]],
  ['Do not tell Sky to start.',['conversation','cancel'],[]],
  ['If it rains tomorrow, ask Sky to fetch a coat.',['conversation','clarify','cancel'],[]],
  ['Translate “Tell Robin to go” into French.',['conversation','reason'],[]],
  ['Who can you talk to?','list_agents',[]],
  ['What did he say?','get_task_status',null,heard],
  ['What is a lighthouse?',['conversation','reason'],[]],
  ['Remember my clock theme is mist.','remember',[]],
  ['What is my clock theme?','recall_memory',[]],
  ['Forget my clock theme.','forget_memory',[]]
]
if(process.argv.includes('--live')){
  let passed=0
  for(const [user,expected,targets,heard] of cases){
    const plan=await decide({user,directory,heard},()=>{})
    const ok=[expected].flat().includes(plan.action)&&(!targets||JSON.stringify(plan.targets.sort())===JSON.stringify(targets))
    if(ok)passed++
    else console.log('Mismatch',cases.findIndex(c=>c[0]===user),plan.action,plan.targets)
  }
  console.log('Matched',passed,'of',cases.length)
  assert.equal(passed,cases.length)
}
