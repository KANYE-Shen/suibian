import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  CircleGauge,
  CirclePlay,
  Clock3,
  Eye,
  Hand,
  Keyboard,
  MoonStar,
  MousePointerClick,
  Route,
  ScanSearch,
  Shapes,
} from 'lucide-react'
import {
  drawSixTasks,
  generateTrials,
  groups,
  titles,
  type Answer,
  type TaskId,
  type Trial,
} from './v3Tasks.ts'
import {
  createSessionRecord,
  scoreV3Task,
  skippedResult,
  type Result,
  type V3SessionRecord,
} from './v3Scoring.ts'
import { speakChinese } from './v3Playback.ts'
import { Artwork, Heading } from './ui.tsx'
import { Annotate } from './v3MotionUI.tsx'
import { resultText } from './v3Analysis.ts'
import { V3TaskStage, DotWarmup, WordRecall, PackingLoop } from './V3TaskStage.tsx'

export interface V3AssessmentProps {
  initialMuted?: boolean
  forceTouch?: boolean
  onComplete?: (session: V3SessionRecord) => void
  onExit?: () => void
  beforeStart?: () => boolean
  tools?: ReactNode
  checkInBar?: ReactNode
  afterIntro?: ReactNode
  taskSettings?: Partial<Record<TaskId, { enabled?: boolean; weight?: number }>>
}

const habits = [
  {
    key: 'sleep',
    icon: MoonStar,
    label: '昨晚睡得怎么样',
    options: ['睡得挺足', '一般般', '熬夜或没睡好'],
  },
  {
    key: 'shortVideo',
    icon: CirclePlay,
    label: '最近每天刷短视频多吗',
    options: ['很少刷', '每天 1 小时内', '经常刷停不下来'],
  },
  {
    key: 'speed',
    icon: CircleGauge,
    label: '平时看长视频或听课爱开倍速吗',
    options: ['习惯 1.0x 原速', '偶尔开 1.25–1.5x', '基本离不开 2.0x'],
  },
]

export const instructions: Record<TaskId, { rule: string; keys: string }> = {
  sart: {
    rule: '数字里只要有 3，就别按。没有 3 就按一下，圆圈出现时还来得及。',
    keys: '点“不含 3 · 按”，或按空格键。',
  },
  pvt: {
    rule: '先等一等，圆灯变绿就马上按。还是空心的时候别按。',
    keys: '点“亮了 · 马上按”，或按空格键。',
  },
  flanker: {
    rule: '只看正中间的箭头，选它指的方向。两边的箭头不用管。',
    keys: '点左、右按钮，或按键盘上的 ←、→。',
  },
  stroop: {
    rule: '选字的颜色，别被字的意思带偏。试做时先用圆点认一认颜色。',
    keys: '点对应颜色，或按 ← 选红、↓ 选蓝、→ 选绿。',
  },
  posner: {
    rule: '看到任一方框里出现绿点就按，没出现就别按。中间的箭头只是提示，有时会指反。',
    keys: '点“看到绿点 · 按”，或按空格键。',
  },
  search: {
    rule: '一堆字母 L 里藏着 T 吗？字母可能转了个方向。',
    keys: '点“没有 T”或“有 T”，也可以按 ← 或 →。',
  },
  mot: {
    rule: '记住带绿圈的小球。绿圈消失后，跟住它们，等球停下来再判断方框里的是不是其中一个。',
    keys: '点“不是”或“是”，也可以按 ← 或 →。',
  },
  two_back: {
    rule: '每组先记住两个字母。从第三个开始，看看它和往前数两格的字母是否相同。',
    keys: '点左右按钮，或按 ← 选不同、→ 选相同。',
  },
  visual_wm: {
    rule: '记住每条短线的位置和方向。再看亮圈里的线，和刚才同一位置的方向比一比。',
    keys: '点左右按钮，或按 ← 选一样、→ 选变了。',
  },
  corsi: {
    rule: '先看格子一个接一个亮起，等它们都暗下来，再按刚才的顺序点一遍。',
    keys: '点格子，或按数字键 1 到 9。点够了就会自动进入下一轮。',
  },
  switch: {
    rule: '先看上方提示，再判断数字的大小或单双。提示会变，每题都要答。',
    keys: '点对应的按钮，或按键盘上的 ←、→。',
  },
  pm_task: {
    rule: '平时按动物或日常物品分类。只要看到「雨伞」就别分类，直接按空格或点约定词按钮！',
    keys: '点下方按钮，或按 ← 选动物、→ 选日常物品、空格选约定词。',
  },
  unravel: {
    rule: '想象你在按固定顺序打包箱子：1 取盒 → 2 装入 → 3 封口 → 4 贴签（做完 4 贴签就回到 1 取盒重新开始）。' +
      '每轮先记住最后做完的那一步。中间会安静等 3 秒，或弹出一道插播小题。回到装箱时，选紧接着该做的下一步。' +
      '比如刚做完「2 装入 → 3 封口」，回来就选「4 贴签」。',
    keys: '插播小题点“是 / 否”（或按 ← / →）；回到装箱后点选下一步（或按数字键 1–4）。',
  },
  reading: {
    rule: '每段话只能读一遍，收起后再答题。最后还会问到前面的细节和顺序。',
    keys: '读完点按钮收起正文，点选答案或按 ←、→。',
  },
  listening: {
    rule: '每段话只放一遍，听完再答题。要是设备不能朗读，文字会一行一行地出现。',
    keys: '播放结束后点选答案，或按键盘上的 ←、→。',
  },
}

