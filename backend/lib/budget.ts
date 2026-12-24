import {blob} from './store.ts'
type Line={model:string,usd:number,final?:boolean,[key:string]:unknown}
type Entry={id:string,feature:string,workspace:string,at:number,reserved:number,execution?:string,status?:'pending'|'held'|'settled',lines?:Line[],charge?:number}
type State={version?:string,entries:Entry[]}
const limit=10_000_000 // integer microdollars, global, no periodic reset
export const prices={decision:10000,live:600000,profile:1000000,review:100000,tts:50000,turn:500000}
function committed(data:State){
  return data.entries.reduce((n,x)=>{
    const amount=x.charge??x.reserved
    if(!Number.isSafeInteger(amount)||amount<0||!Number.isSafeInteger(n+amount))
      throw Error('Invalid budget record')
    return n+amount
  },0)
}
export function summary(data:State,workspace:string){
  const used=committed(data)
  const entries=data.entries.filter(x=>x.workspace===workspace).map(({workspace,...x})=>x)
  const totals:Record<string,number>={}
  for(const entry of entries)for(const l of entry.lines??[]){
    if(entry.execution){
      const key='execution/'+entry.execution
      totals[key]=(totals[key]??0)+l.usd
    }
    const feature=l.feature==='recovery'&&entry.feature==='live'?'recovery':entry.feature
    for(const k of ['model/'+l.model,'feature/'+feature,'session/'+entry.id])totals[k]=(totals[k]??0)+l.usd
  }
  return {limitUSD:limit/1e6,remainingUSD:Math.max(0,limit-used)/1e6,entries,estimatedUSD:totals}
}
export const ledger=()=>blob<State>('minute/account/budget-v1.json',()=>({entries:[]}))
export async function reserve(workspace:string,feature:keyof typeof prices,store=ledger()){
  const reserved=prices[feature],id=crypto.randomUUID(),at=Date.now()
  const state=await store.load()
  if(!reserved||state.entries.length>=3000||committed(state)+reserved>limit||
    state.entries.filter(x=>x.charge===undefined&&at-x.at<210000).length>=4)throw Error('Budget unavailable')
  const execution=process.env.VERCEL_DEPLOYMENT_ID||'local'
  state.entries.push({id,feature,workspace,at,reserved,execution,status:'pending'})
  await store.save(state)
  return async(lines:Line[],complete=true)=>{
    if(!lines.every(x=>Number.isFinite(x.usd)&&x.usd>=0))throw Error('Invalid usage')
    for(let i=0;i<3;i++){
      const latest=await store.load()
      const entry=latest.entries.find(x=>x.id===id)
      if(!entry)throw Error('Reservation unavailable')
      if(entry.charge!==undefined)return
      entry.lines=lines.map((row,i)=>({...row,requestId:id+'/'+(i+1)}))
      const estimated=Math.ceil(lines.reduce((sum,x)=>sum+x.usd,0)*1e6)
      if(!Number.isSafeInteger(estimated))throw Error('Invalid estimate')
      const reconciled=complete&&lines.length&&lines.every(x=>x.final!==false)
      entry.status=reconciled?'settled':'held'
      entry.charge=reconciled?estimated:Math.max(estimated,reserved)
      try{await store.save(latest);return}catch{if(i===2)throw Error('Reservation held')}
    }
  }
}
