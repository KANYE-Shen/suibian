import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bell, Check, RotateCcw, Timer } from 'lucide-react'
import type { ApiClient } from './apiClient.ts'
import type { GameCard, GameId, InputMode } from './v3Training.ts'
import { pickDailyMiniGames } from './v3Training.ts'
import { Artwork } from './ui.tsx'

const gameArt: Record<GameId, number> = {
  breath: 0,
  stars: 1,
  proof: 2,
  last: 3,
  grid: 3,
  lanes: 4,
  stop: 4,
  bell: 4,
  urgent: 5,
  notice: 5,
}

const gameStyles = `
  .v3-training-home .v3-game-grid {
    width: 100%;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 32px;
  }

  .v3-training-home .v3-game-grid .v3-game-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(96px, 32%);
    grid-template-rows: 1fr auto;
    gap: 16px;
    align-items: center;
    padding: clamp(20px, 2.4vw, 30px);
  }

  .v3-game-grid .v3-game-card .art-slot {
    grid-area: 1 / 2 / 3 / 3;
    justify-self: center;
  }

  .v3-game-card .art-slot img {
    width: 100%;
    height: auto;
  }

  .v3-game-grid .v3-game-card h3 {
    font-size: 19px;
  }

  .v3-game-grid .v3-game-card p {
    margin-top: 8px;
    color: var(--muted);
    font-size: 15px;
  }

  .v3-game-grid .v3-game-card > button {
    width: fit-content;
    padding-inline: 20px;
  }

  .v3-round .v3-game-play {
    max-width: none;
    background: var(--base);
    box-shadow: var(--inset);
    border: 0;
    border-radius: 18px;
  }

  @media (max-width: 800px) {
    main.v3-training-home .v3-game-grid .v3-game-card {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto 1fr auto;
      align-items: start;
      justify-items: center;
      gap: 12px;
      padding: 18px 12px;
      text-align: center;
    }

    .v3-game-grid .v3-game-card .art-slot {
      grid-area: 1 / 1;
      width: min(100%, 104px);
    }

    .v3-game-grid .v3-game-card h3 {
      font-size: 16px;
      text-wrap: balance;
    }

    .v3-game-grid .v3-game-card p {
      font-size: 14px;
      line-height: 1.55;
    }

    .v3-game-grid .v3-game-card > button {
      grid-row: 3;
      width: 100%;
      padding: 8px 4px;
      font-size: 14px;
    }
  }
`

const workflow = ['核对名单', '检查附件', '填写日期', '盖章确认', '归档发送']
const notices = [
  { title: '取票通知', text: '讲座入场票周三 18:00 前到一楼服务台领取。已登记但名字有误的，请带报名回执在周四 12:00 前更正。代领需要出示登记人的二维码。', answer: '已登记且名字有误的人可在周四中午前更正。', options: ['所有人都能在周四更正', '名字有误且已登记的人能更正', '代领不需要二维码'] },
  { title: '画室借还', text: '画笔请在周五 17:30 前归还到二号柜。参加周五晚课的人可在下课后归还，但须在 21:00 前放回并登记。缺少笔帽的画笔请单独交给值班老师。', answer: '晚课学员可延后，但不能过 21:00。', options: ['所有人都能等到九点归还', '晚课学员可在九点前归还并登记', '缺笔帽的画笔放回二号柜'] },
  { title: '会议室预约', text: '四号会议室须提前一天预约，每次最多两小时。临时取消请在开始前 30 分钟操作；设备故障导致取消的，请联系前台登记，不计爽约。', answer: '设备故障取消要联系前台登记。', options: ['可以当天预约', '每次最多三小时', '设备故障取消不计爽约，但要登记'] },
  { title: '报销材料', text: '本月报销请于 28 日 17:00 前提交成功。已在系统登记、且材料被退回补正的，可在次月 2 日 12:00 前重新提交退回项目。只保存草稿不算提交。', answer: '补交只适用于已登记且材料被退回的人。', options: ['草稿保存成功就算提交', '任何人都能在次月补交', '已登记且材料退回的人可补交'] },
  { title: '快递柜取件', text: '包裹请在收到短信后 24 小时内取走。超过时限的，可在柜机仍显示包裹时申请延长 12 小时；冷藏件不能延期，请直接联系站点。', answer: '冷藏件不能申请延期。', options: ['所有包裹都能延长 12 小时', '冷藏件不能延期', '只要收到短信就能延期'] },
  { title: '图书馆研修室', text: '研修室预约时段为 9:00 至 21:00，每人每天最多预约两小时。预约后 15 分钟未签到将自动取消；持无障碍服务证明的读者可提前电话签到。', answer: '持证明的读者可电话提前签到。', options: ['每天最多预约三小时', '迟到 15 分钟才取消', '持无障碍服务证明可电话提前签到'] },
]
const noticeCorrectIndices = [1, 1, 2, 2, 1, 2]

