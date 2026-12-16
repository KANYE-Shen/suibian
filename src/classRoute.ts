import {type Invitation,demoUrl,reportPath} from './invitation.ts'

const encoder=new TextEncoder()
const allowed=/^https:\/\/[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.trycloudflare\.com$/
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const base64=(v:Uint8Array)=>btoa(String.fromCharCode(...v))

// Only the holder of the original, verified invitation can open the bundled route.
// The replacement is bound to that invitation's hostname and expiry.
async function routeKey(invite:Invitation){
  const key=await crypto.subtle.importKey('raw',encoder.encode(invite.proof),'HKDF',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(invite.origin),
    info:encoder.encode('focus-route/1/'+invite.expires)},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function sealRoute(invite:Invitation,origin:string){
  if(!allowed.test(origin)||invite.expires<=Date.now())throw Error('Invalid recovery route')
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await routeKey(invite),encoder.encode(origin))
  return {expires:invite.expires,iv:base64(iv),data:base64(new Uint8Array(data))}
}
type SealedRoute=Awaited<ReturnType<typeof sealRoute>>
export type RouteFile=SealedRoute&{standby?:SealedRoute}
export async function openRoute(invite:Invitation,sealed?:SealedRoute){
  if(invite.expires<=Date.now()||sealed?.expires!==invite.expires)return null
  try{
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(sealed.iv)},await routeKey(invite),bytes(sealed.data))
    const origin=new TextDecoder().decode(raw)
    return allowed.test(origin)&&origin!==invite.origin?origin:null
  }catch{return null}
}

export const transport={method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'} as const
// A tab may predate the current tunnel. Ask Pages for the latest sealed address
// only after a failed probe. Never send the invite, the page URL or trial data.
async function latestRoutes(signal:AbortSignal):Promise<RouteFile|undefined>{
  try{
    const response=await fetch(demoUrl+'invite-recovery.json?t='+Date.now(),{
      ...transport,method:'GET',mode:'same-origin',signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])})
    if(response.ok)return await response.json()
  }catch{signal.throwIfAborted()}
}

// Check the same CORS and TLS path with an empty payload. The gateway validates
// the invitation, then rejects {} before reserving quota or contacting the model.
export async function classEndpoint(invite:Invitation,bundled:RouteFile,headers:Headers,signal:AbortSignal){
  async function probe(origin:string){
    if(invite.expires<=Date.now())throw Error('expired')
    signal.throwIfAborted()
    let data,response
    try{
      response=await fetch(origin+reportPath,{...transport,headers,body:'{}',
        signal:AbortSignal.any([signal,AbortSignal.timeout(4500)])})
      data=await response.json()
    }catch{
      signal.throwIfAborted()
      return null
    }
    if(response.status===400&&data?.error==='input')return origin+reportPath
    if(data?.error==='expired')throw Error('expired')
    return null
  }
  const first=await openRoute(invite,bundled)??invite.origin
  const ready=await probe(first)
  if(ready)return ready
  const latest=await latestRoutes(signal)
  const candidates=new Set([
    await openRoute(invite,latest),
    await openRoute(invite,latest?.standby),
    await openRoute(invite,bundled.standby),
    invite.origin,
  ])
  candidates.delete(null)
  candidates.delete(first)
  // If there is only one address, allow one empty retry for a transient reset.
  if(!candidates.size)candidates.add(first)
  for(const origin of candidates){
    if(!origin)continue
    const endpoint=await probe(origin)
    if(endpoint)return endpoint
  }
  if(invite.expires<=Date.now())throw Error('expired')
  throw Error('unreachable')
}
