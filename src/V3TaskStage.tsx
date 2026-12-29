import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import {
  colors,
  inks,
  inkKeys,
  left,
  right,
  range,
  steps,
  type Answer,
  type TaskId,
  type Trial,
} from './v3Tasks.ts'
import { advanceBalls, arenaSize, createBalls, radius } from './v3Motion.ts'
import { captionLines, speakChinese } from './v3Playback.ts'
import { useAfter, useElapsed } from './v3Timing.ts'

type Method = 'keyboard' | 'touch'
type Submit = (answer: Answer, method?: Method) => void
type Select = (value: string, method: Method) => void
type Choice = { value: string; label: ReactNode }
interface StageProps {
  task: TaskId
  trial: Trial
  index: number
  practice: boolean
  onAnswer: Submit
}
type SingleTrial = Pick<StageProps, 'trial' | 'onAnswer'>

function useKeys(keys: string[], pick: Select) {
  useLayoutEffect(() => {
    function handle(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      const key = event.code === 'Space' ? ' ' : event.key
      if (!keys.includes(key)) return
      event.preventDefault()
      if (!event.repeat) pick(key, 'keyboard')
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [keys, pick])
}

function Choices({
  choices,
  disabled = false,
  selected,
  onPick,
}: {
  choices: Choice[]
  disabled?: boolean
  selected?: string
  onPick: Select
}) {
  const [mountedAt] = useState(() => performance.now())
  useKeys(disabled ? [] : choices.map((option) => option.value), onPick)
  return (
    <div className="v3-answers" data-count={choices.length}>
      {choices.map(({ value, label }) => (
        <button
          key={value}
          disabled={disabled}
          data-selected={value === selected}
          onClick={(event) => {
            if (event.detail > 0 && navigator.maxTouchPoints > 0 && performance.now() - mountedAt < 120) return
            onPick(value, event.detail ? 'touch' : 'keyboard')
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

const sides = (a: string, b: string): Choice[] => [
  { value: left, label: '← ' + a },
  { value: right, label: b + ' →' },
]

function Decision({
  choices,
  onAnswer,
  enabled = true,
  extra,
}: {
  choices: Choice[]
  onAnswer: Submit
  enabled?: boolean
  extra?: Pick<Answer, 'quiz' | 'readMs'>
}) {
  const elapsed = useElapsed(enabled)
  return (
    <Choices
      choices={choices}
      disabled={!enabled}
      onPick={(value, method) => onAnswer({ ...extra, value, ms: elapsed() }, method)}
    />
  )
}

function Mask() {
  return (
    <svg
      viewBox="0 0 64 64"
      className="v3-mask"
      fill="none"
      stroke="currentColor"
      strokeWidth="4"
      aria-label="遮住数字"
    >
      <circle cx="32" cy="32" r="27" />
      <path d="M13 13L51 51M51 13L13 51" />
    </svg>
  )
}

function Boxes({ trial, cue, live }: { trial: Trial; cue: boolean; live: boolean }) {
  const box = (index: number) => (
    <div className="v3-box">{live && trial.probe === index && <i aria-label="绿点" />}</div>
  )
  return (
    <div className="v3-boxes">
      {box(0)}
      <span>{cue && !live ? trial.text : '+'}</span>
      {box(1)}
    </div>
  )
}

function PressStage({ task, trial, practice, onAnswer }: StageProps) {
  const [mountedAt] = useState(() => performance.now())
  const digit = task === 'sart'
  const lamp = task === 'pvt'
  const [mask, setMask] = useState(false)
  const [cue, setCue] = useState(false)
  const [live, setLive] = useState(digit)
  const [warning, setWarning] = useState(false)
  const [pressed, setPressed] = useState(false)
  const first = useRef<{ answer: Answer; method: Method }>(undefined)
  const early = useRef(0)
  const elapsed = useElapsed(live)

  useAfter(digit ? 500 : null, () => setMask(true))
  useAfter(task === 'posner' ? 300 : null, () => setCue(true))
  useAfter(trial.delay ?? null, () => {
    setLive(true)
    setWarning(false)
  })
  useAfter(warning ? 700 : null, () => setWarning(false))
  useAfter(pressed ? 170 : null, () => setPressed(false))
  useAfter(live ? trial.window : null, () => {
    const press = first.current
    if (press) onAnswer(press.answer, press.method)
    else onAnswer({ value: '', ms: trial.window, early: early.current })
  })

  function press(_key: string, method: Method) {
    if (first.current) return
    if (!live) {
      early.current++
      setWarning(true)
      return
    }
    const ms = elapsed()
    if (ms >= trial.window) return
    // 即使本题应该忍住，也如实记录按键。数字题在整个 1250 毫秒结束后才换题。
    const answer = { value: ' ', ms, early: early.current }
    first.current = { answer, method }
    if (digit) setPressed(true)
    else onAnswer(answer, method)
  }
  useKeys([' '], press)

  return (
    <>
      <h2>{digit ? '没有 3 就按，有 3 就等' : lamp ? '等圆灯变绿再按' : '只在看到绿点时按'}</h2>
      <div className="v3-arena">
        {digit ? (
          mask ? (
            <Mask />
          ) : (
            <strong className="v3-digit">{trial.text}</strong>
          )
        ) : lamp ? (
          <div className="v3-lamp" data-lit={live} aria-label={live ? '灯亮了' : '空心圆灯'} />
        ) : (
          <Boxes trial={trial} cue={cue} live={live} />
        )}
      </div>
      <button
        className="v3-primary v3-press"
        data-pressed={pressed}
        onPointerDown={(event) => {
          if (!live && event.pointerType === 'touch' && performance.now() - mountedAt < 140) return
          if (event.button === 0 && event.isPrimary) press(' ', 'touch')
        }}
        onClick={(event) => {
          if (!event.detail) press(' ', 'keyboard')
        }}
      >
        {digit ? '不含 3 · 按' : lamp ? '亮了 · 马上按' : '看到绿点 · 按'}
      </button>
      <div role="status" className="v3-signal">
        {warning ? (
          <span className="v3-warn">{lamp ? '抢按了！等圆灯变绿再按' : '抢按了！看到绿点再按'}</span>
        ) : practice && digit && first.current ? (
          <span className={trial.correct ? 'v3-ok' : 'v3-warn'}>
            {trial.correct ? '对啦' : '有 3 时不用按'}
          </span>
        ) : (
          '也可以按空格键'
        )}
      </div>
    </>
  )
}

function Flanker({ trial, onAnswer }: SingleTrial) {
  return (
    <>
      <h2>中间的箭头朝哪边？</h2>
      <div className="v3-arena">
        <div className="v3-arrows">
          {[...trial.text].map((arrow, i) => (
            <span key={i}>{arrow}</span>
          ))}
        </div>
      </div>
      <Decision choices={sides('左', '右')} onAnswer={onAnswer} />
    </>
  )
}

function Stroop({ trial, onAnswer }: SingleTrial) {
  const choices = inks.map((ink, i) => ({
    value: inkKeys[i],
    label: (
      <span className="v3-swatch">
        <i style={{ backgroundColor: colors[i] }} />
        {ink}墨水 <span>[{['←', '↓', '→'][i]}]</span>
      </span>
    ),
  }))
  return (
    <>
      <h2>墨水是什么颜色？</h2>
      <div className="v3-arena">
        <strong className="v3-ink" style={{ color: colors[trial.ink!] }}>
          {trial.text}
        </strong>
      </div>
      <Decision choices={choices} onAnswer={onAnswer} />
    </>
  )
}

function LetterSearch({ trial, onAnswer }: SingleTrial) {
  return (
    <>
      <h2>里面有字母 T 吗？</h2>
      <div className="v3-arena">
        <div className="v3-search">
          {trial.items!.map((item, i) => (
            <span key={i} style={{ transform: 'rotate(' + item * 90 + 'deg)' }}>
              {i === trial.probe ? 'T' : 'L'}
            </span>
          ))}
        </div>
      </div>
      <Decision choices={sides('没有 T', '有 T')} onAnswer={onAnswer} />
    </>
  )
}

function Tracking({ trial, onAnswer }: SingleTrial) {
  const [phase, setPhase] = useState<'remember' | 'move' | 'choose'>('remember')
  const [initial] = useState(() => createBalls())
  const arena = useRef<SVGSVGElement>(null)
  useAfter(1000, () => setPhase('move'))
  useAfter(3500, () => setPhase('choose'))

  useLayoutEffect(() => {
    if (phase !== 'move') return
    const nodes = arena.current!.querySelectorAll('g')
    const balls = initial.map((ball) => ({ ...ball }))
    const start = performance.now()
    let elapsed = 0
    let frame: number
    function animate(now: number) {
      const next = Math.max(elapsed, Math.min(2500, now - start))
      advanceBalls(balls, next - elapsed)
      elapsed = next
      balls.forEach(({ x, y }, i) =>
        nodes[i].setAttribute('transform', 'translate(' + x + ' ' + y + ')'),
      )
      if (elapsed < 2500) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [phase, initial])

  return (
    <>
      <h2>
        {phase === 'remember'
          ? '记住带绿圈的小球'
          : phase === 'move'
            ? '盯住刚才那几个球…'
            : '这个球刚才最开始带圈吗？'}
      </h2>
      <svg
        className="v3-mot"
        ref={arena}
        viewBox={`0 0 ${arenaSize} ${arenaSize}`}
        aria-label="八个小球"
      >
        {initial.map(({ x, y }, i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <circle r={radius} fill="#51736c" />
            {phase === 'remember' && trial.items!.includes(i) && (
              <circle r="19" fill="none" stroke="#236f60" strokeWidth="3.5" />
            )}
            {phase === 'choose' && trial.probe === i && (
              <rect
                x="-19"
                y="-19"
                width="38"
                height="38"
                rx="3"
                stroke="#c4761f"
                strokeWidth="3.5"
                fill="none"
              />
            )}
          </g>
        ))}
      </svg>
      <Decision choices={sides('不是', '是')} enabled={phase === 'choose'} onAnswer={onAnswer} />
    </>
  )
}

function TwoBack({ trial, onAnswer, index }: StageProps) {
  const elapsed = useElapsed()
  const advance = () => onAnswer({ value: '', ms: elapsed() })
  useAfter(trial.watch ? 1600 : null, advance)
  return (
    <>
      <h2>{trial.watch ? '先记住这个字母，不用按' : '和往前数两格的字母一样吗？'}</h2>
      <div className="v3-arena v3-letter">
        <span className="v3-badge">第 {Math.floor(index / 10) + 1} 组</span>
        <strong>{trial.text}</strong>
      </div>
      {trial.watch ? (
        <button onClick={advance}>记住了，下一个</button>
      ) : (
        <Decision choices={sides('和前两格不同', '和前两格相同')} onAnswer={onAnswer} />
      )}
    </>
  )
}

const positions = [
  [160, 33],
  [259, 71],
  [259, 149],
  [160, 187],
  [61, 149],
  [61, 71],
]
const orientations = [0, 90, -45, 45]

function LineMemory({ trial, onAnswer }: SingleTrial) {
  const [phase, setPhase] = useState<'show' | 'blank' | 'choose'>('show')
  useAfter(450, () => setPhase('blank'))
  useAfter(1250, () => setPhase('choose'))
  return (
    <>
      <h2>
        {phase === 'show'
          ? '记住短线的位置和方向'
          : phase === 'blank'
            ? '保持画面印象…'
            : '这个位置的线段方向变了吗？'}
      </h2>
      <svg className="v3-lines" viewBox="0 0 320 220" aria-label="短线方向">
        {positions.map(([x, y], i) => {
          const probe = phase === 'choose' && trial.probe === i
          const direction = probe ? Number(trial.text) : phase === 'show' ? trial.items![i] : -1
          if (direction < 0) return null
          return (
            <g key={i} transform={`translate(${x} ${y})`}>
              {probe && <circle r="29" fill="#d5ede1" />}
              <line
                x1="-19"
                x2="19"
                stroke="#1a4138"
                strokeWidth="5"
                strokeLinecap="round"
                transform={`rotate(${orientations[direction]})`}
              />
            </g>
          )
        })}
      </svg>
      <Decision
        enabled={phase === 'choose'}
        choices={sides('和刚才一样', '变了方向')}
        onAnswer={onAnswer}
      />
    </>
  )
}

const digits = range(9).map((i) => String(i + 1))

function Corsi({ trial, onAnswer }: SingleTrial) {
  const sequence = trial.correct
  const [lit, setLit] = useState(sequence[0])
  const [recall, setRecall] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const elapsed = useElapsed(recall)

  useLayoutEffect(() => {
    const timers = [...sequence].flatMap((cell, i) => [
      window.setTimeout(() => setLit(cell), 650 * i),
      window.setTimeout(() => setLit(''), 650 * i + 450),
    ])
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [sequence])
  useAfter(sequence.length * 650, () => setRecall(true))

  function pick(cell: string, method: Method) {
    if (!recall || picked.length === sequence.length) return
    const next = [...picked, cell]
    setPicked(next)
    if (next.length === sequence.length) onAnswer({ value: next.join(''), ms: elapsed() }, method)
  }
  useKeys(recall ? digits : [], pick)
  return (
    <>
      <h2 aria-live="polite">
        {recall
          ? `按刚才亮起的先后顺序点出来（已选 ${picked.length} / ${sequence.length} 格）`
          : '仔细看亮起顺序…'}
      </h2>
      <div className="v3-pad">
        {digits.map((cell) => (
          <button
            key={cell}
            disabled={!recall}
            data-lit={lit === cell}
            data-selected={picked.includes(cell)}
            aria-label={cell}
            onClick={(event) => pick(cell, event.detail ? 'touch' : 'keyboard')}
          >
            {cell}
            <span className="v3-order">
              {picked.map((value, i) => value === cell && <i key={i}>{i + 1}</i>)}
            </span>
          </button>
        ))}
      </div>
      <button className="v3-link" disabled={!picked.length || !recall} onClick={() => setPicked([])}>
        <RotateCcw />
        重新点本轮
      </button>
    </>
  )
}

function RuleSwitch({ trial, onAnswer }: SingleTrial) {
  const [a, b] = trial.options!
  const size = a === '小于 5'
  return (
    <>
      <h2 className="v3-rule" data-rule={size ? 'size' : 'parity'}>
        {size ? '比大小：小于 5 按左 · 大于 5 按右' : '看单双：单数按左 · 双数按右'}
      </h2>
      <div className="v3-arena">
        <strong className="v3-digit">{trial.text}</strong>
      </div>
      <Decision choices={sides(a, b)} onAnswer={onAnswer} />
    </>
  )
}

export function DotWarmup({ onDone }: { onDone: () => void }) {
  useAfter(4000, onDone)
  return (
    <div className="v3-stage">
      <h2>数圆点小热身</h2>
      <div className="v3-arena">
        <div className="v3-dots">
          {range(7).map((i) => (
            <i key={i} />
          ))}
        </div>
      </div>
      <div className="v3-progress">
        <i style={{ animationDuration: '4s' }} />
      </div>
      <Choices choices={['6', '7', '8'].map((value) => ({ value, label: value }))} onPick={onDone} />
    </div>
  )
}

function WordSort({ trial, onAnswer }: SingleTrial) {
  return (
    <>
      <div className="v3-arena">
        <strong className="v3-word">{trial.text}</strong>
      </div>
      <Decision
        choices={[...sides('动物', '日常物品'), { value: ' ', label: '约定词（空格）' }]}
        onAnswer={onAnswer}
      />
    </>
  )
}

export function WordRecall({ onChoose }: { onChoose: (word: string) => void }) {
  const words = ['雨衣', '雨伞', '地图', '雨鞋']
  return (
    <div className="v3-stage">
      <h2>刚才开局约定遇到哪个词按空格？</h2>
      <Choices
        choices={words.map((label, i) => ({ label, value: digits[i] }))}
        onPick={(key) => onChoose(words[Number(key) - 1])}
      />
    </div>
  )
}

const packingSteps = steps.map((step, i) => digits[i] + ' ' + step)

export function PackingLoop() {
  return (
    <>
      {packingSteps.map(label => <span key={label}>{label} → </span>)}
      <span>回到 {packingSteps[0]}</span>
    </>
  )
}

function Unravel({ trial, onAnswer, practice }: StageProps) {
  const [phase, setPhase] = useState<'history' | 'wait' | 'choose'>('history')
  const [quiz, setQuiz] = useState<string>()
  useAfter(2200, () => setPhase('wait'))
  useAfter(5200, () => setPhase('choose'))
  if (phase === 'history') {
    return (
      <div className="v3-arena v3-history">
        <p className="v3-unravel-hint">
          <span>记住最后停在哪一步</span><span>（稍后接着往下做）</span>
        </p>
        <h2>装箱刚做到：</h2>
        <div>
          {trial.text.split(' → ').map(step => (
            <span key={step}>{packingSteps[steps.indexOf(step)] ?? step}</span>
          ))}
        </div>
      </div>
    )
  }
  if (phase === 'wait') {
    return (
      <div className="v3-arena v3-wait">
        {trial.quiz ? (
          <div className="v3-quiz">
            <p className="v3-unravel-hint">
              <span>临时打断 · 先答这道小题，</span><span>别忘刚才做到哪步</span>
            </p>
            <h2>⚡ {trial.quiz.text}</h2>
            <Choices
              selected={quiz}
              disabled={!!quiz}
              onPick={setQuiz}
              choices={[
                { value: left, label: '是 (←)' },
                { value: right, label: '否 (→)' },
              ]}
            />
            {practice && quiz && (
              <p role="status">
                {quiz === trial.quiz.answer
                  ? '对啦'
                  : '刚才应该按“' + (trial.quiz.answer === left ? '是' : '否') + '”'}
              </p>
            )}
          </div>
        ) : (
          <h2>安静等 3 秒，<wbr />心里记好下一步…</h2>
        )}
        <div className="v3-progress">
          <i style={{ animationDuration: '3s' }} />
        </div>
      </div>
    )
  }
  return (
    <>
      <h2>回到装箱，刚才停下后紧接着该做哪一步？</h2>
      <p className="v3-unravel-hint">
        固定循环：<PackingLoop /><span>（选刚才最后一步的下一项）</span>
      </p>
      <Decision
        choices={packingSteps.map((label, i) => ({ value: digits[i], label }))}
        extra={{ quiz }}
        onAnswer={onAnswer}
      />
    </>
  )
}

function Captions({
  source,
  duration,
  onDone,
}: {
  source: string
  duration: number
  onDone: () => void
}) {
  const [lines] = useState(() => captionLines(source))
  const [line, setLine] = useState(0)
  useLayoutEffect(() => {
    const timers = lines.map((_, i) =>
      window.setTimeout(() => setLine(i), Math.round((duration * i) / lines.length)),
    )
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [duration, lines])
  useAfter(duration, onDone)
  return (
    <>
      <span className="v3-badge">正在播放字幕</span>
      <p aria-live="polite" className="v3-caption">
        {lines[line]}
      </p>
      <div className="v3-progress">
        <i style={{ animationDuration: duration + 'ms' }} />
      </div>
    </>
  )
}

function Playback({ source, onDone }: { source: string; onDone: () => void }) {
  const [mode, setMode] = useState<'loading' | 'playing' | 'captions'>('loading')
  const [canFinish, setCanFinish] = useState(false)
  const duration = Math.min(10000, Math.max(7000, source.length * 230))
  const voiceDuration = Math.max(2500, source.length * 230)

  useEffect(
    () =>
      speakChinese(source, {
        onStart: () => setMode('playing'),
        onEnd: onDone,
        onFallback: () => setMode('captions'),
      }),
    [source, onDone],
  )
  // 有的浏览器正常读完却没有发结束事件。留一个手动进入问题的入口。
  useAfter(mode === 'playing' ? voiceDuration : null, () => setCanFinish(true))

  return (
    <div className="v3-arena v3-playback">
      {mode === 'captions' ? (
        <Captions source={source} duration={duration} onDone={onDone} />
      ) : (
        <>
          <h2>{mode === 'loading' ? '准备播放…' : '仔细听这段话'}</h2>
          <div className="v3-wave" aria-hidden="true">
            {range(5).map((i) => (
              <i key={i} />
            ))}
          </div>
          <div className="v3-progress">
            {mode === 'playing' && <i style={{ animationDuration: voiceDuration + 'ms' }} />}
          </div>
          {canFinish && <button onClick={onDone}>听完了，去答题</button>}
        </>
      )}
    </div>
  )
}

function Passage({ task, trial, onAnswer }: StageProps) {
  const [readMs, setReadMs] = useState<number>()
  const [heard, setHeard] = useState(false)
  const elapsed = useElapsed()
  const finishPlayback = useRef(() => setHeard(true))
  if (trial.source && task === 'reading' && readMs === undefined) {
    return (
      <>
        <p className="v3-source">{trial.source}</p>
        <button className="v3-primary" onClick={() => setReadMs(elapsed())}>
          我读完了，收起正文答题
        </button>
      </>
    )
  }
  if (trial.source && task === 'listening' && !heard) {
    return <Playback source={trial.source} onDone={finishPlayback.current} />
  }
  return (
    <>
      <div className="v3-arena">
        <h2 className="v3-question">{trial.text}</h2>
      </div>
      <Decision
        choices={sides(trial.options![0], trial.options![1])}
        extra={{ readMs }}
        onAnswer={onAnswer}
      />
    </>
  )
}

function Stimulus(props: StageProps) {
  switch (props.task) {
    case 'sart':
    case 'pvt':
    case 'posner':
      return <PressStage {...props} />
    case 'flanker':
      return <Flanker {...props} />
    case 'stroop':
      return <Stroop {...props} />
    case 'search':
      return <LetterSearch {...props} />
    case 'mot':
      return <Tracking {...props} />
    case 'two_back':
      return <TwoBack {...props} />
    case 'visual_wm':
      return <LineMemory {...props} />
    case 'corsi':
      return <Corsi {...props} />
    case 'switch':
      return <RuleSwitch {...props} />
    case 'pm_task':
      return <WordSort {...props} />
    case 'unravel':
      return <Unravel {...props} />
    case 'reading':
    case 'listening':
      return <Passage {...props} />
  }
}

function correction(task: TaskId, trial: Trial) {
  const key = trial.correct
  if (!key) return task === 'sart' ? '有 3，刚才不用按' : '没有绿点，刚才不用按'
  if (task === 'corsi') return '刚才的顺序是 ' + [...key].join(' → ')
  if (task === 'unravel') return '刚才应该按“' + steps[Number(key) - 1] + '”'
  if (task === 'stroop') return '刚才应该按“' + inks[inkKeys.indexOf(key)] + '墨水”'
  if (key === ' ') return task === 'pm_task' ? '刚才应该按“约定词”' : '刚才应该按一下空格或按钮'
  const side = key === left ? '左' : '右'
  const option = trial.options?.[key === left ? 0 : 1]
  return '刚才应该按' + side + '边' + (option ? '的“' + option + '”' : '的按钮')
}

// 每换一题就重新挂载。按钮、键盘、自动结束共用同一个提交入口。
export function V3TaskStage(props: StageProps) {
  const { practice, task, trial, onAnswer } = props
  const submitted = useRef(false)
  const [feedback, setFeedback] = useState<{ answer: Answer; ok: boolean }>()
  useAfter(feedback ? (feedback.ok ? 800 : 1400) : null, () => onAnswer(feedback!.answer))

  function submit(answer: Answer, method?: Method) {
    if (submitted.current) return
    submitted.current = true
    const recorded = method ? { ...answer, inputMethod: method } : answer
    if (practice && !(task === 'two_back' && trial.watch)) {
      setFeedback({ answer: recorded, ok: answer.value === trial.correct })
    } else {
      onAnswer(recorded, method)
    }
  }

  // 每题都会重新挂载，只在进入试做或正式阶段时播放一次入场动画。
  const stageClass = props.index === 0 ? 'v3-stage elastic-scale' : 'v3-stage'
  return (
    <div className="v3-trial">
      <div className={stageClass} inert={!!feedback}>
        <Stimulus {...props} onAnswer={submit} />
      </div>
      {practice && (
        <div className="v3-feedback" role="status">
          {feedback && (
            <span className={feedback.ok ? 'v3-ok' : 'v3-warn'}>
              {feedback.ok ? (
                <>
                  <Check aria-hidden="true" />
                  对啦
                </>
              ) : (
                correction(task, trial)
              )}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
