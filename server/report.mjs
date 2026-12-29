import {readFile} from 'node:fs/promises'
import format from '../src/portrait-format.json' with {type:'json'}
import matching from '../src/matching.json' with {type:'json'}
import {counts,ids} from '../src/bank.ts'
import {modelRequest} from './modelRequest.mjs'

// Keep the rules and prompt on the same revision during a live classroom test.
const {conditions,validReport,validPortrait,personById}=await import('../src/ai.ts'+new URL(import.meta.url).search)
const {coaching,trainingContext,coachFields,coachEvidence}=await import('../src/coaching.ts'+new URL(import.meta.url).search)
const {ruleReport}=await import('../src/reportRules.ts'+new URL(import.meta.url).search)

const groups={
  sart:['go','stop'],flanker:['same','conflict'],search:['sparse','dense'],
  two_back:['watch','match','different'],switch:['start','repeat','shift'],reading:['read'],
}
const expectedCounts={go:24,stop:12,same:14,conflict:14,sparse:8,dense:8,watch:4,
  different:10,match:6,start:1,repeat:11,shift:11,read:6}
const ownKeys=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k))
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000
// Reject arbitrary text and unexpected keys before constructing a model request.
export function validInput(input){
  if(!Array.isArray(input?.rows))return false
  if(input.schema==='focus-trials/2'){
    if(!ownKeys(input,['schema','rows','focus','extra']))return false
    if(input.extra!==null&&(!ownKeys(input.extra,['simulationId'])||!personById(input.extra.simulationId)))return false
  }else if(input.schema!=='focus-trials/1'||!ownKeys(input,['schema','rows','focus']))return false
  const {rows,focus}=input
  if(!ownKeys(focus,['formal','other','legacy'])||!count(focus.formal)||!count(focus.other)||typeof focus.legacy!=='boolean')return false
  const remaining={...expectedCounts}
  // Saved 1.2 number trials used six stops. Keep their original denominator.
  if(rows.slice(0,counts.sart).filter(row=>row?.condition==='stop').length===6){
    remaining.go=30
    remaining.stop=6
  }
  let index=0
  for(const task of ids){
    const n=task==='reading'?6:counts[task]
    const answers=task==='reading'?['A','B','C','D']:task==='sart'?['press']:['left','right']
    for(let i=1;i<=n;i++){
      const row=rows[index++]
      if(!ownKeys(row,['task','n','condition','expected','answer','correct','ms'])||row.task!==task||row.n!==i)return false
      const {condition,expected,answer,correct,ms}=row
      if(!groups[task].includes(condition)||!Object.hasOwn(conditions,condition))return false
      if(--remaining[condition]<0)return false
      if(task==='switch'&&(i===1)!==(condition==='start'))return false
      if(task==='two_back'){
        if(((i-1)%10<2)!==(condition==='watch'))return false
        if((condition==='match')!==(expected==='right'))return false
      }
      if(answer!==null&&!answers.includes(answer)&&!(task==='sart'&&answer==='hold'))return false
      if(ms!==null&&(!Number.isFinite(ms)||ms<=0||ms>Number.MAX_SAFE_INTEGER))return false
      if((answer===null&&ms!==null)||(task!=='reading'&&answer!==null&&ms===null))return false
      if(condition==='watch'){
        if(expected!==null||correct!==null||answer!==null)return false
      }else{
        if(condition==='stop'?expected!=='hold':!answers.includes(expected))return false
        const verdict=answer===expected||(expected==='hold'&&answer===null)
        if(correct!==(condition==='start'?null:verdict))return false
      }
    }
  }
  return index===rows.length&&Object.values(remaining).every(n=>n===0)
}

// Old open tabs still consume six compact lines. No new report uses that wire format.
function legacyFormat(){
  const legacy=structuredClone(format)
  const fields=legacy.schema.properties
  for(const key of coachFields){
    const max=key==='science'?37:44
    fields[key].pattern=fields[key].pattern.replace(/,\d+\}/,','+(max-1)+'}')
  }
  return legacy
}

