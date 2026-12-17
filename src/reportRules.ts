import {keys,type AnalysisInput,type Group} from './analysisInput.ts'
import {type AiReport,type ReportInput,type Row,conditions,summarize} from './ai.ts'
import {tasks} from './bank.ts'
import {analyzeLocal} from './profile.ts'
import {median} from './scoring.ts'
import matching from './matching.json' with {type:'json'}
const t=matching.thresholds

// The API receives trials, never scores supplied by the client. Reuse the six local formulas.
export function measurements(input:ReportInput):AnalysisInput{
  const {rows,focus}=input
  const groups={} as AnalysisInput['groups']
  for(const condition of keys)groups[condition]={n:0,hit:0,miss:0,ms:[]}
  const pressed:number[]=[],reading:number[]=[]
  const singleDirection:AnalysisInput['singleDirection']=[]
  for(const row of rows){
    const {answer,correct,ms,condition}=row
    if(correct===null||condition==='watch'||condition==='start')continue
    const group=groups[condition]
    group.n++
    if(correct)group.hit++
    else if(answer===null||condition==='go')group.miss++
    if(ms===null)continue
    if(row.task==='reading'){reading.push(ms);continue}
    pressed.push(ms)
    if(correct&&(row.task!=='search'||row.expected==='right'))group.ms.push(ms)
  }
  for(const task of ['flanker','search','two_back','switch'] as const){
    const dirs=new Set(rows.filter(r=>r.task===task&&r.correct!==null&&r.answer).map(r=>r.answer))
    if(dirs.size===1)singleDirection.push(task)
  }
  return {schema:'focus-input/1',groups,keyMs:median(pressed),readingMs:median(reading),singleDirection,
    context:{formal:focus.formal,other:focus.other,source:focus.legacy?'legacy':'events'},rules:[input.schema]}
}

