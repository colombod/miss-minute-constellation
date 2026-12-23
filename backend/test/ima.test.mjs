import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {SpeakerLimit} from '../lib/speech.mjs'
import {convert,speakerBlock,speakerPeak} from '../lib/ima.mjs'
import {execFileSync} from 'node:child_process'
test('IMA block flags, silence, error bounds and firmware parity',()=>{
  const inputs=[],expected=[]
  for(let n=0;n<256;n++){
    const block=Buffer.alloc(961)
    block[0]=n
    for(let i=0;i<480;i++)block.writeInt16LE(Math.round(18000*Math.sin(i*n/1000)),1+i*2)
    const wire=convert(block,true),decoded=convert(wire,false)
    assert.equal(wire.length,244)
    assert.equal(decoded[0],n)
    if(!n)assert.deepEqual(decoded,block)
    let error=0
    for(let i=1;i<961;i+=2)error+=(block.readInt16LE(i)-decoded.readInt16LE(i))**2
    assert.ok(Math.sqrt(error/480)<650)
    inputs.push(block)
    expected.push(wire,decoded)
  }
  if(process.env.IMA_TEST)assert.deepEqual(execFileSync(process.env.IMA_TEST,{input:Buffer.concat(inputs)}),Buffer.concat(expected))
  assert.throws(()=>convert(Buffer.alloc(244,99),false))
})

function measure(src,decoded){
  let peak=0,squared=0,worst=0
  for(let i=1;i<961;i+=2){
    const value=decoded.readInt16LE(i),diff=value-src.readInt16LE(i)
    squared+=diff*diff
    worst=Math.max(worst,Math.abs(diff))
    peak=Math.max(peak,Math.abs(value))
  }
  return {peak,squared,worst}
}

test('Live speaker blocks preserve control bits, silence and the decoded peak limit',()=>{
  assert.equal(speakerPeak,7200)
  for(let flags=0;flags<256;flags++){
    const src=Buffer.alloc(961)
    src[0]=flags
    assert.deepEqual(convert(speakerBlock(src),false),src)
    for(let i=0;i<480;i++){
      if(i%17===flags%17||flags>200)src.writeInt16LE(i%2?-32768:32767,1+i*2)
    }
    const wire=speakerBlock(src)
    assert.equal(wire.length,244)
    assert.equal(wire[0],flags)
    assert.equal(wire[243]>>4,0)
    if(flags&1)assert.ok(measure(src,convert(wire,false)).peak<=speakerPeak)
    else assert.deepEqual(wire,convert(src,true))
  }
})

test('Live speech at the firmware decoder stays within the ceiling and reduces transient errors',()=>{
  const packets=[],expected=[]
  let overshoots=0,before=0,after=0,largeBefore=0,largeAfter=0
  for(const clip of ['question','theme','hands-free-question','reply','notice']){
    const wav=readFileSync(new URL('../../qualification/results/constellation/'+clip+'.wav',import.meta.url))
    assert.equal(wav.toString('ascii',36,40),'data')
    const limiter=new SpeakerLimit()
    for(let i=44;i+960<=wav.length;i+=960){
      const src=Buffer.concat([Buffer.of(3),wav.subarray(i,i+960)])
      limiter.apply(src.subarray(1))
      const wire=speakerBlock(src),decoded=convert(wire,false)
      const a=measure(src,convert(convert(src,true),false)),b=measure(src,decoded)
      assert.ok(b.peak<=speakerPeak)
      if(a.peak>speakerPeak)overshoots++
      else assert.ok(b.worst<=a.worst&&b.squared<=a.squared)
      before+=a.squared
      after+=b.squared
      if(a.worst>1000)largeBefore++
      if(b.worst>1000)largeAfter++
      packets.push(wire)
      expected.push(decoded)
    }
  }
  assert.ok(overshoots>0&&after<before&&largeAfter<largeBefore)
  if(process.env.IMA_TEST){
    const pcm=execFileSync(process.env.IMA_TEST,['--decode'],{input:Buffer.concat(packets),maxBuffer:packets.length*961+1})
    assert.deepEqual(pcm,Buffer.concat(expected))
  }
})
