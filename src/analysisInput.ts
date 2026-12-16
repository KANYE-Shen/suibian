import {ids,type Timed,type Trial} from './bank.ts'
import {reading,resultBars} from './report.ts'
import {correct,graded,median} from './scoring.ts'
import {interrupted,type Session} from './study.ts'

// Only the selected session's condition counts, times, event counts and rule versions enter analysis.
export const keys=['go','stop','same','conflict','sparse','dense','match','different','repeat','shift','read'] as const
type Condition=typeof keys[number]
export type Group={n:number;hit:number;miss:number;ms:number[]}
export type AnalysisInput={
  schema:'focus-input/1'
  groups:Record<Condition,Group>
  keyMs:number|null
  readingMs:number|null
  singleDirection:Timed[]
  context:{source:'events'|'legacy';formal:number;other:number}
  rules:string[]
}
export function condition(id:Timed,t:Trial):Condition{
  switch(id){
    case 'sart':return t.answer==='press'?'go':'stop'
    case 'flanker':return 'condition' in t&&t.condition==='same'?'same':'conflict'
    case 'search':return 'size' in t&&t.size===8?'sparse':'dense'
    case 'two_back':return t.answer==='right'?'match':'different'
    case 'switch':return 'transition' in t&&t.transition==='repeat'?'repeat':'shift'
  }
}
export function analysisInput(s:Session):AnalysisInput{
  // Counts come from the version-aware report, including legacy trials without a saved sequence.
  const rows=[0,1,2,3,4,5,6].flatMap(i=>resultBars(s,i))
  const groups={} as AnalysisInput['groups']
  keys.forEach((key,i)=>{
    const {total,correct,wrong,timeout}=rows[i]
    groups[key]={n:total,hit:correct,miss:key==='go'?wrong:timeout,ms:[]}
  })
  const presses:number[]=[],singleDirection:Timed[]=[]
  for(const id of ids){
    if(id==='reading')continue
    const {sequence,data}=s.results[id]!
    if(!Array.isArray(data))continue
    const directions=new Set<string>()
    data.forEach((r,i)=>{
      const t=sequence?.[i]
      if(!r||t&&!graded(t)||!Number.isFinite(r.ms)||r.ms<=0)return
      presses.push(r.ms)
      directions.add(r.key)
      // Search speed compares target-present trials at both densities, as in the detail tables.
      if(t&&correct(t,r)&&(id!=='search'||t.answer==='right'))groups[condition(id,t)].ms.push(r.ms)
    })
    if(id!=='sart'&&directions.size===1)singleDirection.push(id)
  }
  const formal=s.focusLosses?.filter(e=>e.phase==='formal').length??s.issues.filter(e=>e.reason===interrupted).length
  const other=s.focusLosses?s.focusLosses.length-formal:0
  return {schema:'focus-input/1',groups,keyMs:median(presses),singleDirection,
    readingMs:median((reading(s).answerMs??[]).filter(n=>Number.isFinite(n)&&n>0)),
    context:{source:s.focusLosses?'events':'legacy',formal,other},
    rules:ids.map(id=>s.results[id]!.version??'legacy')}
}
