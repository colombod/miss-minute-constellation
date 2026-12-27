import {blob} from './store.ts'
import {setTimeout as delay} from 'node:timers/promises'

type Origin={kind?:string,participants?:string[]}
type Item=Origin&{key:string,at:number,text?:string}
type Queue={items:Item[],closed:string[]}
export const outbox=(id:string)=>blob<Queue>('minute/outbox/'+id+'.json',()=>({items:[],closed:[]}))
export const next=(q:Queue)=>q.items.find(x=>x.text)
export function change(q:Queue,key:string,action:'begin'|'finish'|'ack'|'supersede',text?:string,origin?:Origin){
  if(q.closed.includes(key))return false
  const i=q.items.findIndex(x=>x.key===key)
  if(action==='ack'&&next(q)?.key!==key)return false
  if(action==='begin'||action==='finish'){
    if(i>=0&&(q.items[i].text||action==='begin'))return false
    const item={...origin,key,at:Date.now(),text}
    if(i>=0)q.items.splice(i,1)
    q.items.push(item)
  }else{
    if(i>=0)q.items.splice(i,1)
    q.closed=[...q.closed,key].slice(-128)
  }
  return true
}
export async function update(id:string,...args:Parameters<typeof change> extends [Queue,...infer A]?A:never){
  for(let n=0;;n++){
    const store=outbox(id),q=await store.load()
    // A lost ACK response can be replayed after another client closed this item.
    // Only the same terminal key is idempotent. Never consume a different item.
    if(!change(q,...args))return args[1]==='ack'&&q.closed.includes(args[0])
    try{await store.save(q);return true}
    catch(e){if(n>=4)throw e;await delay(80*(1+n))}
  }
}