function todayKey() {
  const now = new Date()
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}

type Challenge = { prompt: string; options: string[]; correct: number; lane?: string; reminder?: boolean; hold?: boolean; rows?: string[] }

function challengeFor(id: GameId, index: number): Challenge {
  if (id === 'lanes') {
    const top = index % 3 !== 1
    const number = [3, 8, 4, 7, 2][index % 5]
    const solid = index % 2 === 0
    return {
      prompt: `${top ? '上路：数字比 5 大还是小？' : '下路：图形是实心还是空心？'}  ·  ${number}  ${solid ? '●' : '○'}`,
      options: top ? ['比 5 大', '不比 5 大'] : ['实心', '空心'],
      correct: top ? Number(number > 5) : Number(!solid),
      lane: top ? '上路' : '下路',
    }
  }
  if (id === 'bell') {
    const items = ['★ 蓝色文件夹', '苹果', '水杯', '订书机', '牛奶', '★ 便签纸', '面包', '剪刀', '绿茶', '资料袋', '橙汁', '胶带', '饼干', '计算器', '咖啡', '回形针', '饺子', '铅笔', '豆浆', '纸巾', '尺子', '香蕉']
    const word = items[index % items.length]
    const food = /苹果|牛奶|面包|绿茶|橙汁|饼干|咖啡|饺子|豆浆|香蕉/.test(word)
    return { prompt: `分到办公用品或食物：${word}`, options: ['办公用品', '食物'], correct: Number(food), reminder: word.includes('★') || word === '绿茶' || word === '咖啡' }
  }
  if (id === 'stop') {
    const hold = index % 4 === 0
    const shape = index % 2 ? '方形' : '圆形'
    const fill = index % 3 ? '空心' : '实心'
    const rule = index % 2 ? '看填充' : '看形状'
    const options = rule === '看形状' ? ['圆形', '方形'] : ['实心', '空心']
    const correct = rule === '看形状' ? Number(shape === '方形') : Number(fill === '空心')
    return { prompt: `${rule}：${shape}，${fill}${hold ? '；提示：停' : ''}`, options: hold ? ['停住'] : options, correct: hold ? 0 : correct, hold }
  }
  if (id === 'proof') {
    const target = (index * 3 + 1) % 4
    const rows = ['己己己己', '已已已已', '巳巳巳巳', '己已巳己']
    return { prompt: '哪一行混进了不同的字？', options: ['甲行', '乙行', '丙行', '丁行'], correct: target, rows: rows.map((_, i) => i === target ? '己 已 巳 己' : rows[i]) }
  }
  const paired = index % 3 !== 1
  return { prompt: paired ? '★　●' : '●　★', options: ['找到搭子', '没有搭子'], correct: Number(!paired) }
}

