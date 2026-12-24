import {createHmac,randomUUID} from 'node:crypto'
import {defineTool} from 'eve/tools'
import {z} from 'zod'

export default defineTool({
  description:'List the current workspace’s Constellation peers, messaging permissions and Huddle enrollment. This never sends work.',
  inputSchema:z.strictObject({}),
  async execute(_,ctx){
    const caller=ctx.session.auth.current
    const key=process.env.MINUTE_EVE_SIGNING_KEY
    if(!key||caller?.principalType!=='user'||caller.issuer!=='miss-minute-constellation-agent'||
       !/^[a-f0-9]{32}$/.test(caller.principalId))throw Error('Missing workspace')
    const protocolVersion='2025-06-18'
    const call=async(method:string,params:object)=>{
      const notification=method==='notifications/initialized'
      const id=randomUUID()
      const body='minute-eve-v1.'+caller.principalId+'.'+Math.floor(Date.now()/1000)
      const sig=createHmac('sha256',key).update(body+'\nlist_agents').digest('hex')
      const response=await fetch('https://miss-minute-constellation-agent.vercel.app/api/events',{
        method:'POST',redirect:'error',headers:{authorization:'Bearer '+body+'.'+sig,
          'content-type':'application/json','mcp-protocol-version':protocolVersion,accept:'application/json, text/event-stream'},
        body:JSON.stringify({jsonrpc:'2.0',id:notification?undefined:id,method,params})})
      if(!response.ok)throw Error('Directory unavailable')
      if(notification&&response.status===202)return
      const frame=await response.json()
      if(frame.id!==id||!frame.result||frame.result.isError)throw Error('Unverified discovery')
      return frame.result
    }
    const server=await call('initialize',{protocolVersion,capabilities:{},clientInfo:{name:'minute-eve',version:'1'}})
    if(server.protocolVersion!==protocolVersion||!server.capabilities?.tools)throw Error('Unsupported discovery')
    await call('notifications/initialized',{})
    const result=await call('tools/call',{name:'list_agents',arguments:{}})
    const {agents,asOf}=z.object({
      asOf:z.number(),agents:z.array(z.object({name:z.string(),label:z.string(),
        incoming:z.boolean(),outgoing:z.boolean(),huddle:z.boolean()}))
    }).parse(result.structuredContent)
    return {visibleCount:agents.length,outgoingCount:agents.filter(a=>a.outgoing).length,
      incomingCount:agents.filter(a=>a.incoming).length,huddleCount:agents.filter(a=>a.huddle).length,
      asOf,agents}
  }
})
