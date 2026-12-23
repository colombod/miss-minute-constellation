import {eveChannel} from 'eve/channels/eve'
import type {AuthFn} from 'eve/channels/auth'
import {verifyCaller} from '../../identity.ts'

const badge:AuthFn<Request> = async request => {
  const path=new URL(request.url).pathname
  const stream=/^\/eve\/v1\/session\/([^/]+)\/stream$/.exec(path)
  const scope=request.method==='POST'&&path==='/eve/v1/session'?'create':
    request.method==='GET'&&stream?'stream:'+decodeURIComponent(stream[1]):null
  if(!scope)return null
  const id=verifyCaller(request.headers.get('authorization'),process.env.MINUTE_EVE_SIGNING_KEY,scope)
  if(!id)return null
  return {authenticator:'minute',issuer:'miss-minute-constellation-agent',principalType:'user',
    principalId:id,subject:id,attributes:{}}
}
export default eveChannel({auth:[badge]})
