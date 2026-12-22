export const titles = {
  sart: '含 3 不按',
  pvt: '等灯亮',
  flanker: '只看中间',
  stroop: '字色冲突',
  posner: '提示会出错',
  search: '寻找字母 T',
  mot: '跟住小球',
  two_back: '往前数两格',
  visual_wm: '瞬间辨变化',
  corsi: '按顺序回点',
  switch: '看提示换规则',
  pm_task: '忙中记事',
  unravel: '接着做哪步',
  reading: '读完再回答',
  listening: '听完能用吗',
}
export type TaskId = keyof typeof titles
export const groups: { name: string; ids: TaskId[] }[] = [
  { name: '盯住信号与管住手', ids: ['sart', 'pvt'] },
  { name: '抗干扰防带偏', ids: ['flanker', 'stroop', 'posner'] },
  { name: '找细节与盯移动目标', ids: ['search', 'mot'] },
  { name: '临时记东西与记顺序', ids: ['two_back', 'visual_wm', 'corsi'] },
  { name: '换规则与被打断接回', ids: ['switch', 'pm_task', 'unravel'] },
  { name: '看完听完抓条件', ids: ['reading', 'listening'] },
]
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)]
export function drawSixTasks({
  muted,
  settings = {},
}: {
  muted: boolean
  settings?: Partial<Record<TaskId, { enabled?: boolean; weight?: number }>>
}) {
  return groups.map(group => {
    const enabled = group.ids.filter(id => settings[id]?.enabled !== false)
    const candidates = enabled.length ? enabled : group.ids
    if (muted && candidates.includes('reading')) return 'reading'
    const weighted = candidates.flatMap(id => Array.from({ length: Math.max(1, Math.min(5, settings[id]?.weight ?? 1)) }, () => id))
    return pick(weighted)
  })
}
export function shuffle<T>(items: T[]) {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
export const range = (n: number) => Array.from({ length: n }, (_, i) => i)
export const colors = ['#d63b3b', '#2563eb', '#15803d'],
  inks = ['红', '蓝', '绿'],
  steps = ['取盒', '装入', '封口', '贴签']
export const left = 'ArrowLeft',
  right = 'ArrowRight',
  inkKeys = [left, 'ArrowDown', right]
export type Answer = {
  value: string
  ms: number
  early?: number
  quiz?: string
  readMs?: number
  inputMethod?: 'touch' | 'keyboard'
}
// 空串表示不按，单个空格表示按下。只看不答的字母和换规则的首题都不计分。
export type Trial = {
  kind: string
  correct: string
  text: string
  window: number
  delay?: number
  watch?: boolean
  ink?: number
  items?: number[]
  probe?: number
  quiz?: { text: string; answer: string }
  source?: string
  options?: string[]
}
const trial = (kind: string, correct: string, text = '', window = 2200): Trial => ({
  kind,
  correct,
  text,
  window,
})
const binary = (yes: boolean) => (yes ? right : left)
const words =
  '鲸鱼、雨衣、书包、袋鼠、雨伞、台灯、水杯、兔子、海马、雨伞、手套、斑马、眼镜、海豚、雨鞋、骆驼、雨伞、刺猬、花瓶、企鹅、杯盖、雨伞、燕子、钥匙'.split(
    '、',
  )
const animals = '鲸鱼 袋鼠 兔子 海马 斑马 海豚 骆驼 刺猬 企鹅 燕子 山羊'.split(' ')
function question(text: string, options: string[], answer: string, source?: string): Trial {
  return { ...trial(source ? 'immediate' : 'later', answer, text, 9000), options, source }
}
export function generateTrials(id: TaskId, p = false): Trial[] {
  switch (id) {
    case 'sart':
      return shuffle(
        range(p ? 6 : 36).map((i) => {
          const stop = i % 3 === 0
          const d = () => pick([1, 2, 4, 5, 6, 7, 8, 9])
          return trial(
            stop ? 'stop' : 'go',
            stop ? '' : ' ',
            shuffle([d(), stop ? 3 : d()]).join(''),
            1250,
          )
        }),
      )
    case 'pvt': {
      const waits = [1000, 1500, 2000, 2500, 2500, 3000, 3500, 4000]
      return shuffle([...waits, ...waits])
        .slice(0, p ? 3 : 16)
        .map((delay) => ({ ...trial('light', ' ', '', 1250), delay }))
    }
    case 'flanker':
      return shuffle(
        range(p ? 4 : 28).map((i) => {
          const same = i % 4 < 2,
            r = i % 2 === 1,
            side = (same === r ? '→' : '←').repeat(2)
          return trial(same ? 'same' : 'conflict', binary(r), side + (r ? '→' : '←') + side)
        }),
      )
    case 'stroop':
      return shuffle(
        range(p ? 3 : 24).map((i) => {
          const ink = i % 3,
            same = i < 12
          return {
            ...trial(
              same ? 'same' : 'conflict',
              inkKeys[ink],
              p ? '●' : inks[(ink + (same ? 0 : i < 18 ? 1 : 2)) % 3],
            ),
            ink,
          }
        }),
      )
    case 'posner':
      return shuffle(
        range(p ? 4 : 24).map((i) => {
          const kind = i < (p ? 2 : 14) ? 'valid' : i < (p ? 3 : 20) ? 'invalid' : 'catch'
          return {
            ...trial(kind, kind === 'catch' ? '' : ' ', i % 2 ? '→' : '←', 1000),
            delay: 700,
            probe: kind === 'catch' ? -1 : kind === 'valid' ? i % 2 : 1 - (i % 2),
          }
        }),
      )
    case 'search':
      return shuffle(
        range(p ? 4 : 16).map((i) => {
          const n = i % 4 < 2 ? 8 : 16,
            has = !!(i % 2)
          return {
            ...trial(n === 8 ? 'sparse' : 'dense', binary(has), '', 2750),
            items: range(n).map(() => pick(range(4))),
            probe: has ? pick(range(n)) : -1,
          }
        }),
      )
    case 'mot':
      return shuffle(
        range(p ? 2 : 8).map((i) => {
          const n = (i % 2) + 2,
            items = shuffle(range(8)).slice(0, n),
            yes = p ? !i : i % 4 < 2
          return {
            ...trial('load' + n, binary(yes), '', 4000),
            delay: 3500,
            items,
            probe: pick(range(8).filter((x) => items.includes(x) === yes)),
          }
        }),
      )
    case 'two_back':
      return range(p ? 1 : 2).flatMap(() => {
        const letters: string[] = [],
          matches = shuffle(range(p ? 3 : 8).map((i) => i % 2 === 0))
        return range(p ? 5 : 10).map((i) => {
          const match = matches[i - 2],
            prev = letters[i - 2],
            s = match ? prev : pick([...'BHFKMR'].filter((x) => x !== prev))
          letters.push(s)
          return { ...trial(match ? 'match' : 'diff', binary(match), s, 2500), watch: i < 2 }
        })
      })
    case 'visual_wm':
      return shuffle(
        range(p ? 3 : 20).map((i) => {
          const n = i % 2 ? 4 : 2,
            changed = i % 4 >= 2,
            items = shuffle([...range(n).map(() => pick(range(4))), ...Array(6 - n).fill(-1)]),
            probe = pick(range(6).filter((j) => items[j] >= 0))
          return {
            ...trial(
              'set' + n,
              binary(changed),
              String((items[probe] + (changed ? pick([1, 2, 3]) : 0)) % 4),
            ),
            items,
            probe,
            delay: 1250,
          }
        }),
      )
    case 'corsi':
      return range(p ? 1 : 6).map((i) => {
        const n = 3 + Math.floor(i / 2)
        return {
          ...trial(
            'len' + n,
            shuffle([...'123456789'])
              .slice(0, n)
              .join(''),
            '',
            6000,
          ),
          delay: n * 650,
        }
      })
    case 'switch': {
      let size = Math.random() < 0.5
      return [false, ...shuffle(range(p ? 3 : 22).map((i) => i % 2 === 0))].map((change, i) => {
        if (change) size = !size
        const d = pick([1, 2, 3, 4, 6, 7, 8, 9])
        return {
          ...trial(change ? 'switch' : 'repeat', binary(size ? d > 5 : d % 2 === 0), String(d), 2000),
          options: size ? ['小于 5', '大于 5'] : ['单数', '双数'],
          watch: i === 0,
        }
      })
    }
    case 'pm_task':
      return (p ? ['门铃', '山羊', '地图'] : words).map((w) =>
        w === (p ? '地图' : '雨伞')
          ? trial('pm', ' ', w, 2000)
          : trial('ongoing', binary(!animals.includes(w)), w, 2000),
      )
    case 'unravel': {
      const fragments = [
        [1, 2],
        [2, 3, 0],
        [1, 2, 3],
        [3, 0, 1],
      ]
      const order = p ? [0, 1] : [0, 1, 2, 3, 1, 0, 3, 2]
      return order.map((f, i) => {
        const seq = fragments[f],
          d = [7, 4, 8, 5][i >> 1]
        return {
          ...trial(
            i % 2 ? 'interrupted' : 'quiet',
            String(((seq.at(-1)! + 1) % 4) + 1),
            seq.map((x) => steps[x]).join(' → '),
            2800,
          ),
          delay: 5200,
          quiz: i % 2 ? { text: `插播小题：${d} 是单数吗？`, answer: d % 2 ? left : right } : undefined,
        }
      })
    }
    case 'reading':
      return p
        ? [question('小林去了哪里？', ['公园', '车站'], left, '早上，小林去了公园。')]
        : [
            question(
              '她从哪扇门进馆？',
              ['北门', '东门'],
              right,
              '林晓周六去图书馆。北门正在修路，她绕到东门，把还书袋交给了志愿者。',
            ),
            question(
              '收据放在哪儿？',
              ['袋里', '车上'],
              left,
              '志愿者把书放上小车，将收据夹进袋子。林晓拿回袋子，随后去二楼听讲座。',
            ),
            question('她为什么绕路？', ['北门修路', '去买书'], left),
            question('哪件事更早？', ['听讲座', '交还书袋'], right),
          ]
    case 'listening':
      return p
        ? [question('借工具要带什么？', ['借用卡', '雨衣'], left, '借工具时，请带上借用卡。')]
        : [
            question(
              '什么决定取件日？',
              ['预约时间', '工具种类'],
              left,
              '社区工具借用站。下午四点前预约的工具可以当天取。四点整或之后预约的，要等到第二天。',
            ),
            question(
              '普通工具还到哪里？',
              ['服务台', '蓝色柜'],
              right,
              '普通工具归还到蓝色柜。带电池的工具要交给服务台，即使取下电池也一样。',
            ),
            question('下午四点整提交预约，最早何时取？', ['当天', '次日'], right),
            question('拆下电池的电钻还到哪儿？', ['服务台', '蓝色柜'], left),
          ]
  }
}
