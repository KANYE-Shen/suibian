import {activities} from './report.ts'
import {settings,type ruleReport} from './reportRules.ts'
import type {AiReport} from './ai.ts'

type Analysis=ReturnType<typeof ruleReport>
export const drills=[
  {size:'3 轮 · 首轮 20 秒',method:'跟随呼吸练习重新集中注意力。每次发现走神，就从下一次呼气接回来。'},
  {size:'24 行符号',method:'在相似的符号里只盯住决定结果的线索。被旁边的图案吸引时，练习把目光带回目标。'},
  {size:'顺序找出 16 个数字',method:'把画面分成小块，按固定顺序寻找目标。练习减少重复扫视和漏看。'},
  {size:'6 组 · 每组 5 个数字',method:'用短序列练习替换旧信息。每来一个新数字，就放下最早那个，只留最近两个。'},
  {size:'16 次分类',method:'每次要求改变，先用一个词说出新规则，再作判断。练习及时停下旧的反应。'},
  {size:'2 段短文',method:'读完一段就用自己的话讲清要点和条件，再对照原文找遗漏，练习把细节串起来。'},
].map((v,id)=>({...v,id,name:activities[id]}))

const priorities={
  go:{target:0,focus:'持续专注',reason:'连续做相似的事时，你的注意力容易短暂松开，错过需要及时回应的信号。'},
  pace:{target:0,focus:'专注节奏',reason:'即使要求保持不变，你的反应节奏也会有起伏。可以先练习在停顿后重新集中注意力。'},
  stop:{target:1,focus:'反应抑制',reason:'重复动作形成惯性后，遇到例外时，你更容易沿用刚才的反应。'},
  conflict:{target:1,focus:'抗干扰能力',reason:'多个信号同时出现时，无关信息更容易分走你的注意力，影响你对关键线索的判断。'},
  dense:{target:2,focus:'视觉搜索',reason:'信息密集时，你更容易在相似的内容间来回寻找，漏掉真正要看的部分。'},
  match:{target:3,focus:'工作记忆更新',reason:'新信息接连出现时，你更容易混淆先后顺序，难以及时调出刚才需要保留的内容。'},
  shift:{target:4,focus:'注意力切换',reason:'要求刚变时，你的判断容易受上一条规则影响，注意力还没完全转到新目标上。'},
  read:{target:5,focus:'阅读专注',reason:'读完一段信息后，关键条件和结论之间的联系容易被忽略，影响你对细节的理解。'},
  steady:{target:null,focus:'巩固原目标',reason:'这次没有明显的薄弱环节，建议沿着最初的目标巩固练习。'},
}
const checks={
  shift:'要求改变后，你能保持判断的准确性，切换到新规则需要多一点时间。',
  conflict:'干扰增多时，你仍能做出准确判断，只是分辨关键线索需要更多时间。',
  dense:'面对密集信息时，你仍能找准目标，多花的时间主要在搜索和核对上。',
  match:'你能认出需要保留的信息，回想它在序列里的位置需要多一点时间。',
}
export function coaching({finding,summary}:Analysis){
  const topic=finding.topic
  const {target,focus}=priorities[topic]
  const group=summary.groups.find(g=>g.key===finding.anchor)!
  const late=finding.mode==='accuracy'&&group.timeouts>=2&&group.timeouts*2>=group.total-group.correct
  let reason=priorities[topic].reason
  let method=target===null?null:drills[target].method
  if(finding.mode==='time'&&Object.hasOwn(checks,topic)){
    reason=checks[topic as keyof typeof checks]
  }else if(topic==='conflict'&&late){
    reason='当周围的提示互相冲突时，你更难迅速分清主次，容易错过回应的时机。'
    method='练习从干扰中找回目标。每次视线被带偏，就回到关键线索，先减少漏看，再逐步提速。'
  }else if(topic==='stop'){
    method='用相似的符号组合练习“先确认、再行动”，让自己在条件不符时及时停手。'
  }else if(topic==='shift'&&finding.recovered){
    reason='你能很快适应新要求，最容易受旧规则影响的是刚切换的那一刻。'
  }else if(topic==='pace'){
    method='用自然呼吸练习稳定节奏。注意力散开时，跟着下一次呼气找回节奏，保持呼吸舒适。'
  }
  return {target,focus,reason,method,read:summary.groups.find(g=>g.key==='read')!}
}
export function goalProgress(summary:Analysis['summary'],goal:number){
  const selected=['go','conflict','dense','match','shift','read']
  const labels=['该按时按下','有干扰时答对','密集画面答对','字母匹配答对','切换时答对','阅读答对']
  const group=summary.groups.find(g=>g.key===selected[goal])
  return group?labels[goal]+' '+group.correct+'/'+group.total:''
}

// The active gateway expects six short lines. The first identifies the skill.
// Older ◆ reports keep their three personalized scenes, with updated guidance locally.
export const coachFields=['why','how','life','study','work'] as const
export type CoachingText=Record<typeof coachFields[number],string>
export function coachingText(report?:AiReport){
  if(!report||!report.evidence.slice(1).every(line=>line.startsWith('◆')&&line.length>1))return null
  const [first]=report.evidence
  if(!/^[◆◇]./.test(first))return null
  const text=Object.fromEntries(coachFields.map((key,i)=>[key,report.evidence[i+1].slice(1)])) as CoachingText
  return {...text,focus:first.startsWith('◇')?first.slice(1):null}
}
export const coachingScenes=(text:CoachingText)=>settings.map(({key,label})=>({key,label,text:text[key]}))
