import {axisLabels,conditions,summarize,validReport} from '../src/ai.ts'
import {counts,ids} from '../src/bank.ts'

const groups={
  sart:['go','stop'],flanker:['same','conflict'],search:['sparse','dense'],
  two_back:['watch','match','different'],switch:['start','repeat','shift'],reading:['read'],
}
const ownKeys=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k))
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000
// Reject arbitrary text and unexpected keys before constructing a model request.
export function validInput(input){
  if(!ownKeys(input,['schema','rows','focus'])||input.schema!=='focus-trials/1'||!Array.isArray(input.rows))return false
  const {rows,focus}=input
  if(!ownKeys(focus,['formal','other','legacy'])||!count(focus.formal)||!count(focus.other)||typeof focus.legacy!=='boolean')return false
  let index=0
  for(const task of ids){
    const n=task==='reading'?6:counts[task]
    const answers=task==='reading'?['A','B','C','D']:task==='sart'?['press']:['left','right']
    for(let i=1;i<=n;i++){
      const row=rows[index++]
      if(!ownKeys(row,['task','n','condition','expected','answer','correct','ms'])||row.task!==task||row.n!==i)return false
      const {condition,expected,answer,correct,ms}=row
      if(!groups[task].includes(condition)||!Object.hasOwn(conditions,condition))return false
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
  return index===rows.length&&rows.filter(r=>r.correct!==null).length===124
}

const format={
  type:'json_schema',name:'attention_report',strict:true,
  schema:{type:'object',additionalProperties:false,required:['scores','style','brief','evidence'],
    properties:{
      scores:{type:'array',items:{type:'integer',minimum:0,maximum:100},minItems:6,maxItems:6},
      style:{type:'string'},brief:{type:'string'},
      evidence:{type:'array',items:{type:'string'},minItems:6,maxItems:6},
    }},
}
const instructions=[
  '你为一次中文成人注意力练习生成个人报告。只分析这次提交的作答。不要虚构历史、工作背景、分心原因、常模或人格。禁止疾病、脑区、脑龄、智力与诊断结论。',
  '输出 scores 和 evidence 两个数组，按顺序各六项：'+axisLabels.join('、')+'。分数为0到100的整数，每条依据用一句不超过45字的中文，引用对应题目或条件的数据。分数越高表示本轮表现越好。不要把正确率直接抄作六项分数。',
  '逐题 rows 中 n 是任务内序号，ms 为毫秒，correct 为 null 的参照或只看题不计分。stop 的正确不按没有用时。其他题未按是超时。比较速度只用答对的反应，不奖励抢答。',
  '持续专注结合应按时漏按、方向题超时、后段变化与阅读。节奏稳定结合 go、same、repeat 组内正确反应的相对波动和准确率。抑制同时考虑 stop 和 go。干扰过滤比较一致与冲突、稀疏与密集条件的正确率与用时，搜索用时只比较有目标即 expected=right。信息更新等权比较 match、different，并参考阅读。灵活切换比较 repeat、shift 的速度和准确性。',
  'summary.groups 给出每种条件前后半段的答对数、正确反应中位数与相对波动百分比 cvPercent。搜索用时只统计有目标且答对的题。任一组 timedCorrect 不足2次时不比较速度。keyMs 是所有计分按键的中位数，含错答。readingMs 是阅读选择题作答中位数。',
  'focus 区分 formal 正式失焦和 other 其他阶段，legacy 代表仅记录过中断。失焦可能来自切换窗口，不用作扣分依据。',
  'style 为这轮行为起一个3到9个汉字、以型字结尾的简短名称。根据最显著的具体反差命名，避免把人归为固定性格。',
  'brief 是写给作答者的一句个性化中文短评，含标点和数字共20到30个字符。必须原样引用 summary.anchors 里最能说明特点的一段，接着给出与另一个信号相符的具体建议。数字只允许出现在原样引用的片段内。不要重复标题或泛泛鼓励。只返回规定的JSON。',
].join('\n')

export async function generate(input,{apiKey,model='gpt-5.4-mini',request=fetch,signal}){
  const summary=summarize(input)
  const response=await request('https://api.openai.com/v1/responses',{
    method:'POST',signal,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+apiKey},
    body:JSON.stringify({model,store:false,instructions,input:JSON.stringify({...input,summary}),
      text:{format},max_output_tokens:1800}),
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
  if(!validReport(answer,summary.anchors))throw Error('format')
  return answer
}
