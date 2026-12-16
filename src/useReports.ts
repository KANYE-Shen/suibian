import {useEffect,useRef} from 'react'
import {reportInput,summarize,validReport} from './ai.ts'
import {consentFor,requestReport,type Access} from './reportAccess.ts'
import {profile} from './profile.ts'
import {simulateSession} from './simulation.ts'
import type {Session,Study} from './study.ts'

export type Analyze=(session:Session,retry?:boolean)=>void
export function canAnalyze(run:Session,access:Access){
  return !!run.completed&&!run.aiReport&&!!run.reportConsent&&run.reportConsent===consentFor(access)
}

// Lives above the report tab. Starting a drill while the model is writing must
// neither lose the answer nor restore an older copy of the user's practice log.
export function useReports(access:Access,study:Study|null,save:(s:Study)=>void){
  const current=useRef(study)
  current.current=study
  const active=useRef(new Map<number,AbortController>())
  function cancel(){
    active.current.forEach(c=>c.abort('leave'))
    active.current.clear()
  }
  useEffect(()=>cancel,[])
  const busy=(run:Session)=>active.current.has(run.start)
  const simulating=!!study?.simulation&&busy(study.simulation)
  function simulate(){
    if(!study||simulating)return
    save({...study,simulation:{...simulateSession(Date.now(),study.simulation?.simulationId),reportConsent:consentFor(access)}})
  }
  async function analyze(run:Session,retry=false){
    if(!canAnalyze(run,access)||active.current.has(run.start)||(!retry&&run.reportAttempt))return
    const field=run.ticket?.person==='guest'?'guests':'series'
    const simulated=current.current?.simulation===run
    if(!simulated&&!current.current?.[field]?.includes(run))return
    const input=reportInput(run)
    if(!input)return
    const summary=summarize(input)
    if(summary.total!==124||profile(run).axes.some(a=>a.score===null))return
    const request=new AbortController()
    function update(patch:Partial<Session>){
      const latest=current.current
      if(!latest||request.signal.reason==='leave')return
      const records=latest[field]??[]
      const matches=(s:Session)=>s.start===run.start&&s.completed===run.completed
      const item=simulated?latest.simulation:records.find(matches)
      if(!item||item.aiReport||!matches(item))return
      const updated={...item,...patch}
      const next=simulated?{...latest,simulation:updated}:{...latest,[field]:records.map(s=>s===item?updated:s)}
      current.current=next
      save(next)
    }
    active.current.set(run.start,request)
    update({reportAttempt:'pending'})
    // Leave the full model window after route discovery and empty network probes.
    const timer=window.setTimeout(()=>request.abort('timeout'),access.kind==='class'?75000:50000)
    try{
      const data=await requestReport(access,input,request.signal)
      if(!validReport(data,summary.anchors))throw Error('format')
      update({aiReport:data,reportAttempt:undefined})
    }catch(e){
      update({reportAttempt:request.signal.aborted?'timeout':e instanceof Error?e.message:'offline'})
    }finally{
      clearTimeout(timer)
      active.current.delete(run.start)
    }
  }
  return {analyze,cancel,busy,simulate,simulating,access:access.kind}
}