const groupIcons = [Hand, Eye, ScanSearch, Shapes, Route, BookOpen]

export function Landscape() {
  return (
    <svg className="v3-landscape" viewBox="0 0 210 124" aria-hidden="true">
      <circle cx="130" cy="52" r="29" fill="#f5c56c" />
      <path
        d="M130 13V4M157 24l6-7M169 49l11-1M102 24l-7-7M92 49l-12-1"
        stroke="#dfa044"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path d="M17 89Q57 27 116 71Q159 38 204 74L193 96Q110 124 17 89Z" fill="#e1e9cd" />
      <path d="M18 90Q59 51 113 86Q163 51 204 74Q196 110 117 112Q43 111 18 90Z" fill="#a9cdb3" />
      <path d="M4 88Q55 63 108 93Q164 71 200 91Q176 114 115 116Q50 117 4 88Z" fill="#589382" />
      <path
        d="M108 93Q131 96 118 103Q105 110 149 114L117 116Q84 108 107 101Q123 97 108 93Z"
        fill="#fff9e7"
      />
      <g fill="#236f60">
        <path d="M45 72L57 32L69 72H61L72 88H41L52 72Z" />
        <path d="M159 72L168 44L178 72H172L180 84H155L163 72Z" />
        <path d="M26 80L34 54L43 80H38L44 90H23L30 80Z" />
      </g>
      <path
        d="M57 88V96M34 90V94M168 84V93M17 34q6-1 10 5q2-6 9-8M44 19q5 0 7 4q2-5 8-5"
        stroke="#275c4d"
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const introStyles = `
  .v3-intro .v3-landscape {
    max-width: 190px;
  }

  .v3-intro .v3-group-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .v3-group-card p {
    text-wrap: balance;
  }

  @media (max-width: 940px) {
    .v3-intro .v3-group-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 680px) {
    .v3-intro .v3-group-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`

function GroupOverview() {
  return (
    <ol className="v3-group-grid" aria-label="六组测试内容">
      {groups.map((group, idx) => (
        <li
          key={group.name}
          className="v3-group-card hover-lift border-trace elastic-scale"
          style={{ '--sk-delay': `${idx * 40}ms` } as CSSProperties}
        >
          <Artwork id={idx} />
          <h2>{group.name}</h2>
          <p>{group.ids.map(id => titles[id]).join(' · ')}</p>
        </li>
      ))}
    </ol>
  )
}

function Intro({
  initialMuted,
  onStart,
  tools,
  checkInBar,
}: {
  initialMuted: boolean
  onStart: (muted: boolean, answers: Record<string, string>) => void
  tools?: ReactNode
  checkInBar?: ReactNode
}) {
  const [muted, setMuted] = useState(initialMuted)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  return (
    <section className="v3-intro">
      <style>{introStyles}</style>
      <header className="v3-hero">
        <Landscape />
        <Heading>六项日常注意力小测试</Heading>
        <p>
          每组随机抽 1 项，共 6 项，约 6 分钟。做完就能免费看每项表现，
          <Annotate note="逐项实话实说">不硬凑假总分</Annotate>
        </p>
      </header>
      {tools}
      {checkInBar}
      <div className="v3-card v3-setup">
        <div className="v3-survey">
          <div className="v3-row">
            <h2>先选选最近的情况</h2>
            <span className="v3-time">
              <Clock3 />约 15 秒
            </span>
          </div>
          {habits.map(({ key, label, options, icon: Icon }) => (
            <fieldset key={key}>
              <legend>
                <Icon aria-hidden="true" />
                {label}
              </legend>
              <div className="v3-picks">
                {options.map((option) => (
                  <label key={option}>
                    <input
                      type="radio"
                      name={key}
                      value={option}
                      checked={answers[key] === option}
                      onChange={() => setAnswers({ ...answers, [key]: option })}
                    />
                    <span>{option}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <label className="v3-mute">
          <input type="checkbox" checked={muted} onChange={(e) => setMuted(e.target.checked)} />
          <span>当前不方便听声音（最后一项自动换成文字阅读题）</span>
        </label>
        <button className="v3-primary" onClick={() => onStart(muted, answers)}>
          开始抽题并测试
          <ArrowRight aria-hidden="true" />
        </button>
      </div>
      <GroupOverview />
    </section>
  )
}

function SoundCheck({ onSwap }: { onSwap: () => void }) {
  const [status, setStatus] = useState('')
  const cancel = useRef<() => void>(undefined)
  useEffect(() => {
    window.speechSynthesis?.getVoices()
    return () => cancel.current?.()
  }, [])
  function sample() {
    cancel.current?.()
    setStatus('正在准备声音…')
    cancel.current = speakChinese('早上好，今天的阳光真好。', {
      onStart: () => setStatus('正在试听…'),
      onEnd: () => setStatus('试听结束。如果没听清，可以再试一次。'),
      onFallback: () => setStatus('这台设备暂时不能朗读，开始后会自动播放字幕。'),
    })
  }
  return (
    <div className="v3-sound-check">
      <button onClick={sample}>🔊 试听声音</button>
      <button className="v3-link" onClick={onSwap}>
        不方便开声音，改做文字题
      </button>
      <p role="status">{status}</p>
    </div>
  )
}

type Phase = 'instructions' | 'practice' | 'ready' | 'warmup' | 'formal' | 'recall'
type InputMethod = V3SessionRecord['inputMethod']

const stageStyles = `
  .v3-page[data-task] .v3-stage {
    padding: 0;
    box-shadow: none;
  }

  .v3-page[data-task] .v3-stage.elastic-scale {
    animation-duration: 150ms;
  }

  .v3-round-head h1:focus {
    outline: none;
  }
`

function TaskRound({
  id,
  position,
  onFinish,
  onInput,
  onSwap,
}: {
  id: TaskId
  position: number
  onFinish: (result: Result) => void
  onInput: (method: InputMethod) => void
  onSwap: () => void
}) {
  const [phase, setPhase] = useState<Phase>('instructions')
  const [trials, setTrials] = useState<Trial[]>([])
  const [answers, setAnswers] = useState<Answer[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  const practice = phase === 'practice'
  const playing = practice || phase === 'formal'
  const GuideIcon = groupIcons[position]
  const { rule, keys } = instructions[id]

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    if (heading.current && heading.current.getBoundingClientRect().top < 0) {
      heading.current.closest('main')?.scrollIntoView({ block: 'start' })
    }
  }, [phase])

  function begin(practice: boolean) {
    setTrials(generateTrials(id, practice))
    setAnswers([])
    setPhase(practice ? 'practice' : id === 'pm_task' ? 'warmup' : 'formal')
  }

  function submit(answer: Answer, method?: InputMethod) {
    if (!practice && method) onInput(method)
    const next = [...answers, answer]
    setAnswers(next)
    if (next.length !== trials.length) return
    if (practice) setPhase('ready')
    else if (id === 'pm_task') setPhase('recall')
    else onFinish(scoreV3Task(id, trials, next))
  }

  return (
    <main className="wrap v3 v3-page" data-task={id} data-phase={phase}>
      <style>{stageStyles}</style>
      <section className="v3-card v3-round">
        <header className="v3-round-head">
          <div className="v3-steps" aria-hidden="true">
            {groups.map((group, i) => (
              <i key={group.name} data-filled={i <= position} />
            ))}
          </div>
          <span className="v3-badge">
            第 {position + 1} / 6 项 · {groups[position].name}
          </span>
          <div className="v3-row">
            <h1 tabIndex={-1} ref={heading}>
              {titles[id]}
            </h1>
            {playing && (
              <span className="v3-count">
                {practice ? '试做' : '正式'} {answers.length + 1} / {trials.length}
              </span>
            )}
          </div>
        </header>
        {(phase === 'instructions' || phase === 'ready') && (
          <div className="v3-guide elastic-scale">
            <div className="v3-guide-title">
              {phase === 'ready' ? <Check /> : <GuideIcon />}
              <h2>{phase === 'ready' ? '试做结束，准备好就开始吧' : '这项怎么做'}</h2>
            </div>
            <p>{rule}</p>
            {id === 'unravel' && (
              <div className="v3-loop">固定循环顺序：<PackingLoop /></div>
            )}
            <div className="v3-key-hint">
              <Keyboard />
              {keys}
            </div>
            {id === 'listening' && <SoundCheck onSwap={onSwap} />}
            {phase === 'instructions' ? (
              <div className="v3-guide-actions">
                <button className="v3-primary" onClick={() => begin(true)}>
                  先试做几题（推荐）
                </button>
                <button onClick={() => begin(false)}>跳过试做，直接正式开始</button>
              </div>
            ) : (
              <button className="v3-primary" onClick={() => begin(false)}>
                正式开始
              </button>
            )}
          </div>
        )}
        {phase === 'warmup' && <DotWarmup onDone={() => setPhase('formal')} />}
        {phase === 'recall' && (
          <WordRecall onChoose={(word) => onFinish(scoreV3Task(id, trials, answers, word))} />
        )}
        {playing && (
          <>
            {practice && id === 'pm_task' && (
              <p className="v3-practice-note">试做时，看到「地图」就按约定词。</p>
            )}
            <V3TaskStage
              key={phase + answers.length}
              task={id}
              trial={trials[answers.length]}
              index={answers.length}
              practice={practice}
              onAnswer={submit}
            />
          </>
        )}
        {id === 'mot' && (
          <button className="v3-link v3-skip" onClick={() => onFinish(skippedResult(id))}>
            画面看久了不舒服？跳过此项
          </button>
        )}
      </section>
    </main>
  )
}

function FreeSummary({
  session,
  onRestart,
  onExit,
}: {
  session: V3SessionRecord
  onRestart: () => void
  onExit?: () => void
}) {
  return (
    <section className="v3-card v3-summary">
      <header className="v3-hero">
        <Landscape />
        <span className="v3-badge">免费基础结果</span>
        <h1>{session.styleTag}</h1>
        <p>{session.freeOverview}</p>
      </header>
      <ol>
        {session.results.map((result, i) => {
          const Icon = groupIcons[i]
          return (
            <li key={result.id}>
              <Icon aria-hidden="true" />
              <div>
                <h2>{titles[result.id]}</h2>
                <p>{resultText(result)}</p>
              </div>
            </li>
          )
        })}
      </ol>
      <button className="v3-primary" onClick={onRestart}>
        再测一轮
      </button>
      {onExit && (
        <button className="v3-link" onClick={onExit}>
          返回首页
        </button>
      )}
    </section>
  )
}

export function V3Assessment({
  initialMuted = false,
  forceTouch = false,
  onComplete,
  onExit,
  beforeStart,
  tools,
  checkInBar,
  afterIntro,
  taskSettings,
}: V3AssessmentProps = {}) {
  const [draw, setDraw] = useState<TaskId[]>([])
  const [results, setResults] = useState<Result[]>([])
  const [session, setSession] = useState<V3SessionRecord>()
  const [preSurvey, setPreSurvey] = useState<Record<string, string>>({})
  const startedAt = useRef(0)
  const input = useRef({ touch: 0, keyboard: 0 })
  const focusLosses = useRef(0)
  const position = results.length

  useEffect(() => {
    if (!draw.length || session) return
    function onVisibility() {
      if (document.hidden) focusLosses.current++
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [draw, session])

  function start(muted: boolean, answers: Record<string, string>) {
    if (beforeStart && !beforeStart()) return
    focusLosses.current = 0
    setDraw(drawSixTasks({ muted, settings: taskSettings }))
    setPreSurvey(answers)
    setResults([])
    input.current = { touch: 0, keyboard: 0 }
    startedAt.current = Date.now()
  }

  function finish(result: Result) {
    const next = [...results, result]
    setResults(next)
    if (next.length < draw.length) return
    const record = createSessionRecord({
      results: next,
      inputMethod: forceTouch || input.current.touch > input.current.keyboard ? 'touch' : 'keyboard',
      preSurvey,
      startedAt: startedAt.current,
    })
    record.focusLosses = focusLosses.current
    setSession(record)
    onComplete?.(record)
  }

  if (session) {
    if (onComplete) return null
    return (
      <main className="wrap v3 v3-page">
        <FreeSummary
          session={session}
          onExit={onExit}
          onRestart={() => {
            setSession(undefined)
            setDraw([])
          }}
        />
      </main>
    )
  }
  if (!draw.length) {
    return (
      <main className="wrap v3 v3-page">
        <Intro
          initialMuted={initialMuted}
          onStart={start}
          tools={tools}
          checkInBar={checkInBar}
        />
        {afterIntro}
      </main>
    )
  }
  return (
    <TaskRound
      key={draw[position]}
      id={draw[position]}
      position={position}
      onFinish={finish}
      onInput={(method) => {
        input.current[method]++
      }}
      onSwap={() => setDraw(draw.map((id, index) => (index === position ? 'reading' : id)))}
    />
  )
}

export function V3SingleTaskTraining({
  task,
  onComplete,
}: {
  task: TaskId
  onComplete: () => void
}) {
  const position = groups.findIndex(group => group.ids.includes(task))
  return (
    <main className="v3" data-training>
      <TaskRound
        key={task}
        id={task}
        position={position}
        onFinish={onComplete}
        onInput={() => {}}
        onSwap={() => {}}
      />
    </main>
  )
}