// The exact same builder produces the live request and the editable example packet.
export async function buildModelRequest(input,model='gpt-6.3-astra'){
  if(!validInput(input))throw Error('input')
  const analysis=ruleReport(input)
  const {summary,axes,finding,example}=analysis
  if(axes.some(a=>a.score===null))throw Error('input')
  const plan=coaching(analysis)
  const {read}=plan
  const training=trainingContext(plan)
  const {topic,anchor,mode,observation,recovered}=finding
  const person=input.schema==='focus-trials/2'&&personById(input.extra?.simulationId)
  const extra=person?{source:'simulation',label:person.label,background:person.background,
    life:person.life,study:person.study,work:person.work,concern:person.concern,goal:person.goal,mbti:person.mbti}:null
  const contextFit=!person?'unknown':mode==='balanced'?'unclear':topic===person.pattern?'aligned':'different'
  const data={schema:input.schema,rows:input.rows,focus:input.focus,extra,summary,axes,training,example,contextFit,
    finding:{topic,anchor,mode,observation,recovered,question:matching.topics[topic].question},
    reading:{correct:read.correct,total:read.total,medianMs:summary.readingMs}}
  const legacy=input.schema==='focus-trials/1'
  const instructions=(await readFile(new URL('./portrait.md',import.meta.url),'utf8')).trim()+
    (legacy?'\\n兼容旧版页面，science 限二十八至三十七字，why、how 各不超过四十四字，页面没有展示题号，概括同类差异即可。':'')
  const body={model,store:false,instructions,input:JSON.stringify(data),
    ...(/^gpt-[56]/.test(model)?{reasoning:{effort:'low'}}:{}),text:{format:legacy?legacyFormat():format},max_output_tokens:3000}
  return {analysis,body}
}

export async function generate(input,{apiKey,model='gpt-6.3-astra',request=modelRequest,signal}){
  const {analysis,body}=await buildModelRequest(input,model)
  const {summary,axes,finding,brief,style:localStyle}=analysis
  const response=await request('https://api.openai.com/v1/responses',{
    method:'POST',signal,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+apiKey},
    body:JSON.stringify(body),
  })
  if(!response.ok){
    if(response.status===401)throw Error('auth')
    if(response.status===403||response.status===404)throw Error('model')
    if(response.status===429){
      const detail=await response.json().catch(()=>null)
      throw Error(detail?.error?.code==='insufficient_quota'?'quota':'busy')
    }
    throw Error('provider')
  }
  const data=await response.json()
  const content=data.output?.flatMap(o=>o.type==='message'?o.content:[])??[]
  if(data.status!=='completed'||content.some(c=>c.type==='refusal'))throw Error('incomplete')
  let answer
  try{answer=JSON.parse(content.find(c=>c.type==='output_text')?.text??'null')}
  catch{throw Error('format')}
  if(!/^[\p{Script=Han}]{3,6}型$/u.test(answer?.style)||/人格|天生|障碍|智商|抑郁/.test(answer.style) ||
    /\u8111\u9f84|\u524d\u989d\u53f6|\u8bca\u65ad|\u6cbb\u7597|\u8111\u635f\u4f24|\u591a\u52a8\u75c7|\u75be\u75c5|\u75c5\u75c7|\u7597\u6548|\u0061\u0064\u0068\u0064/i.test(JSON.stringify(answer)))throw Error('format')
  const {style:proposed,...portrait}=answer
  if(!validPortrait(portrait))throw Error('format')
  // Do not let a label praise the condition with a measured drop, or invent a recovery.
  const labels={shift:/切换|转场|应变/,conflict:/抗扰|过滤|筛选/,dense:/搜寻|扫读|搜索/,match:/更新|记忆/,stop:/抑制|自控/}
  const unsupported=/回稳/.test(answer.style)||(finding.mode==='accuracy'&&labels[finding.topic]?.test(answer.style))
  const style=finding.recovered?'快速回稳型':unsupported?localStyle.name:proposed
  const writing=input.schema==='focus-trials/1'?{evidence:coachEvidence(coaching(analysis).focus,portrait)}:{portrait}
  const report={style,brief,...writing,scores:axes.map(a=>a.score)}
  if(!validReport(report,summary.anchors))throw Error('format')
  return report
}
