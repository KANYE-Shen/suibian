import {keys,type AnalysisInput,type Group} from './analysisInput.ts'
import {type AiReport,type ReportInput,conditions,summarize} from './ai.ts'
import {analyzeLocal} from './profile.ts'
import {median} from './scoring.ts'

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
    else if(answer===null)group.miss++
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
    context:{formal:focus.formal,other:focus.other,source:focus.legacy?'legacy':'events'},rules:['focus-trials/1']}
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
    const time=base!==null&&hard!==null&&a.ms.length>=3&&b.ms.length>=3?hard-base:null
    return {pair,a,b,delta,time,base}
  })
  // A single slip, particularly on the six-item subtests, cannot define a profile.
  const gap=matches.filter(m=>m.delta>=.12&&wrong(m.b)>=2&&m.delta*m.b.n>=1.5)
    .sort((x,y)=>y.delta-x.delta)[0]
  if(gap){
    const {pair,a,b}=gap
    const concentrated=errors>0&&wrong(b)*2>=errors
    const overview=concentrated?(errors===wrong(b)?'这轮的 '+errors+' 次失误都出现在':'这轮 '+errors+' 次失误里，有 '+wrong(b)+' 次出现在')+pair.second+'时。':''
    return {topic:pair.b,mode:'accuracy',anchor:pair.b,direction:pair.idea,
      observation:overview+pair.first+'时，你答对了 '+count(a)+'，'+pair.second+'时是 '+count(b)+'。',
      meaning:b.miss>=2&&b.miss*2>=wrong(b)?'其中有 '+b.miss+' 次没赶上作答时间。下次可以给自己多留一点反应的余地。':pair.why}
  }
  if(g.go.miss>=3){
    const correctHold=g.stop.hit
    return {topic:'go',mode:'omission',anchor:'go',observation:'需要按键的 '+g.go.n+' 次里，有 '+g.go.miss+' 次没按下。需要停手的 '+g.stop.n+' 次里，你停住了 '+correctHold+' 次。',
      meaning:'遇到一连串相似的步骤时，值得看看自己容易在哪一步漏掉提示。',direction:'为重复事项做轻量的外部提醒，避免错过需要行动的那一步。'}
  }
  if(wrong(g.read)>=2){
    return {topic:'read',mode:'reading',anchor:'read',observation:'读完三小段材料后，'+g.read.n+' 道阅读题里你答对了 '+g.read.hit+' 道。'+(readingMs===null?'':'每道题的作答时间中位数是 '+(readingMs/1000).toFixed(1)+' 秒。'),
      meaning:'六道阅读题能给的线索有限。下次可以留意一下，读完后最先忘的是结论，还是附带的条件。',direction:'把读到的要求转换为自己的话，抓住条件和例外。'}
  }
  const slower=matches.filter(m=>m.time!==null&&m.base!==null&&m.time>=100&&m.time>=.2*m.base
    &&rate(m.b)>=.85&&m.delta<=.05).sort((x,y)=>y.time!-x.time!)[0]
  if(slower){
    const {pair,a,b,time}=slower
    return {topic:pair.b,mode:'time',anchor:pair.b,
      observation:pair.first+'时答对 '+count(a)+'，'+pair.second+'时答对 '+count(b)+'。'+(pair.b==='dense'?'只看有 T 且找对的题，':'只看答对的题，')+'后者的反应中位数多了 '+Math.round(time!)+' 毫秒。',
      meaning:'虽然多花了一点时间，你还是答得很准。碰到类似情形，给自己留出这一眼的工夫就挺好。',direction:'在更费心的环节保留核对时间。'+pair.idea}
  }
  if(steady!==null&&steady>=.2){
    return {topic:'pace',mode:'pace',anchor:'go',
      observation:'只看规则不变且答对的几组题，反应时间的相对波动中位数是 '+(steady*100).toFixed(1)+'%。该按的数字里，你抓住了 '+count(g.go)+' 次。',
      meaning:'即使做着相近的事，有几次你也会多想一会儿。可以看看什么样的自然停顿最容易让你接着做下去。',direction:'根据自己的节奏安排小段工作，用完成的内容决定何时停一下。'}
  }
  const strongest=[...matches].sort((x,y)=>Math.min(rate(y.a),rate(y.b))-Math.min(rate(x.a),rate(x.b)))[0]
  const {pair,a,b}=strongest
  const bothGood=Math.min(rate(a),rate(b))>=.85
  return {topic:'steady',mode:'balanced',anchor:pair.b,
    observation:pair.first+'时你答对 '+count(a)+'，'+pair.second+'时答对 '+count(b)+'。',
    meaning:bothGood?'两种情形下你都答得挺准。想把这份稳定带到别处，可以先留意自己刚才是怎么开始的。':'这轮表现有些起伏，还看不出哪种变化最容易绊住你。先选一个熟悉的小场景观察就好。',
    direction:bothGood?'保持已经奏效的做法，给注意力留出余量，无需刻意提速。':'用可观察的小步骤探索适合自己的方法，别推断固定短板。'}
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
  return {finding,axes:p.axes,style:p.style,brief:anchor+'，'+phrase+'。',summary,experiment:experimentFor(finding.topic)}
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
  shift:[
    '临时换了见面地点，顺手把导航里的旧地址换掉。等到出门，就不用翻遍群聊找那条消息了。',
    '老师换一种解法时，先问一句“从哪一步开始不一样了？”前面相同的部分就不用再抄一遍。',
    '小组临时改了分工，先跟同伴对一下“这次我交哪一部分？”再接着做，省得两个人忙了同一件事。',
  ],
  conflict:[
    '朋友们在群里同时聊时间和地点，先定下你最在意的一件事。比如，末班车前能不能赶回来？',
    '看讲解视频之前，带着一个自己想弄明白的问题。讲到那里时停一停，试着用自己的话回答。',
    '收到几条互相矛盾的修改意见，找对方确认“这页最希望读者记住什么？”再决定留哪一句。',
  ],
  dense:[
    '超市里一整排包装长得很像，先找熟悉的颜色，再看规格。这样只需要细看几瓶。',
    '读满是数字的表格时，拿张纸遮住暂时用不到的行。读到下一行，再把纸往下移一点。',
    '检查一份长名单时，先把暂时用不到的列收起来。姓名和要核对的那一列挨着，眼睛就不用来回跑。',
  ],
  match:[
    '朋友改了集合时间，直接改原来的日历提醒。这样手机响起来时，看到的就是最新安排。',
    '碰到两个很像的概念，找一个只符合其中一个的例子。下次再见到它们，想想那个例子就有了区分的依据。',
    '讨论到一半有人改了主意，顺着问一句“原来那条还保留吗？”免得散会后各自照着不同的版本做。',
  ],
  stop:[
    '睡前只想拿手机设个闹钟，试试直接用语音设好。屏幕都不用点开，也就少了顺手刷一会儿的机会。',
    '看到熟悉的结论，先别急着翻页。想一个它不成立的例子，往往就能看清最容易略过的条件。',
    '给几个人分别发材料时，最后再填收件人。顺手按下发送之前，刚好有机会看一眼附件给谁。',
  ],
  go:[
    '晾好衣服后，把空衣篮放到晚上会经过的地方。看到它，就能想起还有衣服没收。',
    '听课时冒出一个问题，先记下一个关键词。等老师讲完这一段，你还找得回刚才想问的事。',
    '等同伴回复才能继续的事，留在待办里，写上在等谁。下次打开就知道该接着问哪一件。',
  ],
  read:[
    '看到活动通知时，先想想“如果我要去，最晚哪天得报名？”带着这句话读，日期就有了用处。',
    '读到一段新知识，想象朋友问“这在什么时候用得上？”试着举个身边的例子，再往下读。',
    '接到一段长说明，把最后要交的东西说给对方听。要是双方想的不同，现在就有机会改。',
  ],
  steady:[
    '想养成一个小习惯，就把它接在每天顺手会做的事后面。比如等水烧开的时候，顺手浇花。',
    '有一段读得很顺时，停下来想想刚才做了什么。是先看了小标题，还是先看了例子？下一段也试试。',
    '把步骤相近的事放在一起做。比如趁刚看完一份材料，直接把要给同伴的回复写完。',
  ],
  pace:[
    '收拾房间时，挑一个抽屉开始。整理完再看看还有没有兴致继续，这样随时停下也有个清爽的地方。',
    '听讲卡在一句话上，可以暂停，把刚才听懂的部分说一遍。接下来只回放没听懂的那一小段。',
    '写长文时，先一口气写完想说的那一段，措辞等回头再琢磨。看看思路能不能多走一会儿。',
  ],
}
export function localAdvice(topic:Topic,summary?:ReturnType<typeof summarize>,formal=0){
  const [life,study,work]=examples[topic]
  const read=summary?.groups.find(g=>g.key==='read')
  const stop=summary?.groups.find(g=>g.key==='stop')
  // Secondary observations can still inform their own scene when another gap wins.
  const text={
    life:stop&&stop.total-stop.correct>=2?examples.stop[0]:life,
    study:read&&read.correct<=read.total-2?
      '读到“水在标准大气压下的沸点是摄氏一百度”，合上书问自己“换到高山上呢？”再找出这句话的条件。':
      read&&read.correct===read.total&&topic!=='match'?
        '这次阅读题全对了。试着把水循环画给同伴看，再用自己的话讲讲云里的水怎么回到地面。':study,
    work:formal>0?'和同伴核对清单时，如果临时要回消息，先在下一行打个星号。回来就从这里接着看。':work,
  }
  return settings.map(({key,label})=>({key,label,text:text[key]}))
}

export function contextualAdvice(report?:AiReport){
  if(!report)return null
  const paragraphs=settings.map(({key,label,indices})=>{
    const prefix=label+'｜'
    const lines=indices.map(i=>report.evidence[i])
    if(!lines.every(s=>s.startsWith(prefix)&&s.length>=prefix.length+10))return null
    return {key,label,text:lines.map(s=>s.slice(prefix.length)).join('')}
  })
  return paragraphs.every(p=>p!==null)?paragraphs:null
}
