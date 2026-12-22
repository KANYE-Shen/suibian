import { summarizeSession, type Result, type V3SessionRecord } from './v3Scoring.ts'
import { groups, titles, type TaskId } from './v3Tasks.ts'
import type { PlanId } from './commerce.ts'

export interface DetailedReport {
  style_tag: string
  key_moment: string
  mechanism_explain: string
  direction_advice: string
  week_plan?: { title: string; days: string; action: string; task: TaskId }[]
  scene_micro_actions?: { scene: string; action: string }[]
}

const tips: Record<TaskId, [string, string]> = {
  sart: ['连续按了几次，手容易跟着上一次的动作走', '每次都先找一遍 3，确定没有再按'],
  pvt: ['等的时间一变，按熟悉的节奏出手就容易早一步或晚一步', '手指放松地搭在按键上，看见绿色才按'],
  flanker: ['两侧的箭头也在指方向，容易把视线带到旁边', '先看正中间的箭头尖，再选方向'],
  stroop: ['读出字的意思和看清颜色是两件事，先读字容易选成字义', '只看一笔的颜色，默念颜色再选'],
  posner: ['箭头有时会指反，跟着箭头按可能错过真正的亮点', '让视线留在中间，等亮点出现再按'],
  search: ['来回扫同一片字母时，旁边的位置就容易漏掉', '从左上角开始，按行找 T，查完一行再换行'],
  mot: ['几个球靠近时，视线容易跟到旁边的球上', '先记住几个球围成的形状，靠近时再逐个确认'],
  two_back: ['新字母一出现，刚看到的那个容易和前两格的混在一起', '默念最近两个字母，拿新字母和第一个比完再往后移'],
  visual_wm: ['位置和方向需要一起记，只记住其中一个就不容易对上', '沿一个固定方向看，给每条线配上位置和朝向'],
  corsi: ['既要找对格子又要按顺序点，记住位置也可能点乱顺序', '把亮起的格子连成一条路线，沿原路点回去'],
  switch: ['换了规则，上一题的判断方法还很顺手', '每道题先念一遍“大小”或“单双”，再看数字'],
  pm_task: ['忙着给词语分类时，还得留意另一个约定', '每看到一个词，先确认是不是雨伞，再分类'],
  unravel: ['中间做了别的事，回来时容易把刚做完的那一步当成下一步', '停下前说出下一步的名字，回来先核对再动手'],
  reading: ['读到后面，前面出现的时间和顺序容易混在一起', '每读完一段，合上文字说一遍谁先做了什么'],
  listening: ['听明白例子后，换个情境还要记得原来的条件', '听完用“如果……就……”复述一遍，再换个例子试试'],
}

function ranked(results: Result[]) {
  return results.filter(r => !r.skipped && r.total).sort((a, b) => b.friction - a.friction)
}

export function basicSummary(session: V3SessionRecord) {
  const all = ranked(session.results)
  const { freeOverview } = summarizeSession(all, session.inputMethod, session.preSurvey)
  const bumpy = all.filter(r => r.friction > 0).slice(0, 2)
  if (!bumpy.length) return freeOverview + '这次完成的题都答对了。'
  const best = all.filter(r => !bumpy.includes(r)).reverse().slice(0, 3)
  const names = (rows: Result[]) => rows.map(r => '「' + titles[r.id] + '」').join('、')
  const steady = best.filter(r => r.friction <= 0.1)
  const lead = steady.length >= 2 ? names(steady) + '做得比较稳。'
    : best.length ? '这次' + names(best.slice(0, 2)) + '的情况是：' +
      best.slice(0, 2).map(r => r.hits + '/' + r.total).join('、') + ' 次答对。' : ''
  return lead + names(bumpy) + '有点卡，先看看下面哪种情况容易出错。'
}

