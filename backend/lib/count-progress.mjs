// For deliberately spaced counts, match consecutive number words to
// separated voiced regions confirmed by the DAC. Never advance on text alone.
const small='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const word=n=>n<20?small[n]:tens[Math.floor(n/10)]+(n%10?' '+small[n%10]:'')
export class CountProgress {
  last=0
  target=0
  running=false
  stopped=false
  settling=false
  request=''
  provisional=false
  rendered=new Map()
  uncertain=false
  resetSegment(){
    this.uncertain=false
    this.provisional=false
    this.settling=false
    this.rendered.clear()
    this.transcript=''
    this.offeredEnd=-100
    this.offering=null
    this.words=[]
    this.frames=0
    this.start=this.last+1
  }
  startAt(first,target){
    this.last=first-1
    this.target=target
    this.running=true
    this.stopped=false
    this.resetSegment()
    return first
  }
  resume(){
    if(!this.uncertain&&this.last&&(!this.target||this.last<this.target))return this.startAt(this.last+1,this.target)
  }
  input(delta){
    if(this.stopped&&/[\p{L}\p{N}]/u.test(delta)){
      this.stopped=this.running=this.settling=false
      this.last=this.target=0
      this.rendered.clear()
    }
    if(this.provisional&&this.frames>=7&&delta.trim()){
      this.running=this.provisional=false
      this.rendered.clear()
    }
  }
  output(delta){
    // A clipped initial request can still yield a correctly spoken count.
    // Tentatively follow a number-only sequence. It cannot issue commands
    // or create a checkpoint on the strength of the transcript alone.
    if(!this.running&&!this.last&&/^\s*(?:one|1)\b/i.test(delta)){
      this.resetSegment()
      this.running=this.provisional=true
    }
    if(!this.running)return
    this.transcript=(this.transcript+delta).slice(0,2000)
    if(this.provisional){
      const tokens=this.transcript.toLowerCase().match(/[a-z]+|[0-9]+/g)??[]
      if(tokens.slice(0,3).some((t,i)=>t!==small[i+1]&&t!==String(i+1))){
        this.running=this.provisional=false
        this.rendered.clear()
      }else if(tokens.length>=3)this.provisional=false
    }
  }
  firstNumber(){
    const tokens=this.transcript.toLowerCase().match(/[a-z]+|[0-9]+/g)??[]
    for(const [i,t] of tokens.entries()){
      if(/^\d{1,2}$/.test(t))return Number(t)
      const n=small.indexOf(t)
      if(n>=0)return n
      const d=tens.indexOf(t)
      if(d>=2&&tokens[i+1]){
        const u=small.indexOf(tokens[i+1])
        return d*10+(u>0&&u<10?u:0)
      }
    }
  }
  // Check before releasing the next frame. The final word may have a
  // quiet consonant or multiple syllables. Use the same inter-word gap
  // as offer(), without fabricating a receipt or flushing the badge DAC.
  boundary(seq){
    if(this.stopped)return true
    if(!this.running||this.provisional||!this.target||seq-this.offeredEnd<=9)return false
    const needed=this.target-this.start+1
    if(needed<1||this.words.length<needed||this.words.filter(w=>w.frames>=7).length<needed)return false
    const text=' '+this.transcript.toLowerCase().replace(/[^a-z0-9]+/g,' ')+' '
    let offset=0
    for(let n=this.start;n<=this.target;n++){
      const m=new RegExp(' (?:'+word(n)+'|'+n+') ').exec(text.slice(offset))
      if(!m)return false
      offset+=m.index+m[0].length-1
    }
    this.stopped=true
    return true
  }
  offer(seq,flags,pcm){
    if(!this.running||!(flags&1))return
    let energy=0
    for(let i=0;i<960;i+=2)energy+=pcm.readInt16LE(i)**2
    if(energy<=480*130**2)return
    // Keep an offered length per paced word. An interruption can arrive
    // after a syllable but before the last queued frames reach the DAC.
    if(seq-this.offeredEnd>9){
      if(this.words.length>=99)return
      this.offering={frames:0,heard:0,energy:0,played:0,waiting:new Map()}
      this.words.push(this.offering)
    }
    this.offeredEnd=seq
    const region=this.offering
    region.energy+=energy
    this.rendered.set(seq,{region,index:region.frames++,energy})
  }
  observe(seq,control){
    if(!this.running&&!this.settling)return
    const age=control>>>1
    const receipt=age&&this.rendered.get(seq-age)
    if(receipt){
      this.rendered.delete(seq-age)
      const {region,index,energy}=receipt
      // A late prefix can unlock an already acknowledged suffix. Never
      // credit a hole, or count a replay of the same region index twice.
      if(index>=region.heard)region.waiting.set(index,energy)
      const before=region.heard
      while(region.waiting.has(region.heard)){
        region.played+=region.waiting.get(region.heard)
        region.waiting.delete(region.heard++)
      }
      if(before!==region.heard){
        this.frames=region.heard
        if(this.settling)this.checkpoint()
      }
    }
    this.rendered.delete(seq-254)
  }
  interrupt(){
    this.stopped=false
    this.request=''
    if(!this.running||this.provisional){this.running=this.provisional=false;return}
    this.running=false
    this.settling=true
    return this.checkpoint()
  }
  checkpoint(){
    const text=' '+this.transcript.toLowerCase().replace(/[^a-z0-9]+/g,' ')+' '
    let offset=0,n=this.start
    this.uncertain=false
    for(const {frames,heard,energy,played,waiting} of this.words){
      // A very short isolated sound cannot represent a paced number.
      if(frames<5)continue
      // Estimate the resume point only. Never change delivery receipts.
      // Permit a missing quiet tail only after most of the word AND
      // at least 90% of its energy were submitted to the speaker.
      if(n>=100||heard<7||(10*heard<9*frames&&
          (4*heard<3*frames||10*played<9*energy))){
        // Later receipts inside this word prove a hole, not a clean cut.
        this.uncertain=waiting.size>0
        break
      }
      const index=text.slice(offset).search(new RegExp(' (?:'+word(n)+'|'+n+') '))
      if(index<0){this.uncertain=true;break}
      offset+=index+1
      this.last=n++
    }
    if(!this.uncertain&&this.last&&this.last<(this.target||99))return this.last+1
  }
}
