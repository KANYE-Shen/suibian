import bank from '../docs/专注力基线评估-四套题库.json' with { type: 'json' }

export const ids = ['sart', 'flanker', 'search', 'two_back', 'switch', 'reading'] as const
export type Task = typeof ids[number]
export type Timed = Exclude<Task, 'reading'>
export type Form = keyof typeof bank.forms
export const forms = Object.keys(bank.forms) as Form[]
export const tasks = {
  ...bank.tasks,
  sart: {...bank.tasks.sart, digit_ms:500, mask_ms:750, window_ms:1250, size_px:[76,90,104,118,132],
    title:'含 3 不按',
    cue:'数字里有 3 就不按，例如 3、13、23、30 到 39。没有 3 就按一次空格，例如 6、7、21、27。',
    report:'含 3 的数字不按，其他数字按一次空格，分列误按和漏按。'},
  search: {...bank.tasks.search,window_ms:2400},
}
export const meta = {...bank.meta,break_seconds:10}
export const totalMs=7*60*1000
export const goals = meta.self_report.priority
const passages:Record<Form,string[]>={
  A:[
    '湖边南亭每天借出六十本书，北亭只有三十本。小秦想把北亭搬到码头。',
    '她发现经过北亭的人反而稍多。北亭的借书码在侧面，常被排队的人挡住。有人翻了书又放下。',
    '小秦只把借书码移到正面。北亭日均借出四十八本，但学校也刚好开展阅读活动。她打算等活动结束再记录。'],
  B:[
    '修理铺把家电按送来顺序排在长桌上。取货时，值班员得逐张查看纸条，确认维修状态。',
    '新办法把修好的放蓝盘，等零件的放白盘，没检查的留在长桌。纸条仍用来核对物主身份。',
    '试用当天取货平均从六分钟缩到四分钟。恰好有老志愿者帮忙，店长决定下月让同一班人交替用两种办法。'],
  C:[
    '周五晚七点放电影，下午四点公布场地。只有地面干燥且风速合适才用广场，否则改到室内。',
    '室内八十座，比广场少四十座。改场时按报名顺序通知前八十位，其他人可优先报名加场。',
    '四点时地面已干，复测风速仍太大。小夏是第八十六号，决定当天去看展，等加场开放再报名。'],
  D:[
    '第一周，小林在钟楼旁、阿禾在石桥边各用自己的设备录音。钟楼的录音总是更响。',
    '两台录音机型号相同，输入增益设置却不同。两人在室内并排录下同一段广播，小林那台仍更响。',
    '统一设置后，第二次室内回放音量接近。第二周他们每天交换设备，两个地点的音量差距缩小了，钟楼旁仍能听见推车声。'],
}
export const texts = (form: Form | 'practice') =>
  form === 'practice' ? bank.practice.reading : {...bank.forms[form].reading,paragraphs:passages[form]}
export type Passage = ReturnType<typeof texts>
export type Trial = (typeof bank.forms.A)[Exclude<Timed,'two_back'>][number] |
  {trial:number;block:number;position:number;letter:string;answer:string|null}
export type Source = Form | 'practice'

