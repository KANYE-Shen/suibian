import {createContext,useEffect,useState} from 'react'
import {demoUrl,reportPath,verifyInvitation,type Invitation} from './invitation.ts'
import publicKey from './invite-public.json'
import recovery from './invite-recovery.json'
import {openRoute,classEndpoint,transport} from './classRoute.ts'
import type {ReportInput} from './ai.ts'

export type Access={kind:'local'|'preview'|'expired'}|({kind:'class'}&Invitation)
export const consentFor=(access:Access)=>access.kind==='class'?access.expires:access.kind==='local'?'local':undefined
const base:Access=document.documentElement.dataset.ai==='available'?{kind:'local'}:{kind:'preview'}
export const ReportAccess=createContext<Access>(base)

export const onDemoSite=()=>location.origin+location.pathname===demoUrl

// Reuse the invitation verification and expiry handling for an already-open
// report tab. Never follow a pasted URL or persist it in study storage.
export async function connectInvitation(link:string){
  const prefix=demoUrl+'#invite='
  if(!onDemoSite()||!link.startsWith(prefix))return false
  const token=link.slice(prefix.length)
  if(!await verifyInvitation(token,publicKey))return false
  history.replaceState({focusInvite:token},'',location.pathname+location.search)
  window.dispatchEvent(new Event('hashchange'))
  return true
}

export function useReportAccess(){
  const [access,set]=useState<Access>(base)
  useEffect(()=>{
    if(!onDemoSite())return
    let revision=0,timeout=0
    async function update(){
      const current=++revision
      clearTimeout(timeout)
      const supplied=location.hash.startsWith('#invite=')
      // Remove the invitation from the address bar, retaining it only on this history entry.
      const token=supplied?location.hash.slice(8):history.state?.focusInvite
      if(supplied)history.replaceState({focusInvite:token},'',location.pathname+location.search)
      set(base)
      if(typeof token!=='string')return
      const valid=await verifyInvitation(token,publicKey)
      if(current!==revision)return
      if(!valid){set({kind:'expired'});return}
      set({kind:'class',...valid})
      timeout=window.setTimeout(()=>set({kind:'expired'}),valid.expires-Date.now())
    }
    void update()
    window.addEventListener('hashchange',update)
    return ()=>{revision++;clearTimeout(timeout);window.removeEventListener('hashchange',update)}
  },[])
  return access
}

export async function requestReport(access:Access,input:ReportInput,signal:AbortSignal){
  if(access.kind!=='local'&&access.kind!=='class')throw Error('expired')
  const headers=new Headers({'Content-Type':'application/json'})
  let endpoint=reportPath
  if(access.kind==='class'){
    if(access.expires<=Date.now())throw Error('expired')
    headers.set('X-Focus-Invite',access.proof)
    endpoint=await classEndpoint(access,await openRoute(access,recovery),headers,signal)
    if(access.expires<=Date.now())throw Error('expired')
  }
  // Once a complete submission starts, only the user can initiate another.
  const res=await fetch(endpoint,{...transport,headers,body:JSON.stringify(input),signal})
    .catch(()=>{throw Error('interrupted')})
  const data=await res.json().catch(()=>{throw Error('gateway')})
  if(!res.ok)throw Error(data.error||'provider')
  return data
}