const pairs=[
  {a:'repeat',b:'shift',first:'沿用原规则',second:'换规则',why:'刚换了要求，手上还容易沿着上一步走。',idea:'切换任务时留下接续点，先摸清新要求再接着做。'},
  {a:'same',b:'conflict',first:'箭头同向',second:'两侧箭头干扰',why:'当几个提示互相打架时，先弄清哪一个说了算，可能更省力。',idea:'从互相竞争的信号中选出真正影响判断的线索。'},
  {a:'sparse',b:'dense',first:'图形稀疏',second:'图形密集',why:'东西挤在一起时，让目光有个固定的落点，可能比来回扫更轻松。',idea:'把密集信息分区，避免来回找和漏看。'},
  {a:'different',b:'match',first:'和前两位字母不同',second:'和前两位字母相同',why:'隔了几步再认出之前见过的内容，可能要多想一会儿。',idea:'更新信息时保留一处可以回看的记录。'},
  {a:'go',b:'stop',first:'需要按键',second:'需要停手',why:'节奏一熟悉，偶尔要停下来的那一下反而更费心。',idea:'给熟悉动作里的例外留出一个停顿。'},
] as const
type Comparison=typeof pairs[number]
type Topic=Comparison['b']|'go'|'read'|'steady'|'pace'
type Finding={
  topic:Topic;mode:'accuracy'|'time'|'omission'|'reading'|'pace'|'balanced'
  observation:string; meaning:string; direction:string; anchor:typeof keys[number]; recovered?:number
}
const rate=(x:Group)=>x.hit/x.n
const count=(x:Group)=>x.hit+'/'+x.n
const wrong=(x:Group)=>x.n-x.hit
function findPattern({groups:g,readingMs}:AnalysisInput,errors:number,steady:number|null):Finding{
  const matches=pairs.map(pair=>{
    const a=g[pair.a],b=g[pair.b]
    const delta=rate(a)-rate(b)
    const base=median(a.ms),hard=median(b.ms)
    const time=base!==null&&hard!==null&&a.ms.length>=t.minTimes&&b.ms.length>=t.minTimes?hard-base:null
    return {pair,a,b,delta,time,base}
  })
  // A single slip, particularly on the six-item subtests, cannot define a profile.
  const gap=matches.filter(m=>m.delta>=t.accuracyGap&&wrong(m.b)>=t.minErrors&&m.delta*m.b.n>=t.weightedGap)
    .sort((x,y)=>y.delta-x.delta)[0]
  if(gap){
    const {pair,a,b}=gap
    const concentrated=errors>0&&wrong(b)*2>=errors
    const overview=concentrated?(errors===wrong(b)?'这轮的 '+errors+' 次失误都出现在':'这轮 '+errors+' 次失误里，有 '+wrong(b)+' 次出现在')+pair.second+'时。':''
    return {topic:pair.b,mode:'accuracy',anchor:pair.b,direction:pair.idea,
      observation:overview+pair.first+'时，你答对了 '+count(a)+'，'+pair.second+'时是 '+count(b)+'。',
      meaning:b.miss>=2&&b.miss*2>=wrong(b)?'其中有 '+b.miss+' 次没赶上作答时间。下次可以给自己多留一点反应的余地。':pair.why}
  }
  if(g.go.miss>=t.missedGo){
    const correctHold=g.stop.hit
    return {topic:'go',mode:'omission',anchor:'go',observation:'需要按键的 '+g.go.n+' 次里，有 '+g.go.miss+' 次没按下。需要停手的 '+g.stop.n+' 次里，你停住了 '+correctHold+' 次。',
      meaning:'遇到一连串相似的步骤时，值得看看自己容易在哪一步漏掉提示。',direction:'为重复事项做轻量的外部提醒，避免错过需要行动的那一步。'}
  }
  if(wrong(g.read)>=t.readingErrors){
    return {topic:'read',mode:'reading',anchor:'read',observation:'读完三小段材料后，'+g.read.n+' 道阅读题里你答对了 '+g.read.hit+' 道。'+(readingMs===null?'':'每道题的作答时间中位数是 '+(readingMs/1000).toFixed(1)+' 秒。'),
      meaning:'六道阅读题能给的线索有限。下次可以留意一下，读完后最先忘的是结论，还是附带的条件。',direction:'把读到的要求转换为自己的话，抓住条件和例外。'}
  }
  const slower=matches.filter(m=>m.time!==null&&m.base!==null&&m.time>=t.extraMs&&m.time>=t.extraRatio*m.base
    &&rate(m.b)>=t.heldAccuracy&&m.delta<=t.maxDrop).sort((x,y)=>y.time!-x.time!)[0]
  if(slower){
    const {pair,a,b,time}=slower
    return {topic:pair.b,mode:'time',anchor:pair.b,
      observation:pair.first+'时答对 '+count(a)+'，'+pair.second+'时答对 '+count(b)+'。'+(pair.b==='dense'?'只看有 T 且找对的题，':'只看答对的题，')+'后者的反应中位数多了 '+Math.round(time!)+' 毫秒。',
      meaning:'虽然多花了一点时间，你还是答得很准。碰到类似情形，给自己留出这一眼的工夫就挺好。',direction:'在更费心的环节保留核对时间。'+pair.idea}
  }
  if(steady!==null&&steady>=t.variation){
    return {topic:'pace',mode:'pace',anchor:'go',
      observation:'只看规则不变且答对的几组题，反应时间的相对波动中位数是 '+(steady*100).toFixed(1)+'%。该按的数字里，你抓住了 '+count(g.go)+' 次。',
      meaning:'即使做着相近的事，有几次你也会多想一会儿。可以看看什么样的自然停顿最容易让你接着做下去。',direction:'根据自己的节奏安排小段工作，用完成的内容决定何时停一下。'}
  }
  const strongest=[...matches].sort((x,y)=>Math.min(rate(y.a),rate(y.b))-Math.min(rate(x.a),rate(x.b)))[0]
  const {pair,a,b}=strongest
  const bothGood=Math.min(rate(a),rate(b))>=t.heldAccuracy
  return {topic:'steady',mode:'balanced',anchor:pair.b,
    observation:pair.first+'时你答对 '+count(a)+'，'+pair.second+'时答对 '+count(b)+'。',
    meaning:bothGood?'两种情形下你都答得挺准。想把这份稳定带到别处，可以先留意自己刚才是怎么开始的。':'这轮表现有些起伏，还看不出哪种变化最容易绊住你。先选一个熟悉的小场景观察就好。',
    direction:bothGood?'保持已经奏效的做法，给注意力留出余量，无需刻意提速。':'用可观察的小步骤探索适合自己的方法，别推断固定短板。'}
}

