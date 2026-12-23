const steps=[7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767]
const adjust=[-1,-1,-1,-1,2,4,6,8]
export const speakerPeak=7200

function reconstruct(pred,step,code){
  const diff=(step>>3)+(code&4?step:0)+(code&2?step>>1:0)+(code&1?step>>2:0)
  return Math.max(-32768,Math.min(32767,pred+(code&8?-diff:diff)))
}

// Same independent blocks as firmware/main/ima.hpp.
export function convert(src,encode){
  if(src.length!==(encode?961:244)||(!encode&&src[3]>88))throw Error('Invalid audio block')
  const dst=Buffer.alloc(encode?244:961)
  src.copy(dst,0,0,3)
  let pred=src.readInt16LE(1),idx=encode?0:src[3]
  if(encode){
    const delta=Math.abs(src.readInt16LE(3)-pred)
    while(idx<88&&steps[idx]<delta)idx++
    dst[3]=idx
  }
  for(let i=0;i<479;i++){
    const step=steps[idx],off=4+(i>>1),shift=(i%2)*4
    let code
    if(encode){
      const d=src.readInt16LE(3+2*i)-pred
      code=(d<0?8:0)|Math.min(7,Math.floor(Math.abs(d)*4/step))
      dst[off]|=code<<shift
    }else code=(src[off]>>shift)&15
    pred=reconstruct(pred,step,code)
    idx=Math.max(0,Math.min(88,idx+adjust[code&7]))
    if(!encode)dst.writeInt16LE(pred,3+2*i)
  }
  return dst
}

// The step chosen for one sample controls the range available for the
// next. A short lookahead avoids large errors at sudden consonant onsets.
// Nothing carries over to the next independently decodable 20 ms packet.
function boundedBlock(src){
  const dst=Buffer.alloc(244)
  dst[0]=src[0]
  let pred=Math.max(-speakerPeak,Math.min(speakerPeak,src.readInt16LE(1)))
  dst.writeInt16LE(pred,1)
  let idx=0,delta=0
  // A nearly flat first pair can precede a steep attack.
  for(let i=3;i<=15;i+=2)delta=Math.max(delta,Math.abs(src.readInt16LE(i)-src.readInt16LE(i-2)))
  while(idx<88&&steps[idx]<delta)idx++
  dst[3]=idx
  for(let i=0;i<479;i++){
    const x=src.readInt16LE(3+2*i),step=steps[idx]
    const next=i<478?src.readInt16LE(5+2*i):x
    let chosen=0,best=Infinity
    for(let code=0;code<16;code++){
      const y=reconstruct(pred,step,code)
      if(Math.abs(y)>speakerPeak)continue
      const nextStep=steps[Math.max(0,Math.min(88,idx+adjust[code&7]))]
      const range=(nextStep>>3)+nextStep+(nextStep>>1)+(nextStep>>2)
      const excess=Math.max(0,Math.abs(next-y)-range)
      const cost=(x-y)**2+excess**2
      if(cost<best){best=cost;chosen=code}
    }
    pred=reconstruct(pred,step,chosen)
    idx=Math.max(0,Math.min(88,idx+adjust[chosen&7]))
    dst[4+(i>>1)]|=chosen<<((i%2)*4)
  }
  return dst
}

function error(src,wire){
  const decoded=convert(wire,false)
  let peak=0,total=0,worst=0
  for(let i=1;i<961;i+=2){
    const value=decoded.readInt16LE(i)
    const diff=Math.abs(value-src.readInt16LE(i))
    peak=Math.max(peak,Math.abs(value))
    total+=diff*diff
    worst=Math.max(worst,diff)
  }
  return {peak,total,worst}
}

// Live speaker output only. Keep the original encoding unless it exceeds
// the playback ceiling or the alternative improves both error measures.
export function speakerBlock(src){
  const original=convert(src,true)
  if(!(src[0]&1))return original
  const a=error(src,original)
  if(!a.total&&a.peak<=speakerPeak)return original
  const candidate=boundedBlock(src)
  if(a.peak>speakerPeak)return candidate
  const b=error(src,candidate)
  return b.total<=a.total&&b.worst<=a.worst?candidate:original
}
