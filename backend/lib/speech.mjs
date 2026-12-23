import {speakerPeak} from './ima.mjs'

// Adaptive Live calls supply audio already filtered by the speech gate.
export class Playback {
  gain=1
  remaining=0
  active=0

  observe(input,speaking){
    if(!speaking){
      this.active=this.remaining=0
      this.gain=1
      return
    }
    let power=0,peak=0
    for(const sample of input){
      power+=sample*sample
      peak=Math.max(peak,Math.abs(sample))
    }
    const rms=Math.sqrt(power/input.length)
    this.active=rms>=90 && peak<12*rms?this.active+1:0
    if(this.active>=3)this.remaining=9
    else if(this.remaining)this.remaining--
  }

  apply(audio){
    const target=this.remaining ? .35 : 1
    if(this.gain===target)return
    // Ramp rather than stepping the DAC level. The host passes the actual
    // attenuated output to the echo canceller on the following USB frame.
    const delta=target<this.gain?-.65/480:.65/2400
    for(let i=0;i<audio.length;i+=2){
      this.gain=delta<0?Math.max(target,this.gain+delta):Math.min(target,this.gain+delta)
      audio.writeInt16LE(Math.round(audio.readInt16LE(i)*this.gain),i)
    }
  }
}

// Prevent the highest-energy syllables from overloading the badge mic.
// Hold gain across frames to avoid sharp steps and release over ~200 ms.
export class SpeakerLimit {
  gain=1
  apply(audio){
    let energy=0,peak=0
    for(let i=0;i<960;i+=2){
      const v=audio.readInt16LE(i)
      energy+=v*v;peak=Math.max(peak,Math.abs(v))
    }
    const wanted=Math.min(1,2050/Math.sqrt(energy/480),speakerPeak/peak)
    const target=Math.min(wanted,this.gain+.08)
    if(this.gain===1&&target===1)return
    const frames=target<this.gain?48:480
    for(let j=0;j<480;j++){
      const g=this.gain+(target-this.gain)*Math.min(1,(j+1)/frames)
      audio.writeInt16LE(Math.round(audio.readInt16LE(j*2)*g),j*2)
    }
    this.gain=target
  }
}