// Choose an actual, inspectable observation only after comparing groups.
function exampleTrial({rows}:ReportInput,finding:Finding,summary:ReturnType<typeof summarize>){
  const {mode,anchor}=finding
  const measured=(r:Row)=>r.correct&&r.ms!==null&&(r.task!=='search'||r.expected==='right')
  const group=mode==='pace'?summary.groups.filter(g=>['go','same','repeat'].includes(g.key)&&g.cvPercent!==null)
    .sort((a,b)=>b.cvPercent!-a.cvPercent!)[0]:summary.groups.find(g=>g.key===anchor)!
  const pool=rows.filter(r=>r.condition===group.key&&r.correct!==null)
  const distance=(r:Row)=>Math.abs(r.ms!-group.correctMedianMs!)
  const timed=pool.filter(measured).sort((a,b)=>distance(a)-distance(b))
  const errors=pool.filter(r=>!r.correct)
  const mostlyLate=group.timeouts>=2&&group.timeouts*2>=errors.length
  const example=mode==='pace'?timed.at(-1):mode==='time'?timed[0]:
    mode==='balanced'?pool.find(r=>r.correct):errors.find(r=>(r.answer===null)===mostlyLate)??errors[0]
  if(!example)return null
  const {task,n,expected,answer,ms,correct}=example
  const keys:Record<string,string>={left:'左',right:'右',hold:'停手',press:'按下'}
  const when=ms===null?'':task==='reading'?(ms/1000).toFixed(1)+' 秒后':Math.round(ms)+' 毫秒后'
  const label=mode==='pace'?'同类题中':({
    go:'这题需要按键',stop:'这题需要停手',conflict:'两侧与中央方向相反',shift:'刚换规则',
    dense:'图形较密',match:'字母与前两位相同',read:'读完短文后',
  } as Record<string,string>)[example.condition]??conditions[example.condition]+'时'
  const fact=answer===null?expected==='hold'?'你按要求停住了。':task==='reading'?'这题没有作答。':'你没在时限内回应。':
    answer==='hold'?when+(correct?'你选择了停手。':'你选择了停手，正确操作是按空格。'):
    expected==='hold'?when+'你按了空格。':
    correct?when+'你答对了。':when+'你选了'+(keys[answer]??answer)+'，正确答案是'+(keys[expected!]??expected)+'。'
  const next=rows[rows.indexOf(example)+1]
  return {row:example,next:next?.task===task&&next.correct!==null?next:null,
    group:{correct:group.correct,total:group.total,timeouts:group.timeouts,correctMedianMs:group.correctMedianMs},
    heading:tasks[task].title+' · 第 '+n+' 题',fact:label+'，'+fact}
}

export function ruleReport(input:ReportInput){
  const measured=measurements(input),p=analyzeLocal(measured)
  const summary=summarize(input)
  const variability=summary.groups.filter(g=>['go','same','repeat'].includes(g.key)&&g.cvPercent!==null)
  const cv=variability.length>=2?median(variability.map(g=>g.cvPercent!/100)):null
  const finding=findPattern(measured,p.total-p.hits,cv)
  if(finding.mode==='accuracy'){
    const follow=input.rows.flatMap((r,i)=>{
      const next=input.rows[i+1]
      return r.condition===finding.anchor&&r.correct===false&&next?.task===r.task&&next.correct!==null?[next.correct]:[]
    })
    if(follow.length>=2&&follow.every(Boolean)&&follow.length===wrong(measured.groups[finding.anchor])){
      finding.recovered=follow.length
      finding.meaning='这 '+follow.length+' 次失误之后，紧接着的那道题你都答对了。'
        +(finding.topic==='shift'?'你很快就能接上新节奏。下次，把多想一拍的时间留给要求刚变的那一刻就好。':finding.meaning)
    }
  }
  const selected=measured.groups[finding.anchor]
  const anchor=conditions[finding.anchor]+'答对'+count(selected)
  const phrase={accuracy:'换个做法时可以给自己留点余地',time:'多花一点时间也能守住准确率',omission:'重复的步骤可以加个小提醒',
    reading:'读完试着用自己的话再说一遍',pace:'不妨试着跟着自己的节奏做事',balanced:'可以留意哪些做法帮到了自己'}[finding.mode]
  return {finding,axes:p.axes,style:p.style,brief:anchor+'，'+phrase+'。',summary,
    example:exampleTrial(input,finding,summary),experiment:experimentFor(finding.topic)}
}

