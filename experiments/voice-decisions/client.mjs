export async function measure(request){
  const start=Date.now()
  const response=await fetch('https://api.typesafe.ai/v1/systemone',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{Authorization:'Bearer '+process.env.TYPESAFE_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(request)})
  if(!response.ok)throw Error('TypeSafe HTTP '+response.status)
  const raw=await response.json()
  return {raw,ms:Date.now()-start}
}
