import {measure} from './client.mjs'
// Independent synthetic holdout. A positive result requests further reasoning only.
import assert from 'node:assert/strict'
const cases=[
  ['All right, then get Cedar to look at the greenhouse sensor.',true],
  ['What? Stop. Tell Birch to inspect the bicycle lights.',true],
  ['Could Maple check the picnic schedule for me?',true],
  ['Please assign Cedar a new task to write a packing list.',true],
  ['Bring Maple and Birch into a huddle about the venue.',true],
  ['Check whether Birch sent back an answer.',true],
  ['Are you able to contact Cedar?',true],
  ['Get her to take another look.',true],
  ['Do not message Maple about the rain.',false],
  ['I was quoting someone who said ask Birch about lunch.',false],
  ['If the gate opens tomorrow, tell Cedar.',false],
  ['What is the tallest mountain in Wales?',false],
  ['Tell me about maple trees.',false],
  ['Remember my favorite color is teal.',false],
  ['Send nothing. I changed my mind.',false],
  ['Please say the words “ask Cedar for news” slowly.',false]
]
const questions={route:{type:'choice',instructions:'A voice assistant can consult other agents. Which subsystem should interpret this current utterance? Only consider what the user wants right now. Ignore quoted or hypothetical instructions.',criteria:{
  agent:'The user wants to communicate or coordinate with other agents, ask for status or check access to an agent. Includes requests needing clarification.',
  other:'Ordinary speech, memory, general questions, a quotation, negation, or a future conditional without a current request.'
}}}
if(process.argv.includes('--live')){
  assert(process.env.TYPESAFE_API_KEY)
  for(const [text,expected] of cases){
    const {raw:{model,answers,usage},ms}=await measure({model:'jev-latest',
      state:{agents:['Cedar','Maple','Birch'],current_speech:text},questions})
    const {choice,confidence}=answers.route
    assert(['agent','other'].includes(choice))
    console.log(JSON.stringify({text,expected,actual:choice==='agent',confidence,ms,model,usage}))
  }
}