function observations(result: Result) {
  const rows = (result.conditions ?? []).map(c => ({
    ...c,
    total: c.hits + c.errors + c.timeouts,
  })).sort((a, b) => a.hits / a.total - b.hits / b.total || b.total - a.total)
  const worst = rows[0]
  const name = '「' + titles[result.id] + '」'
  function speeds(condition: NonNullable<Result['conditions']>[number]) {
    return [
      condition.touchMedianMs !== null && `触屏答对通常用了 ${condition.touchMedianMs} 毫秒`,
      condition.keyboardMedianMs !== null && `键盘答对通常用了 ${condition.keyboardMedianMs} 毫秒`,
    ].filter(Boolean)
  }
  if (!worst || worst.hits === worst.total) {
    const timing = rows.flatMap(condition => {
      const byMethod = speeds(condition)
      return byMethod.length ? [condition.label + '时，' + byMethod.join('；')] : []
    })
    return name + '：' + result.line + (timing.length ? '分开来看，' + timing.join('；') + '。' : '')
  }
  const best = rows.at(-1)!
  let text = `${name}里，${worst.label}时，${worst.total} 次答对 ${worst.hits} 次`
  if (worst.errors) text += `，答错 ${worst.errors} 次`
  if (worst.timeouts) text += `，超时 ${worst.timeouts} 次`
  if (best !== worst) text += `；${best.label}时，${best.total} 次答对 ${best.hits} 次`
  const timing = speeds(worst)
  if (timing.length) text += `。“${worst.label}”时，` + timing.join('；')
  return text + '。'
}

export function generateGroundedAiReport(session: V3SessionRecord, tier: PlanId): DetailedReport {
  const rows = ranked(session.results)
  const target = rows[0]
  const second = rows[1] ?? target
  const { styleTag } = summarizeSession(rows, session.inputMethod, session.preSurvey)
  const { sleep, speed, shortVideo } = session.preSurvey
  const context = [sleep && '昨晚睡得' + sleep.replace(/^睡得/, ''), shortVideo && '短视频：' + shortVideo,
    speed && '看视频或听课：' + speed].filter(Boolean)
  const [reason, tip] = tips[target.id]
  const focus = session.focusLosses ? `这轮离开页面 ${session.focusLosses} 次，下次可以关掉通知再比一比。` : ''
  const smooth = !target.friction
  const group = groups.find(g => g.ids.includes(target.id))!
  const detail: DetailedReport = {
    style_tag: smooth ? '稳稳作答型' : styleTag,
    key_moment: observations(target) + focus,
    mechanism_explain: (smooth ? '这次没看到明显失误。换一组题后，也可以留意自己是怎么做对的。'
      : `一个可能的原因是，${reason}。`) +
      (context.length ? '你开始前选了“' + context.join('；') + '”。下次挑个不同的时段，看看结果会不会变。' : ''),
    direction_advice: `${tip}。下次也用${session.inputMethod === 'touch' ? '触屏' : '键盘'}，先比答对的次数，再看快慢。`,
  }
  if (tier === 'single') return detail
  const other = group.ids.find(id => id !== target.id) ?? second.id
  return {
    ...detail,
    week_plan: [
      { title: '前两天先适应', days: '第 1–2 天', task: target.id,
        action: `每天做一轮「${titles[target.id]}」。${tip}，记下答对几次。` },
      { title: '中间三天稳住', days: '第 3–5 天', task: other,
        action: `换成「${titles[other]}」。${tips[other][1]}。做完想想，哪一步最容易忘？` },
      { title: '最后两天检验', days: '第 6–7 天', task: target.id,
        action: `再做「${titles[target.id]}」，和头两天比一比。第七天试着把同样的办法用在「${titles[second.id]}」。` },
    ],
    scene_micro_actions: [
      { scene: '工作', action: target.id === 'unravel' ? '回消息前，在草稿末尾写下回来先做哪一步。' : '发文件前，只核对收件人、附件和日期。' },
      { scene: '学习', action: speed?.includes('2.0') ? '挑一小段课用原速听，关掉画面复述条件。' : '每看完一页，合上书说出一个要点。' },
      { scene: '日常', action: shortVideo?.includes('停不下来') ? '打开短视频前先定个结束提醒，响了就放下手机。' : '出门前按固定顺序摸一遍钥匙、手机和卡。' },
    ],
  }
}
