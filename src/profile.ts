import {average,deviation,median} from './scoring.ts'
import {analysisInput,type AnalysisInput,type Group} from './analysisInput.ts'
import type {Session} from './study.ts'
import {axisLabels} from './ai.ts'

// Local descriptive rules for one session.
export const ruleVersion='focus-local/1.1'
const rate=(g:Group)=>g.hit/g.n
const fraction=(g:Group)=>g.hit+' / '+g.n
function contrast(simple:Group,hard:Group){
  if(simple.ms.length<2||hard.ms.length<2)return null
  const first=median(simple.ms)!, second=median(hard.ms)!
  return (.3*rate(simple)+.7*rate(hard))*(.8+.2*Math.min(1,first/second))
}
function cost(simple:Group,hard:Group){
  if(simple.ms.length<2||hard.ms.length<2)return '正确反应不足，未计算用时差'
  const delta=Math.round(median(hard.ms)!-median(simple.ms)!)
  return delta===0?'两组用时相同':(delta>0?'慢':'快')+'了 '+Math.abs(delta)+' 毫秒'
}
function interruption({source,formal,other}:AnalysisInput['context']){
  if(source==='legacy')return '旧记录仅保存正式中断 '+formal+' 次，其他阶段没有记录。'
  if(!formal&&!other)return '这轮没有记录到页面失焦。'
  const base='正式作答时失焦 '+formal+' 次，其他阶段 '+other+' 次。'
  if(!formal)return base+'失焦都发生在正式作答之外。'
  return base+(formal>=2?'这轮几次中断可能与工作消息、切换窗口或注意转移有关。建议找一个不受打扰的时段再试。':
    '切换窗口或处理消息都可能触发记录。中断的项目已重做。')
}

const styles={
  cruise:'稳步巡航型',select:'目标聚焦型',adapt:'灵活应变型',even:'均衡协调型',mixed:'组合型',pending:'暂不分型',
}
type StyleId=keyof typeof styles
function classify(scores:(number|null)[],reason:string){
  function style(id:StyleId,evidence:string){
    return {id,name:styles[id],evidence}
  }
  if(reason)return style('pending',reason)
  if(scores.some(x=>x===null))return style('pending','部分条件的有效计时不足。下次先试练，再按平时的节奏完成六项。')
  const v=scores as number[]
  const pairs=[
    {id:'cruise',label:'持续专注和节奏稳定',mean:(v[0]+v[1])/2},
    {id:'select',label:'反应抑制和干扰过滤',mean:(v[2]+v[3])/2},
    {id:'adapt',label:'信息更新和灵活切换',mean:(v[4]+v[5])/2},
  ] as const
  const [top,next]=[...pairs].sort((a,b)=>b.mean-a.mean)
  const low=Math.min(...v),high=Math.max(...v)
  if(top.mean<70)return style('pending','这轮的几组表现都需要再观察。先确认按键和规则，再换一个时段复测。')
  if(low>=80&&high-low<=10)return style('even','六个指数都在 '+low+' 到 '+high+' 之间，最大差距为 '+(high-low)+' 分。')
  const i={cruise:0,select:2,adapt:4}[top.id]
  if(top.mean-next.mean>=6&&Math.min(v[i],v[i+1])>=70)return style(top.id,top.label+'平均 '+top.mean+' 分，领先第二组 '+(top.mean-next.mean)+' 分。')
  // A high average can hide a split pair. Describe the actual leading indices.
  const ranked=v.map((score,i)=>({score,i})).sort((a,b)=>b.score-a.score)
  const [a,b]=ranked
  const tags=['专注','稳拍','自控','筛选','更新','应变']
  return {...style('mixed',axisLabels[a.i]+' '+a.score+' 分，'+axisLabels[b.i]+' '+b.score+' 分。'),
    name:tags[a.i]+tags[b.i]+'型'}
}

