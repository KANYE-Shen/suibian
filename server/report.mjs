import {conditions,validReport} from '../src/ai.ts'
import {counts,ids} from '../src/bank.ts'
import {modelRequest} from './modelRequest.mjs'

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
    properties:{style:{type:'string',pattern:'^[一-龥]{3,6}型$'},
      life:{...scene,properties:{...scene.properties,moment:{type:'string',pattern:'^[^\\r\\n]{13,41}？$'}}},study:scene,work:scene}},
}
// Each paragraph draws on a different part of the record. Only one owns the main finding.
function contexts({groups},finding){
  const select=keys=>groups.filter(g=>keys.includes(g.key)).map(({key,correct,total,correctMedianMs})=>({key,correct,total,correctMedianMs}))
  const missed=key=>{const group=groups.find(g=>g.key===key);return group.total-group.correct}
  const topics={
    life:{keys:['go','stop'],focus:missed('go')>=3?'重复过程中出现了漏按。用出门前顺手带走一件东西的场景，给动作配一个看得见的提示。':
      missed('stop')>=2?'该停的时候有几次还是动了手。用手机视频自动连播的例子，让下一段由自己决定要不要看。':
      '继续和停下两件事都做得不错。试着把这点用在跟朋友聊天时要不要马上回手机消息的选择上。'},
    study:{keys:['read','match','different'],focus:missed('read')>=2?'读完后回忆细节有些吃力。用给朋友介绍一本刚读的书举例，示范怎样讲清楚起因和结果。':
      missed('match')>=2||missed('different')>=3?'隔开几步辨认之前的内容有些吃力。举例如何区分两个相似的外语词或概念，给读者一个实际例子。':
      '读过的细节记得不错。谈谈怎样把一段话讲给别人听，比如看完一段历史，用当事人的口吻重讲一个决定。'},
    work:{keys:['same','conflict','sparse','dense','repeat','shift'],focus:finding.topic==='shift'?
      '以同伴临时改了活动安排为例，回应刚切换时的表现。向同伴确认一件具体改变和一件照旧的事。':
      finding.topic==='dense'?'讨论怎样一起校对一张密集的报名表。协商谁看哪几列。':
      '一份海报有好几种修改意见。商量眼下更重要的是让人看见活动时间，还是突出报名入口。'},
  }
  return Object.fromEntries(Object.entries(topics).map(([name,{keys,focus}])=>[
    name,{focus,evidence:select(keys),primary:keys.includes(finding.anchor)},
  ]))
}
const instructions=[
  '给刚做完一轮专注力练习的人回一封简短的中文信。读者会看到数据和本轮解读，你要帮他把这份了解用在日常。直接称呼你，语气像熟悉的同学。',
  '数据已经算好。每段只使用 contexts 里分给这一段的证据，primary 为真的那一段呼应 finding，另外两段各谈一件不同的事。不要把三段都写成同一件事换了地点。别重复 experiment。不要报数字、念分数或讲做题技巧。',
  'style 用四到七个汉字概括本轮反应方式，末字是型。选有证据的长处，读起来顺口。若 finding.mode 为 accuracy，不能把该项叫做优势。避免固定性格标签。',
  '每段两句话，连起来像一段话，分别放入 moment 和 action。每句约二十到三十五个汉字。写完通读，换掉重复的句式。让读者能从中挑出一件自己愿意试的事。',
  '生活 life 从 contexts.life.focus 的场景问一个真能回答的问题，接着给一个顺手的尝试。只做一个动作，不写多种分支。把场景写成假设，不凭空讲对方刚经历过什么。',
  '学习 study 用一句日常话回应本轮阅读或记忆中的具体表现，按 contexts.study.focus 的方向，给出一个生动、准确的小例子。避开“这个、上一版、那个词”等空指代。',
  '工作 work 围绕 contexts.work.focus，第一句把你看到的表现和协作场景联系起来。第二句给一句能直接跟同伴说的话，用中文引号，里面说清楚要商量的内容。口语一点，不说“对齐、接手、接上、新规矩”。',
  '风格示例，切勿照搬。“看书正入迷，手机亮了，你会想现在就看吗？不如让那条消息等到这页的最后一句。”“刚才读过的细节，你记得挺牢。学完自转和公转，试着给朋友讲讲，为什么北京和伦敦天亮的时间不一样？”',
  '不用“省掉、免得、避免、建议、你总是、这说明、这意味着、你需要、只要…就…”等套话。不要写便签、贴标签、列清单或让人再读一遍题目。不要编造生活习惯或工作经历，也别用口号、比喻、标题、序号和感叹号。',
  'correct 为 null 的题不计分。慢一点而保持正确不算不足，单次失误不归因，失焦不代表分心。不得推断疾病、脑区、脑龄、诊断、常模或给出医学建议。',
].join('\n')

export async function generate(input,{apiKey,model='gpt-5.4-mini',request=modelRequest,signal}){
  const {summary,axes,finding,brief,experiment,style:localStyle}=ruleReport(input)
  if(axes.some(a=>a.score===null))throw Error('input')
  const response=await request('https://api.openai.com/v1/responses',{
    method:'POST',signal,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+apiKey},
    body:JSON.stringify({model,store:false,instructions,input:JSON.stringify({...input,summary,axes,finding,experiment,contexts:contexts(summary,finding)}),
      ...(model.startsWith('gpt-5')?{reasoning:{effort:'low'}}:{}),text:{format},max_output_tokens:3000}),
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
