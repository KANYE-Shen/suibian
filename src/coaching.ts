import {activities} from './report.ts'
import {settings,type ruleReport} from './reportRules.ts'
import type {AiReport,PortraitText} from './ai.ts'
import matching from './matching.json' with {type:'json'}

type Analysis=ReturnType<typeof ruleReport>
// A goal selects a drill only when the measurements have no clear priority.
// The service never receives the user's initial goal.
const goalTopics=['go','conflict','dense','match','shift','read'] as const
const sizes=['3 轮 · 时长自选','24 行符号','顺序找出 16 个数字','6 组 · 每组 5 个数字','16 次分类','2 段短文']
export const drills=goalTopics.map((topic,id)=>({id,topic,name:activities[id],size:sizes[id]}))

// Give the model the actual exercise and its observable feedback, never the
// canned preview paragraphs. The user's original goal stays in the browser.
const practice=[
  '自然呼吸三轮。每轮时长由用户决定，结束后自评是否跟得上呼吸、走神后能否回来。',
  '在每行符号中找星形右边紧挨实心圆的组合。练完可核对漏看和误按。',
  '在打乱的方格中按顺序找数字，练完可核对错点次数。',
  '每组依次显示五个互不重复的数字，最后选倒数第二个。练的是随时更新最近两个数字的先后顺序。没有比较相同或不同的环节。练完可核对回忆是否准确。',
  '看提示，在形状和填充之间来回切换。形状分圆形和方形，填充分空心和实心。每次选择后立即反馈正误。',
  '读两段短文，每段用一句话写下大意。可自行对照原文核对遗漏，没有自动评分。',
]
export function trainingContext(plan:ReturnType<typeof coaching>){
  if(plan.target===null)return {focus:plan.focus,concept:'速度与准确性',action:'沿用顺手的做法',
    practice:'本轮没有明显短板，浏览器按用户原目标打开练习。只写适用于任一练习的观察方法，不猜测具体项目。'}
  const {focus,concept,action,target}=plan
  return {name:drills[target].name,focus,concept,action,practice:practice[target]}
}

// The local preview deliberately stays short. Scenario writing belongs to the model.
const local:Record<keyof typeof matching.topics,[string,string]>={
  go:['连续作答时，有几次在该按空格的地方停了下来。','留意思绪飘开的时刻，再跟上一次自然呼气。'],
  pace:['同类题的反应用时有些起伏。','走神后，把注意力放回下一次自然呼吸。'],
  stop:['动作重复几次后，你更容易错过需要停手的例外。','看清星星右边一格再决定，练完对照误按和漏看。'],
  conflict:['两侧提示和目标冲突时，判断更容易受影响。','找到星星后只看右边一格，练完对照漏看和误按。'],
  dense:['图形一多，找准目标更费力。','按固定顺序分区查找，看看有没有少点错相邻的数。'],
  match:['信息接连出现时，有几次没认出先前见过的内容。','只记最近两个数字，看看能否稳定选出倒数第二个。'],
  shift:['规则刚变时，更容易沿用上一步的判断标准。','看到新提示，先默念要看形状还是填充，再做选择。'],
  read:['读完短文后，有些要点没能准确回想起来。','用一句话复述，再对照原文找遗漏的条件。'],
  steady:['本轮没有明显的条件差异，可以延续最初的目标。','留意刚才做得顺的一步，下轮再试一次。'],
}

export function coaching({finding,summary}:Analysis){
  const topic=finding.topic
  const read=summary.groups.find(g=>g.key==='read')!
  const [reason,method]=local[topic]
  const plan={...matching.topics[topic],read,reason,method}
  const group=summary.groups.find(g=>g.key===finding.anchor)!
  const late=finding.mode==='accuracy'&&group.timeouts>=2&&group.timeouts*2>=group.total-group.correct
  if(finding.mode==='time'){
    plan.reason='你多花了一点时间核对，仍能保持判断的准确性。'
    plan.method='保留核对时间。'+method
  }
  if(late){
    plan.reason='在'+({conflict:'周围提示冲突',dense:'画面密集',match:'需要回想前面的内容',shift:'刚换规则'} as Record<string,string>)[topic]+'时，有几次没来得及回应。'
    if(topic==='conflict')plan.method='找到星星后只看右边一格，先减少漏看，再看误按。'
  }
  if(topic==='shift'&&finding.recovered){
    plan.reason=late?'这轮刚换规则时，你有几次没来得及回应，下一步却都跟上了。练习时，可以把准备的时间留给切换的那一刻。':
      '这轮你在规则刚变时容易出错，但出错后的下一步都能判断准确。最值得练的是换规则后的第一次选择。'
  }
  return plan
}

export function trainingCard(plan:ReturnType<typeof coaching>,goal:number,coach:ReturnType<typeof coachingText>,
  portrait?:PortraitText,example?:Analysis['example']){
  const drill=drills[plan.target??goal]
  if(portrait){
    return {drill,source:'gpt',points:[
      {title:example?.heading??plan.focus,text:(example?.fact??'')+portrait.why},
      {title:portrait.title,text:portrait.science},
      {title:plan.action,text:portrait.how},
    ]}
  }
  if(coach?.science&&coach.focus===plan.focus){
    return {drill,source:'legacy',points:[
      {title:plan.focus,text:coach.why},
      {title:plan.concept,text:coach.science},
      {title:plan.action,text:coach.how},
    ]}
  }
  const guidance=plan.target!==null&&coach?.focus===plan.focus?coach:null
  return {drill,source:guidance?'legacy':'local',points:[
    {title:plan.focus,text:guidance?.why??plan.reason},
    {title:plan.action,text:guidance?.how??plan.method},
  ]}
}
export function goalProgress(summary:Analysis['summary'],goal:number){
  const labels=['该按时按下','有干扰时答对','密集画面答对','字母匹配答对','切换时答对','阅读答对']
  const group=summary.groups.find(g=>g.key===goalTopics[goal])
  return group?labels[goal]+' '+group.correct+'/'+group.total:''
}

// Keep the six-line invitation format. 2.5 adds the model's explanation to
// the skill line. 2.3/2.4 have just the skill, 2.2 starts with ◆.
const previousFields=['why','how','life','study','work'] as const
export const coachFields=['why','science','how','life','study','work'] as const
type CoachingText=Record<typeof previousFields[number],string>
export function coachEvidence(focus:string,text:Record<typeof coachFields[number],string>){
  return ['◇'+focus+'｜'+text.science,...previousFields.map(key=>'◆'+text[key])]
}
export function coachingText(report?:AiReport){
  if(!report?.evidence||!report.evidence.slice(1).every(line=>line.startsWith('◆')&&line.length>1))return null
  const {evidence}=report
  const [first]=evidence
  if(!/^[◆◇]./.test(first))return null
  const text=Object.fromEntries(previousFields.map((key,i)=>[key,evidence[i+1].slice(1)])) as CoachingText
  const [focus,science]=first.startsWith('◇')?first.slice(1).split('｜'):[null]
  return {...text,focus,science}
}
export const coachingScenes=(text:CoachingText)=>settings.map(({key,label})=>({key,label,text:text[key]}))
