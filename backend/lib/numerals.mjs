import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const bank=readFileSync(new URL('./numerals.pcm',import.meta.url))
if(bank.length!==99*48000||createHash('sha256').update(bank).digest('hex')!==
    'b4dd1965c33f5cb009fb3f82b89c463a257675c16c1d09f37f1f0a1381d450c0')throw Error('Invalid numeral bank')

export class Numerals {
  target=0
  plan(turn,count){
    if(turn.action==='paced_count'&&Number.isInteger(turn.number)&&turn.number>0&&turn.number<=99)
      return {first:1,target:turn.number}
    if(turn.action==='resume_count'&&this.target&&!count.uncertain&&count.last&&count.last<this.target)
      return {first:count.last+1,target:this.target}
  }
  begin(plan,count){
    this.target=plan.target
    count.startAt(plan.first,plan.target)
    let n=plan.first
    return ()=>{
      if(n>plan.target)return
      const value=n++
      return {text:String(value)+' ',pcm:bank.subarray((value-1)*48000,value*48000)}
    }
  }
}
