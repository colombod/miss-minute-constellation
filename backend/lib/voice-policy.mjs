// One versioned profile for offline calibration. Never sourced from speech.
export const policy=Object.freeze({
  onset:.85, windows:3, sustain:.35, preRoll:12, duplexPreRoll:60, agreement:10, hold:10, rearm:55,
  tail:30, maxPause:150, gain:11, sealMs:1750, quietMs:800, ackMs:800,
  // Keep individual speech requests below the short notification size.
  // This bounds each verified audio buffer, not the duration of peer work.
  readbackChars:180,
  resultPollMs:2500, idleMs:60000, referenceLimit:254, echoDelayMs:5
})

// Sequence is scoped to one authenticated WebSocket, never reset on a cut.
// Age is relative to the badge tick, not to the latest packet seen on the wire.
export class RenderReceipts {
  seq=0
  pending=new Set()
  sent=false
  gap=false
  reset(){
    this.pending.clear()
    this.sent=this.gap=false
  }
  observe(control){
    if(control&1)this.reset()
    const age=control>>>1
    if(age)this.pending.delete(this.seq-age)
    if(this.pending.delete(this.seq-policy.referenceLimit))this.gap=true
  }
  offer(flags){
    if(flags&8)this.reset()
    if(flags&1){this.pending.add(this.seq);this.sent=true}
    this.seq++
  }
  get delivered(){return this.sent&&!this.gap&&!this.pending.size}
}