function shuffled<T>(input:T[]) {
  const items=[...input]
  for(let i=items.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1))
    ;[items[i],items[j]]=[items[j],items[i]]
  }
  return items
}
export const hasThree=(digit:number)=>String(digit).includes('3')
function mixedNumbers() {
  // Insert two short runs among single draws. Break each run before its natural continuation.
  const start=shuffled([3,6,9,12])[0]
  const triples=[start,start+3,start+6,start+9,shuffled([7,13,23,31,43])[0]]
  const nearThirty=[27,28,29,shuffled([5,11,33,37])[0]]
  const used=new Set([...triples,...nearThirty])
  const stops=[3,13,23,31,33,43,37,...shuffled([30,32,34,35,36,38,39]).slice(0,5)]
  const presses=[5,6,7,9,11,12,15,18,21,27,28,29,
    ...shuffled([1,2,4,8,10,14,16,17,19,20,22,24,25,26,40,41,42,45,52,61,72,81]).slice(0,12)]
  const singles=[...stops,...presses].filter(n=>!used.has(n)).map(n=>[n])
  let numbers:number[]
  do {
    numbers=shuffled([...singles,triples,nearThirty]).flat()
  } while (/SSS|PPPPPPP/.test(numbers.map(n=>hasThree(n)?'S':'P').join('')))
  return numbers
}
function digits(practice:boolean) {
  const numbers=practice?[7,13,6,31,27,33]:mixedNumbers()
  const sizes=shuffled(numbers.map((_,i)=>1+(i%5)))
  return numbers.map((digit,i)=>({trial:i+1,digit,answer:hasThree(digit)?'hold':'press',size_level:practice?3:sizes[i]}))
}
// Keep the original order within each form while balancing the conditions.
function balanced<T>(list:T[],group:(item:T)=>string,n:number) {
  const counts=new Map<string,number>()
  return list.filter(t=>{
    const key=group(t),count=counts.get(key)??0
    counts.set(key,count+1)
    return count<n
  }).map((t,i)=>({...t,trial:i+1}))
}
// Zero-based starts of contiguous windows in each original form.
const windows={A:[2,2,0], B:[3,1,16], C:[4,5,6], D:[5,8,6]}
export function trials(form: Source,id: Timed): Trial[] {
  if(id==='sart')return digits(form==='practice')
  if(form==='practice')return bank.practice[id]
  const bankForm=bank.forms[form], starts=windows[form]
  switch(id) {
    case 'flanker': return balanced(bankForm.flanker,t=>t.condition+t.answer,7)
    case 'search': return balanced(bankForm.search,t=>t.size+t.answer,4)
    case 'two_back': return [1,2].flatMap((block,b)=>{
      const offset=starts[b]
      return bankForm.two_back.filter(t=>t.block===block).slice(offset,offset+10)
        .map((t,i)=>({...t,trial:b*10+i+1,position:i+1,answer:i<2?null:t.answer}))
    })
    case 'switch': return bankForm.switch.slice(starts[2],starts[2]+23)
      .map((t,i)=>({...t,trial:i+1,transition:i?t.transition:'start'}))
  }
}
export const counts:Record<Timed,number>={sart:36,flanker:28,search:16,two_back:20,switch:23}
export const estimatedTime='总计 7 分钟内'
export const feedbackMs=320
export const lengthLabels=ids.map(id=>id==='reading'?'约 1–2 分':'约 '+Math.ceil(durationMs(id)/1000)+' 秒内')
export const preview = [
  '36 个数字，每次顺序不同', '忽略两侧，判断中央箭头', '在一组 L 里判断有无 T',
  '与前面第二个字母比较', '轮流判断大小或单双', '读一篇短文并回答六题',
]
export const details: Record<Task, string> = {
  sart: '数字和随后的带叉圆圈是同一题。数字消失后仍能按，按过就等下一题。',
  flanker: '正式共 28 题。每行箭头最多显示 1.2 秒。',
  search: '正式共 16 题，每题有 8 或 16 个字形，最多显示 2.4 秒。',
  two_back: '共两组，每组 10 个字母。每组前两位只看不按，之后每次判断一次。换组后重新记。',
  switch: '共 23 题。第一题也要答，作为规则参照，不计入正误。',
  reading: '共三小段、六道选择题。第二、三段后各问一次阅读状态，建议预留 1–2 分钟。',
}
export function no(i: number) { return String(i + 1).padStart(2, '0') }
// Upper bound on scheduled time when every response window runs to its end.
export function durationMs(id: Timed, practice = false) {
  const list=practice?trials('practice',id):undefined
  const n=list?.length??counts[id]
  const watch=list?list.filter(t=>t.answer===null).length:id==='two_back'?4:0
  return n*tasks[id].window_ms+(n-watch)*feedbackMs+
    (id === 'two_back' && !practice ? tasks.two_back.between_blocks_ms : 0)
}
