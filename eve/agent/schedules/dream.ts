import {defineSchedule} from 'eve/schedules'
import {createHmac} from 'node:crypto'

export default defineSchedule({
  cron:'0 13,23 * * *',
  timezone:'Europe/Rome',
  async run(){
    const key=process.env.MINUTE_EVE_SIGNING_KEY
    if(!key||key.length<40)throw Error('Missing signing key')
    const stamp=String(Date.now())
    const signature=createHmac('sha256',key).update('minute-review-v1/'+stamp+'/all').digest('hex')
    const res=await fetch('https://miss-minute-constellation-agent.vercel.app/api/dream',{
      method:'POST',headers:{authorization:'Bearer '+stamp+'.all.'+signature},
      redirect:'error',signal:AbortSignal.timeout(55000)
    })
    if(!res.ok)throw Error('Review failed '+res.status)
  }
})