export function analyzeLocal(input:AnalysisInput){
  const {groups:g,context,keyMs,readingMs}=input
  const all=Object.values(g)
  const total=all.reduce((n,x)=>n+x.n,0),hits=all.reduce((n,x)=>n+x.hit,0)
  const {go,stop,same,conflict,sparse,dense,match,different,repeat,shift,read}=g
  const pairs=[[same,conflict],[sparse,dense],[match,different],[repeat,shift]]
  const arrows=pairs.flat()
  const misses=arrows.reduce((n,x)=>n+x.miss,0),n=arrows.reduce((n,x)=>n+x.n,0)
  const goOK=go.hit>=go.n/2
  const pairOK=pairs.map(([a,b])=>a.miss+b.miss<=(a.n+b.n)/2)
  const few=keyMs===null||!goOK||pairOK.includes(false)
  const directionTasks=['flanker','search','two_back','switch'] as const
  const reasons=directionTasks.map((id,i)=>pairOK[i]&&!input.singleDirection.includes(id))
  const [flankOK,searchOK,memoryOK,switchOK]=reasons
  const names=['只看中间','寻找字母 T','往前数两格','看提示换规则']
  const oneKey=names.filter((_,i)=>!reasons[i]).join('、')
  const reason=few?'有效按键不足。请确认按键能正常响应，再试一次。':
    oneKey?'「'+oneKey+'」仅使用了一个方向键，请确认左右键规则后再试。':''
  const stable=[go,same,repeat].filter((x,i)=>[goOK,flankOK,switchOK][i]&&x.ms.length>=4)
  const cv=median(stable.map(x=>deviation(x.ms)!/average(x.ms)!))
  const sum=rate(go)+rate(stop)
  const flank=contrast(same,conflict),search=contrast(sparse,dense)
  const scores=[
    goOK&&!pairOK.includes(false) ? .5*rate(go)+.3*(1-misses/n)+.2*rate(read) : null,
    stable.length>=2?average(stable.map(rate))!/(1+cv!):null,
    goOK ? 2*rate(go)*rate(stop)/sum : null,
    flankOK&&searchOK&&flank!==null&&search!==null ? .6*flank+.4*search : null,
    memoryOK ? .7*(rate(match)+rate(different))/2+.3*rate(read) : null,
    switchOK ? contrast(repeat,shift) : null,
  ].map(v=>keyMs===null||v===null||!Number.isFinite(v)?null:Math.round(100*v))
  const labels=axisLabels
  const explanations=[
    '数字漏按 '+go.miss+' 次，方向键任务超时 '+misses+' 次，阅读答对 '+fraction(read)+'。三项分别占 50%、30%、20%。',
    stable.length<2?'至少需要两组各有四次正确反应。':'在 '+stable.length+' 组可比条件中，反应时间的相对波动中位数为 '+(cv!*100).toFixed(1)+'%。波动越小、答得越准，指数越高。',
    '该停时停住 '+fraction(stop)+'，该按时按下 '+fraction(go)+'。两项都做好，指数才会高。',
    '冲突箭头答对 '+fraction(conflict)+'，比一致条件'+cost(same,conflict)+'。密集搜索答对 '+fraction(dense)+'。两项还比较了不同难度的正确反应用时。',
    '字母相同答对 '+fraction(match)+'，不同答对 '+fraction(different)+'。两类等权后占 70%，阅读理解占 30%。',
    '切换规则答对 '+fraction(shift)+'，沿用规则答对 '+fraction(repeat)+'。切换时与沿用时相比，'+cost(repeat,shift)+'。',
  ]
  const axes=scores.map((score,i)=>({label:labels[i],score,detail:explanations[i]}))
  const style=classify(scores,reason)
  const byGap=[
    {gap:rate(go)-rate(stop),line:'该停时误按'+(stop.n-stop.hit)+'次，该按时漏按'+go.miss+'次，先看清数字再动手。'},
    {gap:rate(same)-rate(conflict),line:'冲突答对'+conflict.hit+'/'+conflict.n+'，一致答对'+same.hit+'/'+same.n+'，先找中央箭头。'},
    {gap:rate(sparse)-rate(dense),line:'密集答对'+dense.hit+'/'+dense.n+'，稀疏答对'+sparse.hit+'/'+sparse.n+'，试着逐行搜索。'},
    {gap:rate(different)-rate(match),line:'相同答对'+match.hit+'/'+match.n+'，不同答对'+different.hit+'/'+different.n+'，留意前两位。'},
    {gap:rate(repeat)-rate(shift),line:'切换答对'+shift.hit+'/'+shift.n+'，沿用答对'+repeat.hit+'/'+repeat.n+'，先确认新规则。'},
  ].sort((a,b)=>b.gap-a.gap)
  const gap=byGap[0]
  const brief=style.id==='pending'?style.evidence:gap.gap>=.12?gap.line:
    '本轮答对'+hits+'/'+total+'，按键中位数'+Math.round(keyMs!)+'毫秒。'
  const low=Math.min(...scores.map(v=>v??Infinity))
  const practice=style.id!=='pending'&&style.id!=='even'&&scores.filter(v=>v===low).length===1?
    {label:labels[scores.indexOf(low)]}:undefined
  return {version:ruleVersion,axes,style,brief,practice,context:interruption(context),losses:context.formal+context.other,
    total,hits,accuracy:hits/total,keyMs,readingMs}
}
export function profile(s:Session){return analyzeLocal(analysisInput(s))}