export function MiniGames({
  api, weakestGroups, canPlay, onUpgrade, refresh, gameSettings = {},
}: {
  api: ApiClient
  weakestGroups: string[]
  canPlay: boolean
  onUpgrade: () => void
  refresh: () => void
  gameSettings?: Partial<Record<GameId, { enabled?: boolean; weight?: number }>>
}) {
  const [selected, setSelected] = useState<GameCard>()
  const day = todayKey()
  const cards = useMemo(
    () => pickDailyMiniGames(day, weakestGroups, 0, gameSettings),
    [day, weakestGroups, gameSettings],
  )

  return (
    <section className="v3-training-section" aria-labelledby="games-title">
      <style>{gameStyles}</style>
      <header className="v3-training-heading">
        <h2 id="games-title">今日小训练</h2>
        <span>每局 2–3 分钟</span>
      </header>
      {selected ? (
        <GameRound
          api={api}
          game={selected}
          onExit={() => setSelected(undefined)}
          onSaved={refresh}
        />
      ) : (
        <div className="v3-game-grid elastic-scale">
          {cards.map(card => (
            <article className="v3-game-card border-trace" key={card.id}>
              <div>
                <h3>{card.name}</h3>
                <p>{card.hint}</p>
              </div>
              <Artwork id={gameArt[card.id]} training />
              <button className="v3-primary" onClick={() => canPlay ? setSelected(card) : onUpgrade()}>
                {canPlay ? '开始这局' : '解锁下一局'}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function GameRound({ api, game, onExit, onSaved }: {
  api: ApiClient
  game: GameCard
  onExit: () => void
  onSaved: () => void
}) {
  const startedAt = useRef(Date.now())
  const promptAt = useRef(performance.now())
  const saved = useRef(false)
  const [phase, setPhase] = useState(game.id === 'notice' ? 'read' : game.id === 'bell' ? 'briefing' : 'play')
  const [index, setIndex] = useState(0)
  const [hits, setHits] = useState(0)
  const [mistakes, setMistakes] = useState(0)
  const [reactions, setReactions] = useState<number[]>([])
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [inputMode, setInputMode] = useState<InputMode>('touch')
  const [reminderIndex, setReminderIndex] = useState(-1)
  const [bellHit, setBellHit] = useState(-1)
  const [grid, setGrid] = useState(() => Array.from({ length: 16 }, (_, i) => i + 1).sort(() => Math.random() - 0.5))
  const [breathCount, setBreathCount] = useState(0)
  const [number, setNumber] = useState(1)
  const [urgentIndex, setUrgentIndex] = useState(0)
  const [urgentPhase, setUrgentPhase] = useState<'work' | 'urgent' | 'return'>('work')
  const [urgentSeconds, setUrgentSeconds] = useState(10)
  const [urgentHits, setUrgentHits] = useState(0)
  const [streamRound, setStreamRound] = useState(0)
  const [sequence, setSequence] = useState<number[]>([])
  const [flashIndex, setFlashIndex] = useState(0)
  const [typed, setTyped] = useState('')
  const [advanced, setAdvanced] = useState(localStorage.getItem('suibian.last3') === '1')
  const [noticeIndex, setNoticeIndex] = useState(Math.floor(Math.random() * notices.length))
  const [remembered, setRemembered] = useState<number[]>([])
  const [noticeAnswer, setNoticeAnswer] = useState(-1)
  const [noticeSeconds, setNoticeSeconds] = useState(45)
  const [stopReady, setStopReady] = useState(false)
  const challenge = challengeFor(game.id, index)
  const trialCount = game.id === 'lanes' ? 20 : game.id === 'bell' ? 22 : game.id === 'stop' ? 20 : game.id === 'proof' ? 6 : 24

  useEffect(() => {
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => { promptAt.current = performance.now() }, [index, urgentIndex, streamRound])
  useEffect(() => {
    if (game.id !== 'urgent' || urgentPhase !== 'urgent') return
    const timer = window.setInterval(() => setUrgentSeconds(value => Math.max(0, value - 1)), 1000)
    const finish = window.setTimeout(() => setUrgentPhase('return'), 10000)
    return () => { window.clearInterval(timer); window.clearTimeout(finish) }
  }, [game.id, urgentPhase])
  useEffect(() => {
    if (game.id !== 'urgent' || urgentPhase !== 'return') return
    const timer = window.setTimeout(() => {
      setMistakes(value => value + 1)
      if (urgentIndex >= 5) void saveRound(urgentHits, 8, { bounceBack: urgentHits, repeatedSteps: mistakes + 1 })
      else {
        setUrgentIndex(value => value + 1)
        setUrgentPhase('work')
      }
    }, 3500)
    return () => window.clearTimeout(timer)
  }, [game.id, urgentPhase, urgentIndex])
  useEffect(() => {
    if (game.id !== 'last' || phase !== 'flash') return
    const timer = window.setTimeout(() => {
      if (flashIndex + 1 >= sequence.length) setPhase('recall')
      else setFlashIndex(value => value + 1)
    }, 900)
    return () => window.clearTimeout(timer)
  }, [game.id, phase, flashIndex, sequence.length])
  useEffect(() => {
    if (game.id !== 'notice' || phase !== 'read') return
    const timer = window.setInterval(() => setNoticeSeconds(value => {
      if (value <= 1) {
        window.clearInterval(timer)
        setPhase('recall')
        return 0
      }
      return value - 1
    }), 1000)
    return () => window.clearInterval(timer)
  }, [game.id, phase])
  useEffect(() => {
    if (game.id !== 'stop') return
    setStopReady(false)
    const timer = window.setTimeout(() => setStopReady(true), challenge.hold ? 1300 : 0)
    return () => window.clearTimeout(timer)
  }, [game.id, index, challenge.hold])
  useEffect(() => {
    if (game.id !== 'stars' || phase !== 'play') return
    const timer = window.setTimeout(() => answer(false, 24), index < 12 ? 1800 : 1400)
    return () => window.clearTimeout(timer)
  }, [game.id, phase, index])

  async function saveRound(finalHits: number, total: number, details: Record<string, number> = {}) {
    if (saved.current) return
    saved.current = true
    setPhase('done')
    const at = Date.now()
    try {
      await api.train('game', {
        id: crypto.randomUUID(), at, itemId: game.id, kind: 'game',
        seconds: Math.max(1, Math.round((at - startedAt.current) / 1000)), hits: finalHits, total,
        reactions: { touch: inputMode === 'touch' ? reactions : [], keyboard: inputMode === 'keyboard' ? reactions : [] },
        details: { ...details, mistakes },
      })
      onSaved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '这局没存上，请再试一次。')
    }
  }

  function answer(correct: boolean, count = trialCount) {
    const nextHits = hits + Number(correct)
    const nextIndex = index + 1
    const ms = Math.round(performance.now() - promptAt.current)
    setHits(nextHits)
    setIndex(nextIndex)
    setReactions(items => [...items, ms])
    if (!correct) setMistakes(value => value + 1)
    let reminders = reminderIndex + 1
    if (game.id === 'bell' && challenge.reminder) {
      const found = bellHit === index
      if (found) setReminderIndex(value => value + 1)
      reminders = Math.max(0, reminders + Number(found))
    }
    if (nextIndex >= count) {
      const total = game.id === 'bell' ? count + 4 : count
      const extras: Record<string, number> | undefined = game.id === 'bell'
        ? { reminders, reminderTotal: 4 }
        : undefined
      void saveRound(nextHits + (game.id === 'bell' ? reminders : 0), total, extras)
    }
  }

  function nextSequence() {
    const size = 4 + Math.floor(Math.random() * 5)
    setSequence(Array.from({ length: size }, () => Math.floor(Math.random() * 10)))
    setFlashIndex(0)
    setTyped('')
    setPhase('flash')
  }

  function submitSequence() {
    const length = advanced ? 3 : 2
    const expected = sequence.slice(-length).join('')
    const entered = typed.replace(/\D/g, '').slice(-length)
    const correct = entered === expected
    const prior = sequence.slice(0, -length)
    const expired = entered.split('').some(char => prior.includes(Number(char)))
    const reverse = entered === expected.split('').reverse().join('')
    const nextHits = hits + (correct ? length : 0)
    setHits(nextHits)
    setIndex(value => value + 1)
    if (streamRound >= 5) {
      if (!advanced && nextHits >= 10) {
        localStorage.setItem('suibian.last3', '1')
        setAdvanced(true)
      }
      void saveRound(nextHits, (advanced ? 3 : 2) * 6, { reversed: Number(reverse), expiredItem: Number(expired) })
      return
    }
    setStreamRound(value => value + 1)
    setTimeout(nextSequence, 350)
  }

  function clickGrid(value: number) {
    if (value !== number) {
      setMistakes(count => count + 1)
      return
    }
    const next = number + 1
    setHits(count => count + 1)
    setNumber(next)
    if (next > 16) void saveRound(16, 16, { misTaps: mistakes })
    else setGrid(items => items.slice().sort(() => Math.random() - 0.5))
  }

  function submitNotice() {
    const correct = noticeCorrectIndices[noticeIndex]
    const nextHits = Number(remembered.includes(correct)) + Number(noticeAnswer === correct)
    void saveRound(nextHits, 2, { exceptionCaught: Number(noticeAnswer === correct) })
  }

  const notice = notices[noticeIndex]
  return (
    <article key={phase} className="v3-round elastic-scale">
      <header className="v3-round-heading">
        <button className="v3-icon-button" aria-label="返回今日组合" title="返回今日组合" onClick={onExit}><ArrowLeft /></button>
        <div><h3>{game.name}</h3><p><Timer size={15} /> 已练 {Math.floor(elapsed / 60)} 分 {elapsed % 60} 秒</p></div>
      </header>
      <div className="v3-round-tools">
        <span>答对 {hits}</span>
        <button aria-pressed={inputMode === 'touch'} onClick={() => setInputMode('touch')}>触屏</button>
        <button aria-pressed={inputMode === 'keyboard'} onClick={() => setInputMode('keyboard')}>键盘</button>
      </div>

      {game.id === 'urgent' && phase !== 'done' && (
        <div key={urgentPhase} className="v3-game-play elastic-scale">
          <p className="v3-game-count">第 {urgentIndex + 1} 步 · 主流程</p>
          {urgentPhase === 'work' && <>
            <p className="v3-game-prompt">你现在做到：{workflow[urgentIndex % workflow.length]}。下一步是什么？</p>
            <div className="v3-game-options">{workflow.map((step, i) => <button key={step} onClick={() => {
              const correct = i === (urgentIndex + 1) % workflow.length
              setUrgentHits(value => value + Number(correct))
              setUrgentIndex(value => value + 1)
              if (!correct) setMistakes(value => value + 1)
              if (urgentIndex === 2) { setUrgentPhase('urgent'); setUrgentSeconds(10) }
              else if (urgentIndex >= 5) void saveRound(urgentHits + Number(correct), 8, { bounceBack: urgentHits, repeatedSteps: mistakes })
            }}>{step}</button>)}</div>
          </>}
          {urgentPhase === 'urgent' && <div className="v3-interrupt" role="dialog" aria-label="临时插队急件">
            <strong>⚡ 临时插队：加急核算</strong><p>4 × 7 = ？</p><b>还剩 {urgentSeconds} 秒</b>
            <div className="v3-game-options">{['24', '28', '32'].map(value => <button key={value} onClick={() => {
              if (value === '28') setUrgentHits(count => count + 1)
              setUrgentPhase('return')
            }}>{value}</button>)}</div>
          </div>}
          {urgentPhase === 'return' && <>
            <p className="v3-game-prompt">临时事办完了。刚才主流程的下一步是哪一项？</p>
            <div className="v3-game-options">{workflow.filter((_, i) => [2, 3, 4].includes(i)).map(step => <button key={step} onClick={() => {
              const correct = step === workflow[(urgentIndex + 1) % workflow.length]
              if (correct) setUrgentHits(value => value + 1)
              else setMistakes(value => value + 1)
              setUrgentIndex(value => value + 1)
              setUrgentPhase('work')
              if (urgentIndex >= 5) void saveRound(urgentHits + Number(correct), 8, { bounceBack: urgentHits, repeatedSteps: mistakes })
            }}>{step}</button>)}</div>
          </>}
        </div>
      )}

      {game.id === 'grid' && phase !== 'done' && <div className="v3-grid-game">
        <p>按顺序找数字：{number} / 16</p>
        <div className="v3-number-grid">{grid.map(value => <button key={value} onClick={() => clickGrid(value)}>{value}</button>)}</div>
      </div>}

      {game.id === 'breath' && phase !== 'done' && <div className="v3-breath-game">
        <div className="v3-breath-orb" aria-label="呼吸圆点" />
        <p>呼气时轻点一下，慢慢从 1 数到 9。</p>
        <strong>{breathCount % 9 + 1}</strong>
        <button className="v3-primary" onClick={() => {
          const next = breathCount + 1
          setBreathCount(next)
          setHits(next)
          if (next >= 27) void saveRound(27, 27, { cycles: 3 })
        }}>呼气数一下</button>
        <button className="v3-secondary" onClick={() => { setBreathCount(0); setHits(0) }}><RotateCcw size={16} />刚走神了，拉回来从 1 重数</button>
      </div>}

      {game.id === 'last' && phase !== 'done' && <div className="v3-last-game">
        <p>第 {streamRound + 1} 串 · 记住最后 {advanced ? '三个' : '两个'}，按原顺序输入</p>
        {phase === 'play' && <button className="v3-primary" onClick={nextSequence}>开始看数字</button>}
        {phase === 'flash' && <div className="v3-flash-number" aria-live="polite">{sequence[flashIndex]}</div>}
        {phase === 'recall' && <>
          <p>只输入最后 {advanced ? '三个' : '两个'}数字：</p>
          <input autoFocus value={typed} inputMode="numeric" maxLength={advanced ? 3 : 2} onChange={event => setTyped(event.target.value)} onKeyDown={event => event.key === 'Enter' && submitSequence()} />
          <button className="v3-primary" onClick={submitSequence}>核对这一串</button>
        </>}
      </div>}

      {game.id === 'notice' && phase !== 'done' && <div className="v3-notice-game">
        {phase === 'read' ? <>
          <p className="v3-game-count">读完后盖住，记住对象、时间和例外 · {noticeSeconds} 秒</p>
          <h4>{notice.title}</h4><p className="v3-notice-copy">{notice.text}</p>
        </> : <>
          <p className="v3-game-prompt">盖住通知后，选出你记得的要点：</p>
          {notice.options.map((option, i) => <label className="v3-check-option" key={option}><input type="checkbox" checked={remembered.includes(i)} onChange={() => setRemembered(items => items.includes(i) ? items.filter(value => value !== i) : [...items, i])} />{option}</label>)}
          <h4>哪句最能说明通知里的例外？</h4>
          <div className="v3-game-options">{notice.options.map((option, i) => <button aria-pressed={noticeAnswer === i} key={option} onClick={() => setNoticeAnswer(i)}>{option}</button>)}</div>
          <button className="v3-primary" disabled={noticeAnswer < 0} onClick={submitNotice}>提交回想</button>
        </>}
      </div>}

      {game.id === 'bell' && phase === 'briefing' && <div className="v3-bell-briefing">
        <p>先按办公用品、食物两类分词。看见蓝色星标或饮品，先点提醒铃，再继续分类。</p>
        <button className="v3-primary" onClick={() => setPhase('play')}>我记住了，开始</button>
      </div>}
      {!['urgent', 'grid', 'breath', 'last', 'notice'].includes(game.id) && phase === 'play' && (
        <div className="v3-game-play">
          <p className="v3-game-count">第 {index + 1} / {trialCount} 题</p>
          {game.id === 'lanes' && <p className="v3-lane-indicator">当前通道：{challenge.lane}</p>}
          {game.id === 'bell' && phase === 'play' && <>
            {challenge.reminder && <button className="v3-bell-button" aria-pressed={bellHit === index} onClick={() => setBellHit(index)}><Bell size={18} />提醒铃</button>}
          </>}
          <p className="v3-game-prompt">{challenge.prompt}</p>
      {challenge.rows && <div className="v3-proof-grid">{challenge.rows.map((row, i) => <span key={i}>{String.fromCharCode('甲'.charCodeAt(0) + i)} · {row}</span>)}</div>}
          {challenge.hold && !stopReady ? <p className="v3-hold-prompt">先停住 1.3 秒，再作答。</p> : (
            <div className="v3-game-options">{challenge.options.map((option, i) => <button key={option} onClick={() => answer(i === challenge.correct, game.id === 'proof' ? 6 : trialCount)}>{option}</button>)}</div>
          )}
        </div>
      )}

      {phase === 'done' && <div className="v3-game-result" role="status">
        <Check size={25} /><h4>这局记好了</h4><p>答对 {hits} 次，错过 {mistakes} 次。下次换个组合再练。</p>
        {error && <p className="v3-inline-error">{error}</p>}
        {game.id === 'last' && advanced && <p>解锁了进阶回想：下一次可以只记最后三个。</p>}
        <button className="v3-primary" onClick={onExit}>回到今日组合</button>
      </div>}
    </article>
  )
}
