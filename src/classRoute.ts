import {type Invitation,reportPath} from './invitation.ts'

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
export async function openRoute(invite:Invitation,sealed:Awaited<ReturnType<typeof sealRoute>>){
  if(invite.expires<=Date.now()||sealed.expires!==invite.expires)return null
  try{
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(sealed.iv)},await routeKey(invite),bytes(sealed.data))
    const origin=new TextDecoder().decode(raw)
    return allowed.test(origin)&&origin!==invite.origin?origin:null
  }catch{return null}
}

export const transport={method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'} as const
// Check the same CORS and TLS path with an empty payload. The gateway validates
// the invitation, then rejects {} before reserving quota or contacting the model.
export async function classEndpoint(invite:Invitation,recovery:string|null,headers:Headers,signal:AbortSignal){
  for(const origin of [recovery??invite.origin,invite.origin]){
    if(invite.expires<=Date.now())throw Error('expired')
    signal.throwIfAborted()
    let data,response
    try{
      response=await fetch(origin+reportPath,{...transport,headers,body:'{}',
        signal:AbortSignal.any([signal,AbortSignal.timeout(4500)])})
      data=await response.json()
    }catch{
      signal.throwIfAborted()
      continue
    }
    if(response.status===400&&data?.error==='input')return origin+reportPath
    if(data?.error==='expired')throw Error('expired')
  }
  throw Error('unreachable')
}
