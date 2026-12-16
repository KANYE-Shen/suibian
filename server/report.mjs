import {conditions,validReport} from '../src/ai.ts'
import {counts,ids} from '../src/bank.ts'
import {modelRequest} from './modelRequest.mjs'

// Keep the rules and prompt on the same revision during a live classroom test.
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

// The current signed gateway accepts six lines of up to 45 characters.
// The first line shares its space with the longest skill name and two delimiters.
const limits={why:[26,44],science:[26,37],how:[26,44],life:[13,44],study:[13,44],work:[13,44]}
const textFields=Object.fromEntries(coachFields.map(key=>{
  const [min,max]=limits[key]
  return [key,{type:'string',pattern:'^[^\\r\\n0-9｜*<>]{'+(min-1)+','+(max-1)+'}[。？”]$'}]
}))
const format={
  type:'json_schema',name:'personal_training_report',strict:true,
  schema:{type:'object',additionalProperties:false,required:['style',...coachFields],
    properties:{style:{type:'string',pattern:'^[一-龥]{3,6}型$'},...textFields}},
}
const instructions=[
  '你是“一刻专注”的练习搭档。根据这位用户本轮的逐题作答 rows、各条件统计 summary、六维指数 axes 和重点线索 finding，独立写一份简体中文反馈。让读者知道遇到什么情形会更费心、为什么值得练以及怎么练。像和本人一起复盘，语气温和具体。',
  'style 用四到七个汉字为本轮表现命名，以型结尾。不给人贴固定标签，不把表现下降的能力写成优势。',
  '优先训练卡的三点正文全部由你写，依次是 why、science、how。页面会把 training.focus、training.concept、training.action 作为各点的加粗标题并自动编号。每段紧扣对应标题，直接写正文。不要输出标题、序号、星号、Markdown 或 HTML。',
  'why 约三十六至四十二字。根据逐题顺序，把同一任务不同条件的差别解释成能力表现。说清注意力在哪一刻更难维持、刚记住的信息何时容易混淆，或哪个习惯动作更难停下。不要复述题目中出现的字母、图案、按键或答案，不列成绩和次数。区分来不及回应和判断错误。若 finding.recovered 有值，点明之后很快跟上。若 mode 为 time，认可准确性，保留核对时间。若为 balanced，不臆造弱项。',
  'science 约三十二至三十七字，含标点。先解释 training.concept 涉及的认知过程，用“比如”或“像”举一个能看见这个过程的生活或工作瞬间。不要重复小标题，不要给原题换个道具当例子。不把假设当成用户的亲身经历，不编造研究、脑区或因果关系。',
  '训练使用独立材料。how 只依据 training.practice 的玩法设计动作和观察指标，不套用评估题型，不引入练习里没有的判断条件。',
  'how 约三十六至四十二字。结合 training.practice 的真实玩法，写一个能在下轮试的动作，再说读者能观察到的细微变化。扣住 why 中的难点，避免重述小标题、按键教程和“少选错”这类空泛目标。若没有指定训练，只说怎样在原目标下观察自己的变化。不可承诺训练效果。',
  '下方 life、study、work 各二十五至四十字，与 science 使用不同的例子。结合总正确率、按键反应中位数、阅读答对数及答题中位数、正式与其他失焦次数综合判断。只在一处用半句话点明本次表现，其余直接从情境写起，避免每段都说“这轮”。不给出虚构的个人经历。',
  'life 从按下、停手和反应节奏里找线索，给一个具体生活动作。study 结合阅读理解与记忆更新，举个能讲清的知识点，漏读时示范怎样找限制条件。work 结合干扰与切换，给出和同伴做事时能直接说的一句话。有正式失焦时可用“如果”举临时打断后怎样接续的例子。失焦不能视为走神。',
  '单次失误不归因。没有人群常模，不能凭总体反应时给人贴快慢标签。不作医学、人格或脑龄判断。不编造数字。所有正文都用完整句子，不写阿拉伯数字、竖线、“这说明你”或“你总是”。句末用句号或问号。',
].join('\n')

export async function generate(input,{apiKey,model='gpt-6.3-astra',request=modelRequest,signal}){
  const analysis=ruleReport(input)
  const {summary,axes,finding,brief,style:localStyle}=analysis
  if(axes.some(a=>a.score===null))throw Error('input')
  const plan=coaching(analysis)
  const {read}=plan
  const training=trainingContext(plan)
  const {topic,anchor,mode,observation,recovered}=finding
  const response=await request('https://api.openai.com/v1/responses',{
    method:'POST',signal,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+apiKey},
    body:JSON.stringify({model,store:false,instructions,input:JSON.stringify({...input,summary,axes,training,
      finding:{topic,anchor,mode,observation,recovered},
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
  const lines=coachFields.map(key=>{
    const line=typeof answer[key]==='string'?answer[key].trim():''
    const [min,max]=limits[key]
    if([...line].length<min||[...line].length>max||!/[。？”]$/.test(line)
      ||line.split('“').length!==line.split('”').length
      ||/[\r\n\d｜*<>]|这说明你|人格|你总是|你肯定|智力低下/.test(line))throw Error('format')
    return line
  })
  if(new Set(lines).size!==lines.length)throw Error('format')
  const evidence=coachEvidence(training.focus,Object.fromEntries(coachFields.map((key,i)=>[key,lines[i]])))
  // Do not let a label praise the condition with a measured drop, or invent a recovery.
  const labels={shift:/切换|转场|应变/,conflict:/抗扰|过滤|筛选/,dense:/搜寻|扫读|搜索/,match:/更新|记忆/,stop:/抑制|自控/}
  const unsupported=/回稳/.test(answer.style)||(finding.mode==='accuracy'&&labels[finding.topic]?.test(answer.style))
  const style=finding.recovered?'快速回稳型':unsupported?localStyle.name:answer.style
  const report={style,brief,evidence,scores:axes.map(a=>a.score)}
  if(!validReport(report,summary.anchors))throw Error('format')
  return report
}
