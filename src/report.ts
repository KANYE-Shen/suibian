import { goals, ids, type Task } from './bank.ts'
import { type Reading, type Stats } from './scoring.ts'
import { type Session } from './study.ts'

export type Field = [string,string,number|'ms'|'delta'|'%'|'sec']
export interface Dimension {
  name: string
  id: Task
  fields: Field[]
  main: string
  explain: string
  higher: string[]
  lower: string[]
}
const contrast = (a:string,b:string):Field[] => [
  ['aHit',a+'答对',32],['bHit',b+'答对',32],['delta',b+' − '+a,'delta'],
  ['aMs',a+'正确反应中位数','ms'],['bMs',b+'正确反应中位数','ms'],
  ['aTimeout',a+'超时',32],['bTimeout',b+'超时',32],
]
const acc = ['aHit','bHit']
const speed = ['delta','bMs','aMs']
export const dimensions: Dimension[] = [
  {name:'持续注意与反应稳定性',id:'sart',main:'omission',higher:[],lower:['omission','cv','mean'],
    fields:[['omission','该按时漏按',40],['mean','正确反应均值','ms'],['cv','反应波动系数','%'],['sd','反应时样本标准差','ms']],
    explain:'波动系数是正确反应时间的样本标准差除以均值。单次漏按不能确定走神原因。'},
  {name:'反应抑制',id:'sart',main:'commission',higher:[],lower:['commission','omission','mean'],
    fields:[['commission','该停时误按',5],['mean','正确反应均值','ms'],['omission','该按时漏按',40]],
    explain:'误按减少时也要看速度和漏按。整体放慢可能是作答更谨慎。'},
  {name:'抗干扰',id:'flanker',main:'bHit',fields:contrast('一致','冲突'),higher:acc,lower:speed,
    explain:'只比较答对题的反应时间。'},
  {name:'视觉搜索',id:'search',main:'bMiss',higher:['aHit','bHit','aAbsentHit','bAbsentHit'],
    lower:['aMiss','bMiss','aFalse','bFalse','aAllTimeout','bAllTimeout',...speed],
    fields:[
      ['aMiss','稀疏 · 漏找',16],['bMiss','密集 · 漏找',16],['delta','有 T · 密集 − 稀疏','delta'],
      ['aFalse','稀疏 · 误报',16],['bFalse','密集 · 误报',16],
      ['aAllTimeout','稀疏 · 超时',32],['bAllTimeout','密集 · 超时',32],
      ['aHit','稀疏有 T · 答对',16],['bHit','密集有 T · 答对',16],
      ['aMs','稀疏有 T · 中位数','ms'],['bMs','密集有 T · 中位数','ms'],
      ['aAbsentHit','稀疏无 T · 答对',16],['bAbsentHit','密集无 T · 答对',16],
      ['aAbsentMs','稀疏无 T · 中位数','ms'],['bAbsentMs','密集无 T · 中位数','ms'],
      ['aTimeout','稀疏有 T · 超时',16],['bTimeout','密集有 T · 超时',16],
      ['aAbsentTimeout','稀疏无 T · 超时',16],['bAbsentTimeout','密集无 T · 超时',16]],
    explain:'稀疏为 8 个字形，密集为 16 个。漏找和误报只计按错。只用有 T 且答对的题算时间差。'},
  {name:'工作记忆更新',id:'two_back',main:'match',higher:['match','different'],lower:[],
    fields:[['match','相同 · 答对',16],['different','不同 · 答对',32],['balanced','两类正确率均值','%'],['matchTimeout','相同 · 超时',16],['diffTimeout','不同 · 超时',32]],
    explain:'两类正确率各占一半。只按“不同”最多得到 50%。每组前两位不计分。'},
  {name:'规则切换',id:'switch',main:'bHit',fields:contrast('沿用','切换'),higher:acc,lower:speed,
    explain:'按相邻两次的规则分组，不看前一题的对错。首题不计分。'},
  {name:'阅读理解与走神体验',id:'reading',main:'correct',higher:['correct'],lower:[],
    fields:[['correct','理解题答对',6],['readMs','纯阅读时间','sec']],
    explain:'阅读用时不含状态提问和答题。两次自报不扣分，不能换算成走神时长。理解还受文章难度、记忆等影响。'},
]
export function num(value:number, digits=1) {
  return Number(value.toFixed(digits)).toString()
}
export function format(value:number|null, type:Field[2]){
  if (value==null) return '—'
  if(type==='sec') return num(value/1000)+' 秒'
  if(type==='%') return num(value)+'%'
  if(type==='ms'||type==='delta') return (type==='delta'&&value>0?'+':'')+num(value)+' 毫秒'
  return num(value)+' / '+type
}
export function means(first: Stats, second: Stats): Stats {
  return Object.fromEntries(Object.keys(first).map(k=>[k,first[k]==null || second[k]==null ? null : (first[k]!+second[k]!)/2]))
}
export function values(s: Session,id: Task) { return s.results[id]!.metrics }
export function sartCounts(s:Session) {
  const {data:raw,sequence}=s.results.sart!
  if(sequence?.length)return {
    omission:sequence.filter(t=>t.answer==='press').length,
    commission:sequence.filter(t=>t.answer==='hold').length,
  }
  if(Array.isArray(raw)&&raw.length===36)return s.results.sart!.version==='1.3'?
    {omission:24,commission:12}:{omission:30,commission:6}
  return Array.isArray(raw) && raw.length===225 ? {omission:200,commission:25} : {omission:40,commission:5}
}
export function consistent(id:Task,sessions:Session[]) {
  return new Set(sessions.map(s=>{
    const attempt=s.results[id]!
    return (attempt.selfPaced?'自由作答':'原规则')+(attempt.version??(id==='sart'?sartCounts(s).omission:'original'))
  })).size===1
}
function memoryCounts(s:Session){
  return s.results.two_back!.version==='1.2'?[6,10]:[16,32]
}
export function unit(s:Session,id:Task,[key,,type]:Field){
  if(key==='omission'||key==='commission')return sartCounts(s)[key]
  if(typeof type!=='number'||s.results[id]?.version!=='1.2')return type
  if(id==='flanker')return 14
  if(id==='switch')return 11
  if(id==='search')return type===32?8:4
  if(id==='two_back')return memoryCounts(s)[key.startsWith('match')?0:1]
  return type
}
export function reading(s: Session) {return s.results.reading!.data as Reading}
export interface ResultBar {
  label:string
  correct:number
  wrong:number
  timeout:number
  total:number
  errorLabel:string
}
// Show conditions separately: a single total would hide interference and switching costs.
export function resultBars(s:Session,i:number):ResultBar[]{
  const dim=dimensions[i]
  const m=values(s,dim.id)
  function count(key:string){
    return unit(s,dim.id,dim.fields.find(f=>f[0]===key)!) as number
  }
  function bar(label:string,correct:number,total:number,timeout=0,errorLabel='答错'){
    return {label,correct,wrong:total-correct-timeout,timeout,total,errorLabel}
  }
  switch(dim.id){
    case 'sart':{
      const press=dim.main==='omission'
      const total=count(dim.main)
      return [bar(press?'该按时按下':'该停时停住',total-m[dim.main]!,total,0,press?'漏按':'误按')]
    }
    case 'flanker':
    case 'switch':{
      const [first,second]=dim.id==='flanker'?['方向一致','方向冲突']:['沿用规则','切换规则']
      return [bar(first,m.aHit!,count('aHit'),m.aTimeout!),bar(second,m.bHit!,count('bHit'),m.bTimeout!)]
    }
    case 'search':
      return [bar('稀疏画面',m.aHit!+m.aAbsentHit!,count('aAllTimeout'),m.aAllTimeout!),
        bar('密集画面',m.bHit!+m.bAbsentHit!,count('bAllTimeout'),m.bAllTimeout!)]
    case 'two_back':
      return [bar('字母相同',m.match!,count('match'),m.matchTimeout!),bar('字母不同',m.different!,count('different'),m.diffTimeout!)]
    case 'reading':
      return [bar('理解题',m.correct!,count('correct'))]
  }
}
export function priorResult(sessions:Session[],i:number){
  const [previous,current]=sessions.slice(-2)
  if(!current || previous.changed || current.changed || !consistent(dimensions[i].id,[previous,current]))return
  return {form:previous.form,rows:resultBars(previous,i)}
}
export const activities = ['呼吸专注','过滤无关线索','分区搜索','短序列更新','看提示分类','分段复述']
export const practiceTips = [
  '留意鼻尖或胸腹的感觉，发现分心时把注意带回呼吸。',
  '先看清目标特征，再忽略周围变化的符号。',
  '把画面分成几块，按固定顺序逐块扫视。',
  '用新的短序列，保留最近两项，再替换最早的一项。',
  '先看提示，确定分类规则后再选择。',
  '每读完一段新材料，试着用一句话概括。',
]
function condition(s:Session,goal:number): string[] {
  const m=values(s,ids[goal])
  switch(goal){
    case 0:return [m.omission!>0?'持续反应中出现漏按':'']
    case 1:return [m.bHit!<m.aHit!?'冲突题答对得更少':'',m.delta!>0?'冲突题用时更长':'']
    case 2:return [m.bMiss!>m.aMiss!?'画面变密时漏找更多':'',m.delta!>0?'密集画面中找到目标用时更长':'']
    case 3:return [m.match!/memoryCounts(s)[0]<m.different!/memoryCounts(s)[1]?'判断“相同”的正确率较低':'']
    case 4:return [m.bHit!<m.aHit!?'换规则时答对得更少':'',m.delta!>0?'换规则时用时更长':'']
    case 5:return [reading(s).probes.includes('在想与文章无关的事')?'阅读中自报想到了其他事':'']
    default:return []
  }
}
export function recommendation(series:Session[],goal:number){
  const [a,b]=series
  const observed=condition(b||a,goal).filter(Boolean)
  if(b && !consistent(ids[goal],[a,b]))return '两次测试版本不同，暂不比较。保留你选择的“'+goals[goal]+'”。'
  const recurring=b && !b.changed && observed.find(x=>condition(a,goal).includes(x))
  if (!b) return observed.length?'这次'+observed[0]+'。换一天再看是否重复。':'一次记录还不能确定哪些表现会重复。'
  if(recurring) return '训练前两次都观察到：'+recurring+'。这与你想改善的“'+goals[goal]+'”一致。'
  return (b.changed?'两次设备条件不同。':'训练前两次没有发现重复的相关困难。')+'保留你选择的“'+goals[goal]+'”。'
}
export function headline(s:Session,i:number){
  const d=dimensions[i], m=values(s,d.id)
  if(i===0) return '该按时跟上了 '+format(sartCounts(s).omission-m.omission!,sartCounts(s).omission)+' 次。'
  if(i===1) return (s.results.sart?.version==='1.3'?'遇到含 3 的数字时，':'遇到单独的 3 时，')+
    format(sartCounts(s).commission-m.commission!,sartCounts(s).commission)+' 次停住了。'
  if(i===2||i===5) {
    const gap=m.aHit!-m.bHit!
    const what=i===2?'方向冲突':'切换规则'
    return (gap===0?'两种条件答对数相同':what+'时'+(gap>0?'少':'多')+'答对 '+Math.abs(gap)+' 题')+
      (m.delta===null?'，正确反应不足，未计算时间差。':m.delta===0?'，用时相同。':
        '，'+(gap===0?what+'时':'')+(m.delta!>0?'慢':'快')+'了 '+format(Math.abs(m.delta!),'ms')+'。')
  }
  if(i===3) return '稀疏、密集画面中分别找到了 '+m.aHit+' 和 '+m.bHit+' 个目标，每种各有 '+(s.results.search?.version==='1.2'?4:16)+' 个。'
  if(i===4) return '判断“相同”的正确率为 '+num(m.match!/memoryCounts(s)[0]*100)+'%，“不同”为 '+num(m.different!/memoryCounts(s)[1]*100)+'%。'
  return '理解题答对 '+m.correct+' / 6 题。两次提问中，'+reading(s).probes.filter(x=>x==='在想与文章无关的事').length+' 次自报在想其他事。'
}
export function comparison(series:Session[],i:number) {
  const dim=dimensions[i], [a,b,c,d]=series.map(s=>values(s,dim.id))
  if (!b) return headline(series[0],i)
  if (!consistent(dim.id,series)) return '不同题量、规则或材料的记录分开显示，不作前后比较。'
  if (series.some(s=>s.changed)) return '继续观察：设备或浏览器有变动，受影响的记录不参与均值比较。'+headline(series.at(-1)!,i)
  if(!c) {
    if (i===1 && b.commission!<a.commission! && b.mean!==null && a.mean!==null && b.mean>a.mean)
      return '第二次少误按 '+(a.commission!-b.commission!)+' 次，平均反应慢了 '+num(b.mean-a.mean)+' 毫秒，可能是答得更谨慎。'
    return 'A：'+headline(series[0],i)+' B：'+headline(series[1],i)
  }
  const pre=means(a,b)
  const field=dim.fields.find(f=>f[0]===dim.main)!
  const desc=(m:Stats)=>format(m[dim.main],unit(series[0],dim.id,field))
  const numbers=field[1]+'：训练前均值 '+desc(pre)+'，'+(d?'训练后均值 '+desc(means(c,d)):'C 为 '+desc(c))+'。'
  if (!d) return '初步观察。'+numbers+'需要 D 再确认。'
  const changes=[...dim.higher,...dim.lower].map(k=>{
    const sign=dim.higher.includes(k)?1:-1
    const field=dim.fields.find(f=>f[0]===k)!
    if(pre[k]===null||c[k]===null||d[k]===null) return {field,dir:'missing'}
    // An unchanged pair such as [31, 32] straddles its own mean of 31.5.
    if ((a[k]===c[k] && b[k]===d[k]) || (a[k]===d[k] && b[k]===c[k]))
      return {field,dir:'same'}
    const base=Number(num(pre[k]!))
    const x=sign*(Number(num(c[k]!))-base),y=sign*(Number(num(d[k]!))-base)
    const dir=x*y<0?'mixed':x<0||y<0?'down':x*y>0?'up':'same'
    return {field,dir}
  })
  const mixed = changes.find(change=>change.dir==='mixed')
  const down = changes.find(change=>change.dir==='down')
  const up = changes.find(change=>change.dir==='up')
  const missing = changes.find(change=>change.dir==='missing')
  const describe=(field:Field)=>{
    const [key,name]=field,type=unit(series[0],dim.id,field)
    return name+'：训练前均值 '+format(pre[key],type)+'，C 为 '+format(c[key],type)+'，D 为 '+format(d[key],type)+'。'
  }
  if (mixed) return '继续观察：两次复测的变化方向相反。'+describe(mixed.field)
  if (down) {
    const [key]=down.field
    const first=key===dim.main?'':numbers
    return first+'继续观察：'+describe(down.field)
  }
  if (missing) return numbers+'继续观察：“'+missing.field[1]+'”缺少足够的有效反应。'
  if (i===2 || i===5) {
    const [before,again,after,repeat]=[a,b,c,d].map(m=>m.aHit!-m.bHit!)
    if (before===again && after===repeat && before>after && after>=0 &&
        c.delta!<=pre.delta! && d.delta!<=pre.delta!) {
      const label=i===2?'冲突题与一致题':'切换题与沿用题'
      return numbers+label+'的正确数差距从两次各 '+before+' 题缩小到各 '+after+' 题，额外用时也没有增加。'
    }
  }
  if (up) {
    const [key,name]=up.field
    const how=dim.higher.includes(key)?'高':'低'
    return (key===dim.main?numbers:describe(up.field))+'两次复测的“'+name+'”都'+how+'于训练前均值。'
  }
  return numbers+'两次复测未出现一致的增减。'
}
