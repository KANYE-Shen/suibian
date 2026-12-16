import {conditions,validReport} from '../src/ai.ts'
import {counts,ids} from '../src/bank.ts'

// Keep the rules and prompt on the same revision during a live classroom test.
const {ruleReport,settings}=await import('../src/reportRules.ts'+new URL(import.meta.url).search)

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

const sentence={type:'string',pattern:'^[^\\r\\n]{13,41}[。！？”]$'}
const scene={type:'object',additionalProperties:false,required:['moment','action'],
  properties:{moment:sentence,action:sentence}}
const format={
  type:'json_schema',name:'attention_in_daily_life',strict:true,
  schema:{type:'object',additionalProperties:false,required:['style','life','study','work'],
    properties:{style:{type:'string',pattern:'^[一-龥]{3,6}型$'},life:scene,study:scene,work:scene}},
}
const instructions=[
  '你正在替一位刚做完专注力练习的成年人写一封简短的中文回信。像刚一起做完事的朋友，平实、有分寸，直接称呼“你”。',
  '本轮的六维分数、关键差异和数据说明已由规则计算，另行展示。以 finding 和 axes 为准，结合逐题 rows 和 summary 选取不同的线索。不要重新打分、引用数字或复述做题规则。',
  'style 用四到七个汉字概括本轮反应方式，末字是型。选有证据的长处，读起来顺口。若 finding.mode 为 accuracy，不能把该项叫做优势。别把建议或命令写成名字，避免固定性格标签。',
  'life、study、work 各写一个小场景。每段分成 moment 和 action，两句话读起来要连贯，每句二十到三十字，一句只讲一件事。',
  'moment 只描述一个可能发生的、具体而真实的瞬间。像“有时候，群里刚说集合地点换了，脚已经往老地方走了。”不把想象写成用户本人的经历，不下“你会”“你总能”等判断。不要照抄例子。',
  'action 顺着画面给一个小办法，写出它能省哪一步麻烦。比如“把新店名改成闹钟的标题，出门那一眼就能看见。”有一处用中文引号写出对方可以照说、照写的短句。把“少走回头路”“更轻松”等虚话换成一件具体省掉的麻烦。',
  '三个场景都要能让人看出与本轮表现的关系。最贴近 finding 的一段直接回应其中的反差，另选一段把答得好的地方用起来。比如节奏很稳又能在出错后立刻接上，可以写“既然你很快就能接上，读到生词不妨先把句子读完。”不要照抄例子，也不要假定某种职业、困扰或习惯。',
  '每段换一个动作和句式。生活中可以改变一样物品的位置，学习中可以主动复述一个变化，工作中可以向合作者问个具体问题。只允许一处写便签、做标记或写一句话。学习场景限于理解和运用知识，例如读书、听讲或讨论，不能写答题、换题或核对题意。',
  '每一段选一个具体对象，办法要符合常识，场景里出现的东西用得上，前后说的是同一件事。把“有时”“有时候”最多用一次。别把每段都写成先做什么再做什么。少说“你可以”“建议”。不用标题、序号、心理术语、口号和感叹号。不要重复 experiment 里的小尝试。',
  'correct 为 null 的题不计分。不要把按得更慢且保持正确说成能力差。失焦不是分心证据，不推断原因。仅一次错答不归因。不得给疾病、脑区、脑龄、诊断、常模或医学建议。不得杜撰本轮之外的个人事实。',
].join('\n')

export async function generate(input,{apiKey,model='gpt-5.4-mini',request=fetch,signal}){
  const {summary,axes,finding,brief,experiment,style:localStyle}=ruleReport(input)
  if(axes.some(a=>a.score===null))throw Error('input')
  const response=await request('https://api.openai.com/v1/responses',{
    method:'POST',signal,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+apiKey},
    body:JSON.stringify({model,store:false,instructions,input:JSON.stringify({...input,summary,axes,finding,experiment}),
      ...(model.startsWith('gpt-5')?{reasoning:{effort:'medium'}}:{}),text:{format},max_output_tokens:3000}),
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
  // Old and current gateways both accept six short axis entries. Two per scene
  // preserve the connection from the measured behaviour to the suggested action.
  const evidence=Array(6)
  const seen=new Set()
  for(const {key,label,indices} of settings){
    const scene=answer?.[key]
    for(const [i,line] of [scene?.moment,scene?.action].entries()){
      if(typeof line!=='string'||line.trim().length<14||[...line].length>42||seen.has(line)||!/[。！？”]$/.test(line)
        ||/[\r\n\d]|这说明你|人格|你总是|你肯定|答对|按键|这道题|正确率|毫秒/.test(line))throw Error('format')
      seen.add(line)
      evidence[indices[i]]=label+'｜'+line.trim()
    }
  }
  // Do not let a label praise the condition with a measured drop, or invent a recovery.
  const labels={shift:/切换|转场|应变/,conflict:/抗扰|过滤|筛选/,dense:/搜寻|扫读|搜索/,match:/更新|记忆/,stop:/抑制|自控/}
  const unsupported=/回稳/.test(answer.style)||(finding.mode==='accuracy'&&labels[finding.topic]?.test(answer.style))
  const style=finding.recovered?'快速回稳型':unsupported?localStyle.name:answer.style
  const report={style,brief,evidence,scores:axes.map(a=>a.score)}
  if(!validReport(report,summary.anchors))throw Error('format')
  return report
}
