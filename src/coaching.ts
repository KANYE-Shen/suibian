import {activities} from './report.ts'
import {settings,type ruleReport} from './reportRules.ts'
import type {AiReport} from './ai.ts'

type Analysis=ReturnType<typeof ruleReport>
export const drills=[
  {size:'3 轮 · 首轮 20 秒',method:'跟着圆圈吸气、呼气。察觉思绪跑远时，把注意力放回下一次呼气。',look:'每轮结束，看看能不能发现自己走神的那一刻。'},
  {size:'24 行符号',method:'先找星星，只看它右边一格。紧挨着实心圆才按空格。',look:'这一轮先留意误按了几次，再看漏掉了几组。'},
  {size:'顺序找出 16 个数字',method:'从左上角开始，分区找出 1 到 16。没找到时，再移到下一区。',look:'留意哪一块最常回头找，下一轮就从那里开始。'},
  {size:'6 组 · 每组 5 个数字',method:'心里只留最近两个数字。每来一个新数，放掉最早的那个。',look:'最后选倒数第二个数，看看哪几组记得最准。'},
  {size:'16 次分类',method:'看到提示先默念“形状”或“填充”，再选答案。',look:'尤其留意提示刚变的那一下，能停一拍就好。'},
  {size:'2 段短文',method:'每读完一段，用自己的话写一句话，带上发生了什么和为什么。',look:'再看一眼原文，找找自己漏掉的那个条件。'},
].map((v,id)=>({...v,id,name:activities[id]}))

const byTopic={go:0,pace:0,stop:1,conflict:1,dense:2,match:3,shift:4,read:5,steady:null}
const praise:Record<string,string>={
  go:'一连串数字里，该出手的时候你跟得很稳。',
  stop:'连着按了好几次，你也能在该停的时候收住手。',
  conflict:'两旁的箭头指向别处，你依然抓得住中间的方向。',
  dense:'字形挤在一起，你也能从里面认出目标。',
  match:'隔着一个字母，你还能认出刚刚见过的那个。',
  shift:'规则换了好几次，你照样跟得上。',
  read:'读过三段材料，里面的小细节你也记得很清楚。',
}
export function coaching(analysis:Analysis){
  const {finding,summary}=analysis
  const groups=summary.groups
  const strong=groups.filter(g=>praise[g.key]&&g.correct/g.total>=.85&&
    !(finding.mode==='accuracy'&&g.key===finding.anchor)).sort((a,b)=>b.correct/b.total-a.correct/a.total)[0]
  const strength=finding.recovered?'有个细节很亮眼。每次在这里失手，紧接着的那道题你都答对了。':
    strong?praise[strong.key]:'六项都做完了，这份记录能帮你找到一个具体的练习起点。'
  const target=byTopic[finding.topic]
  const read=groups.find(g=>g.key==='read')!
  return {strength,target,read}
}
export function goalProgress(summary:Analysis['summary'],goal:number){
  const selected=['go','conflict','dense','match','shift','read']
  const labels=['该按时按下','有干扰时答对','密集画面答对','字母匹配答对','切换时答对','阅读答对']
  const group=summary.groups.find(g=>g.key===selected[goal])
  return group?labels[goal]+' '+group.correct+'/'+group.total:''
}

// One short sentence per field keeps active signed classroom gateways compatible.
export const coachFields=['strength','why','how','life','study','work'] as const
export type CoachingText=Record<typeof coachFields[number],string>
export function coachingText(report?:AiReport):CoachingText|null{
  if(!report||!report.evidence.every(line=>line.startsWith('◆')&&line.length>1))return null
  return Object.fromEntries(coachFields.map((key,i)=>[key,report.evidence[i].slice(1)])) as CoachingText
}
export const coachingScenes=(text:CoachingText)=>settings.map(({key,label})=>({key,label,text:text[key]}))
