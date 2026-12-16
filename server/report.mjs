import {conditions,validReport} from '../src/ai.ts'
import {counts,ids} from '../src/bank.ts'
import {modelRequest} from './modelRequest.mjs'

// Keep the rules and prompt on the same revision during a live classroom test.
const {coaching,drills,coachFields}=await import('../src/coaching.ts'+new URL(import.meta.url).search)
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
  if(!ownKeys(input,['schema','rows','focus'])||input.schema!=='focus-trials/1'||!Array.isArray(input.rows))return false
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
      if(answer!==null&&!answers.includes(answer))return false
      if(ms!==null&&(!Number.isFinite(ms)||ms<=0||ms>420000))return false
      if((answer===null&&ms!==null)||(task!=='reading'&&answer!==null&&ms===null))return false
      if(condition==='watch'){
        if(expected!==null||correct!==null||answer!==null)return false
      }else{
        if(condition==='stop'?expected!=='hold':!answers.includes(expected))return false
        const verdict=expected==='hold'?answer===null:answer===expected
        if(correct!==(condition==='start'?null:verdict))return false
      }
    }
  }
  return index===rows.length&&Object.values(remaining).every(n=>n===0)
}

const textField={type:'string',pattern:'^[^\\r\\n]{12,43}[。！？”]$'}
const format={
  type:'json_schema',name:'personal_training_report',strict:true,
  schema:{type:'object',additionalProperties:false,required:['style',...coachFields],
    properties:{style:{type:'string',pattern:'^[一-龥]{3,6}型$'},...Object.fromEntries(coachFields.map(k=>[k,textField]))}},
}
const instructions=[
  '你是“一刻专注”里的练习搭档。用简洁的中文给刚完成六项评估的人写反馈，像一起复盘。每段二十五至四十个汉字。自然、具体，不要套话。只依据本轮证据。费心想想对方下一步能做什么。',
  'style 只给本轮表现取四到七个汉字的名字，以型结尾，不把薄弱处当优势。不加夸赞或题目解说。',
  '训练卡共三点。你写第一点 why 和第三点 how 的正文。中间一段由网页展示 training.concept、training.explanation 中的科学解释和例子。不要复述这段，后面的生活、学习、工作也要换场景。小标题和粗体由网页处理，所有回复用纯文本。',
  'why 接在 training.focus 后，结合 training.reason 说清这轮哪种情境更费心、对判断有什么影响。比较同一任务的两种条件。若 finding.recovered 有值，写到失误后很快恢复。若准确率保持而反应较慢，肯定准确性，保留核对时间。区分没来得及回应和作出错误判断。不要断言走神或臆测原因，不列题名、成绩、题数、符号、按键、用时或超时。',
  'how 接在 training.action 后，结合 training.name 和 training.method，给一个能直接在该练习里做的小动作，再说明下次留意什么变化。尽量写满三十到四十个汉字。不要重复标题、why 或写成按键教程。不承诺训练能改变日常表现。training 为空时只建议巩固原目标。',
  '结合 summary 的总正确率、按键反应中位数、阅读答对数及答题中位数、focus 的正式与其他失焦次数，写三个不同的生活小片段。用具体物品、动作或能直接说出口的话，给读者选择。根据这次表现决定建议的侧重点。不要假定对方的职业或习惯。',
  'life 从该按、停手和反应节奏里找线索，写一个日常情境和小动作。study 根据阅读理解与两格回忆表现，举一个具体的知识例子，演示如何学懂或讲清。work 结合干扰和切换表现，写与同伴做事时能直接用的一句话。若正式失焦，可举被临时打断后怎么接上思路的例子。其余阶段失焦不得当成走神。',
  '场景里至少有一处用半句话点明本轮表现，再接一个具体例子。阅读全对时可以挑战举反例，有几道没答对时，示范怎样抓住一句话里的限制条件。写到被打断时用“如果”，不要猜失焦原因。why 讲判断难在哪里，how 给操作，不要把同一句提醒讲两遍。',
  '不作因果、性格、脑龄、诊断或医学推断。没有参考人群，不能凭总体按键或阅读用时说人快或慢。慢且正确可以保留核对时间。单次失误不要归因。禁止编造数值，正文不要写阿拉伯数字，不说“这说明你”“你总是”。不用标题、编号、感叹号、冒号或分号。每个字段单独成句。',
].join('\n')

export async function generate(input,{apiKey,model='gpt-6.3-astra',request=modelRequest,signal}){
  const analysis=ruleReport(input)
  const {summary,axes,finding,brief,style:localStyle}=analysis
  if(axes.some(a=>a.score===null))throw Error('input')
  const {read,...plan}=coaching(analysis)
  const {target,focus}=plan
  const training=target===null?null:{...drills[target],...plan}
  const response=await request('https://api.openai.com/v1/responses',{
    method:'POST',signal,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+apiKey},
    body:JSON.stringify({model,store:false,instructions,input:JSON.stringify({...input,summary,axes,finding,training,
      reading:{correct:read.correct,total:read.total,medianMs:summary.readingMs}}),
      ...(/^gpt-[56]/.test(model)?{reasoning:{effort:'low'}}:{}),text:{format},max_output_tokens:3000}),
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
  if(!/^[\p{Script=Han}]{3,6}型$/u.test(answer?.style)||/脑龄|前额叶|诊断|人格|天生|障碍|智商|疾病|抑郁/.test(answer.style))throw Error('format')
  // Preserve the envelope validated by already-issued classroom invitations.
  const evidence=coachFields.map(key=>{
    const line=typeof answer[key]==='string'?answer[key].trim():''
    if(!line||[...line].length<13||[...line].length>44||!/[。！？”]$/.test(line)
      ||line.split('“').length!==line.split('”').length
      ||/[\r\n\d]|这说明你|人格|你总是|你肯定|智力低下/.test(line))throw Error('format')
    return '◆'+line
  })
  if(new Set(evidence).size!==evidence.length)throw Error('format')
  evidence.unshift('◇'+focus)
  // Do not let a label praise the condition with a measured drop, or invent a recovery.
  const labels={shift:/切换|转场|应变/,conflict:/抗扰|过滤|筛选/,dense:/搜寻|扫读|搜索/,match:/更新|记忆/,stop:/抑制|自控/}
  const unsupported=/回稳/.test(answer.style)||(finding.mode==='accuracy'&&labels[finding.topic]?.test(answer.style))
  const style=finding.recovered?'快速回稳型':unsupported?localStyle.name:answer.style
  const report={style,brief,evidence,scores:axes.map(a=>a.score)}
  if(!validReport(report,summary.anchors))throw Error('format')
  return report
}
