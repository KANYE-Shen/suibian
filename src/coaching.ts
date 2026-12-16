import {activities} from './report.ts'
import {settings,type ruleReport} from './reportRules.ts'
import type {AiReport} from './ai.ts'

type Analysis=ReturnType<typeof ruleReport>
// A goal selects a drill only when the measurements have no clear priority.
// The service never receives the user's initial goal.
const goalTopics=['go','conflict','dense','match','shift','read'] as const
const sizes=['3 轮 · 首轮 20 秒','24 行符号','顺序找出 16 个数字','6 组 · 每组 5 个数字','16 次分类','2 段短文']
export const drills=goalTopics.map((topic,id)=>({id,topic,name:activities[id],size:sizes[id]}))

// Give the model the actual exercise and its observable feedback, never the
// canned preview paragraphs. The user's original goal stays in the browser.
const practice=[
  '自然呼吸三轮。每轮后自评是否跟得上呼吸、走神后能否回来，时长随自评调整。',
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

const priorities={
  go:{
    target:0,focus:'持续专注',
    reason:'这轮连续做相似的事时，你有几次没赶上回应。下次可以留意，重复到什么时候，你开始需要提醒自己看一眼？',
    concept:'注意力波动',explanation:'即使眼睛一直看着同一处，注意力也有起伏。等公交时，几辆车接连进站，有时车都开过了，才发现没看清是几路。',
    action:'从下一次呼气开始',method:'选一处容易感受到呼吸的地方，比如鼻尖。想起别的事，就把注意力放回下一次呼气，看看能否更早觉察到走神。',
  },
  pace:{
    target:0,focus:'专注节奏',
    reason:'这轮即使要求没变，你的反应也有时顺畅、有时停顿。先找找在哪个环节最容易停下来。',
    concept:'反应时变异',explanation:'做相似的事，每次回应的快慢仍会有差别。像逐行核对订单，有几行一眼就能看完，有几行却想再读一遍。',
    action:'找到舒服的节奏',method:'不必刻意放慢呼吸。思绪飘开时，感受一下胸腹的起伏，看看能否自然地跟上下一次呼吸。',
  },
  stop:{
    target:1,focus:'反应抑制',
    reason:'同一个动作重复几次后，碰到需要停下的例外，你这轮更容易顺着惯性继续做。',
    concept:'优势反应',explanation:'做惯了的动作往往最先冒出来。比如连着几天坐同一班地铁，周末明明约在下一站，到了平时下车的站还是起了身。',
    action:'先看清，再决定',method:'看见星形时，等看清它旁边的搭配再决定。练完看看，误按少了的时候，漏看有没有跟着增加？',
  },
  conflict:{
    target:1,focus:'抗干扰能力',
    reason:'这轮几个信号指向不同方向时，你更容易被旁边的信息带偏，判断时没能一直抓住关键线索。',
    concept:'选择性注意',explanation:'同时出现的信息会争夺注意力。比如在车站大屏上找检票口，旁边一闪一闪的晚点提示，很容易把目光引过去。',
    action:'只核对相邻的符号',method:'先找到星形，目光只移到它右边一格。练完对照漏看和误按，看看能不能少受远处相似图案的影响。',
  },
  dense:{
    target:2,focus:'视觉搜索',
    reason:'这轮画面变密时，你更难分清目标和旁边相似的内容。可以留意，哪些地方容易被跳过，哪些地方又反复看了好几次。',
    concept:'引导式搜索',explanation:'我们一次能认清的物品有限，颜色和位置能帮忙缩小范围。比如在行李转盘上找黑箱子，先找提手上的红丝带会容易些。',
    action:'给目光定条路线',method:'把方格分成几块，每次都从左上角按相同顺序扫过去。留意有没有少回头找、少点错相邻的数字。',
  },
  match:{
    target:3,focus:'工作记忆更新',
    reason:'这轮新信息接连出现时，你有时没认出前面见过的内容。练习时，试着同时记住内容和它出现的顺序。',
    concept:'工作记忆',explanation:'短时间内能留在脑子里用的信息有限。比如同伴先报了两间教室，又改了后一间，这时既要记住新地点，也要保留第一间。',
    action:'只留最近的一对',method:'每来一个新数字，就把最早的那个换出去，在心里顺着念一遍剩下的两个。看看回想时还会不会颠倒顺序。',
  },
  shift:{
    target:4,focus:'注意力切换',
    reason:'这轮你在要求刚变时更容易出错。刚才用得很顺的判断标准，可能还在影响下一步选择。',
    concept:'任务切换成本',explanation:'换一套标准通常要多花点时间，也更容易出错。比如核对报销单，刚从查日期改为查金额，目光却又落在日期那一栏。',
    action:'先说标准，再做选择',method:'从看形状换到看填充时，先默念“填充”。再看到一个空心圆，留意自己先想到的是“空心”还是“圆形”。',
  },
  read:{
    target:5,focus:'阅读专注',
    reason:'这轮读完短文后，你对部分内容的理解和原文有出入。复述时可以留意，自己漏掉的是事情的经过，还是结论成立的条件？',
    concept:'提取练习',explanation:'暂时移开原文，试着从记忆里说出要点。比如读完退票说明，先问自己“哪天之前能全额退？”，再回去核对日期。',
    action:'先回想，再对照',method:'读完一段，把视线从短文移开，用一句话写下发生了什么。再对照原文，看有没有漏掉时间、地点或原因。',
  },
}

// A longer response time with accuracy preserved calls for a different example and goal.
const checks={
  shift:{
    reason:'要求改变后，你能保持判断的准确性。多花的时间主要在刚换标准的那一下，给自己留出核对的时间就好。',
    explanation:'改用新标准时，人往往需要多一点准备时间。比如校对稿件，刚从查错字转到核对人名，先停一下看看署名表也很自然。',
    method:'每次换提示，给自己一拍说清要看的是形状还是填充。保留核对的时间，看看能否从第一次选择就用对新标准。',
  },
  conflict:{
    reason:'周围信号互相冲突时，你仍能做出准确判断，只是分清主次需要多一点时间。',
    explanation:'几个声音同时出现时，专注其中一个需要筛选。比如在热闹的餐馆里听朋友说话，有时要等邻桌的笑声过去，才能听清后半句。',
    method:'先锁定星形，再看右边一格，给自己留足确认的时间。练完看看误按和漏看能否同时保持在较低水平。',
  },
  dense:{
    reason:'面对密集信息时，你仍能找准目标，多花的时间主要在搜索和核对上。可以沿用这份细心。',
    explanation:'找东西时，已知的位置能帮我们安排查看顺序。比如在一整面书架上找书，先看分类标签，再一层层核对书脊。',
    method:'每次都从同一区域开始找，给相似的数字留些核对时间。试试在不增加错点的前提下少回头找几次。',
  },
  match:{
    reason:'你能认出需要保留的信息，回想它在序列里的位置需要多一点时间。不妨把核对顺序的习惯留下来。',
    explanation:'暂时记住内容时，还得保留先后顺序。比如听完换乘路线，记得要坐哪两条线，出发前还会再想一遍先坐哪条。',
    method:'把最近的两个数字当成一对，按顺序默念。回想时保留核对的时间，看看能否稳定记住哪一个在前。',
  },
}

export function coaching({finding,summary}:Analysis){
  const topic=finding.topic
  const read=summary.groups.find(g=>g.key==='read')!
  if(topic==='steady')return {target:null,focus:'巩固原目标',read,
    reason:'这轮没有哪种变化特别影响你的判断。可以沿着最初的目标再练一轮，留意哪种做法对你最顺手。'}
  const plan={...priorities[topic],read}
  const group=summary.groups.find(g=>g.key===finding.anchor)!
  const late=finding.mode==='accuracy'&&group.timeouts>=2&&group.timeouts*2>=group.total-group.correct
  if(finding.mode==='time'&&Object.hasOwn(checks,topic)){
    return {...plan,...checks[topic as keyof typeof checks]}
  }
  if(late){
    if(topic==='conflict'){
      plan.reason='当周围的提示互相冲突时，你更难迅速分清主次，容易错过回应的时机。'
      plan.method='找到星形后，只看它右边一格。目光被带偏时就回到这里。先减少漏看，再考虑要不要提速。'
    }else if(topic==='dense'){
      plan.reason='这轮画面变密时，你有几次还没来得及回应，时间就到了。可以先练习缩小搜索范围，少花时间反复看同一块地方。'
    }else if(topic==='match'){
      plan.reason='这轮回想前面出现过的内容时，有几次你没赶上回应。可以试试边看边更新顺序，等到要用时就少一步回想。'
    }else if(topic==='shift'){
      plan.reason='这轮刚换规则时，你有几次没来得及回应。可以把读清新要求和做选择分开，先弄清现在要看什么。'
    }
  }
  if(topic==='shift'&&finding.recovered){
    plan.reason=late?'这轮刚换规则时，你有几次没来得及回应，下一步却都跟上了。练习时，可以把准备的时间留给切换的那一刻。':
      '这轮你在规则刚变时容易出错，但出错后的下一步都能判断准确。最值得练的是换规则后的第一次选择。'
  }
  return plan
}

export function trainingCard(plan:ReturnType<typeof coaching>,goal:number,coach:ReturnType<typeof coachingText>){
  const drill=drills[plan.target??goal]
  if(coach?.science&&coach.focus===plan.focus){
    const {focus,concept,action}=trainingContext(plan)
    return {drill,source:'gpt',points:[
      {title:focus,text:coach.why},
      {title:concept,text:coach.science},
      {title:action,text:coach.how},
    ]}
  }
  const lesson=plan.target===null?priorities[drill.topic]:plan
  const guidance=plan.target!==null&&coach?.focus===plan.focus?coach:null
  return {drill,source:guidance?'legacy':'local',points:[
    {title:lesson.focus,text:guidance?.why??plan.reason},
    {title:lesson.concept,text:lesson.explanation},
    {title:lesson.action,text:guidance?.how??lesson.method},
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
  if(!report||!report.evidence.slice(1).every(line=>line.startsWith('◆')&&line.length>1))return null
  const [first]=report.evidence
  if(!/^[◆◇]./.test(first))return null
  const text=Object.fromEntries(previousFields.map((key,i)=>[key,report.evidence[i+1].slice(1)])) as CoachingText
  const [focus,science]=first.startsWith('◇')?first.slice(1).split('｜'):[null]
  return {...text,focus,science}
}
export const coachingScenes=(text:CoachingText)=>settings.map(({key,label})=>({key,label,text:text[key]}))