// Pick one observable experiment from the same pattern, including in offline reports.
const experiments:Record<Topic,string>={
  shift:'今天离开一件没做完的事之前，写半句“回来先……”。回来时看看，还需要从头翻记录吗？',
  conflict:'下次同时收到几条不同意见，问自己“现在要定的是哪件事？” 再看一眼，哪些消息其实可以晚点回？',
  dense:'找文件时只展开一个文件夹，看完再换下一个。留意一下，有没有少翻几次同一个地方。',
  match:'听到计划变更，试着跟对方说一遍“原来是……现在改成……”。过一会儿看看，哪一版最先浮现在脑海里？',
  stop:'下次准备顺手点开一条通知，等手里的这句话写完。到时候再看，还值得现在就打开吗？',
  go:'把今天出门要带的东西放在钥匙旁。出门那一下，看这条小线索有没有帮你省一次折返。',
  read:'读完下一段，合上书说说它在什么条件下成立。再翻回去看看，有哪一点跟你记得的不一样？',
  steady:'下次做一件顺手的事，记住你是从哪一步开始的。明天还从那一步开始，看看进入状态会不会更容易。',
  pace:'今天挑一件长任务，做到一个自然的段落就停一下。回来时试试看，能不能直接接上刚才的思路？',
}
export const experimentFor=(topic:Topic)=>experiments[topic]

// Indices pair the two lines per scene in cached 2.1 reports.
export const settings=[
  {key:'life',label:'生活',indices:[0,2]},
  {key:'study',label:'学习',indices:[1,4]},
  {key:'work',label:'工作',indices:[3,5]},
] as const

// Short, explicitly local alternatives for offline or expired invitations.
const examples:Record<Topic,[string,string,string]>={
  shift:['中途接个电话，回来先确认手头要做的下一步。','解法变了，在笔记里标出第一个不同的步骤。','临时换分工时，复述一遍自己新接手的任务。'],
  conflict:['想专心听对方说话时，把手机屏幕扣在桌上。','听讲前先写下这节课最想弄明白的一个问题。','几条意见同时到，先确认今天必须改哪一条。'],
  dense:['在一长串消息里找时间，直接搜索日期。','看表格时，先遮住与当前问题无关的列。','核对一行数据后做个标记，再移到下一行。'],
  match:['安排有变，直接更新日历里原来的那条提醒。','记下新结论时，把旧结论里变动的词圈出来。','散会前和同伴确认最后确定的版本。'],
  stop:['拿起手机前先说出这次要打开哪个应用。','想直接跳过熟悉的题干时，先找例外条件。','点发送前，停一拍核对收件人和附件。'],
  go:['出门要带的东西放到钥匙旁边。','听完一小节，停笔说一句刚才讲了什么。','把需要跟进的回复留在待办里，标上时间。'],
  read:['读通知时，先找出自己要做什么、何时做。','合上讲义，试着说出结论成立的条件。','收到长说明，先用自己的话确认交付要求。'],
  steady:['记下今天最容易专心的时间，明天再试一次。','保留今天读起来最顺的那种记笔记方式。','把需要集中精力的事放在顺手的时间段。'],
  pace:['注意力飘开时，先停一下，再接着做眼前这件事。','听讲卡住时，标下问题，先跟上下一段。','先写完一个段落，回头再集中改措辞。'],
}
export function localAdvice(topic:Topic,summary?:ReturnType<typeof summarize>,formal=0){
  const [life,study,work]=examples[topic]
  const read=summary?.groups.find(g=>g.key==='read')
  const stop=summary?.groups.find(g=>g.key==='stop')
  const text={
    life:stop&&stop.total-stop.correct>=2?examples.stop[0]:life,
    study:read&&read.total-read.correct>=t.readingErrors?examples.read[1]:study,
    work:formal>0?'中途要离开时，写下回来先做哪一步。':work,
  }
  return settings.map(({key,label})=>({key,label,text:text[key]}))
}

export function contextualAdvice(report?:AiReport){
  if(!report?.evidence)return null
  const {evidence}=report
  const paragraphs=settings.map(({key,label,indices})=>{
    const prefix=label+'｜'
    const lines=indices.map(i=>evidence[i])
    if(!lines.every(s=>s.startsWith(prefix)&&s.length>=prefix.length+10))return null
    return {key,label,text:lines.map(s=>s.slice(prefix.length)).join('')}
  })
  return paragraphs.every(p=>p!==null)?paragraphs:null
}
