import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Check, LockKeyhole, Mic, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { Artwork } from './ui.tsx'
import { Breath } from './Breath.tsx'
import type { ApiClient } from './apiClient.ts'
import type { Account } from './commerce.ts'
import { mergeEnduranceLessons, type AdminLesson } from './v3AdminData.ts'
import { articles, bonusTitles, isPack, levels, topics, videos, type Article, type Drawing, type Topic, type Video } from './enduranceCorpus.ts'
import { clampVideoSeek, type RecallFeedback, type Rewind } from './v3Training.ts'

const preparationStyles = `
  .v3-training-home .v3-prepare-panel {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: center;
    gap: 24px;
    text-align: center;
  }

  .v3-prepare-copy, .v3-focus-practice {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    align-content: center;
    gap: 14px;
    min-width: 0;
  }

  .v3-prepare-copy .v3-step-label {
    color: var(--ink);
    font-size: 19px;
    font-weight: 600;
  }

  .v3-prepare-copy .v3-prepare-tabs {
    width: min(100%, 300px);
  }

  .v3-focus-practice .breath {
    position: relative;
    width: min(100%, 264px);
  }

  .v3-focus-target, .v3-focus-target::before, .v3-focus-target::after {
    grid-area: 1 / 1;
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--base);
    box-shadow: var(--inset);
  }

  .v3-focus-target {
    width: min(100%, 226px);
    margin: 19px 0;
  }

  .v3-focus-target::before {
    content: '';
    width: 68%;
    box-shadow: var(--raised);
  }

  .v3-focus-target::after {
    content: '';
    width: 13%;
    background: radial-gradient(circle at 32% 25%, var(--shine), var(--primary) 48%, var(--accent));
    box-shadow: var(--near);
  }

  .v3-focus-practice .v3-countdown {
    color: var(--muted);
    font-size: 16px;
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 640px) {
    .v3-training-home .v3-prepare-panel {
      grid-template-columns: minmax(0, 1fr);
      gap: 16px;
    }

    .v3-prepare-copy .art-slot img {
      width: 90px;
      height: auto;
    }

    .v3-focus-practice .breath {
      width: min(100%, 200px);
    }

    .v3-focus-target {
      width: 162px;
    }
  }
`

type Recorder = {
  lang: string
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}
type RecorderWindow = Window & { SpeechRecognition?: new () => Recorder; webkitSpeechRecognition?: new () => Recorder }

function durationFor(level: number) {
  return [90, 240, 420][level]
}

function SceneArt({ drawing, pulse }: { drawing: Drawing; pulse: number }) {
  const accent = drawing === 'sugar' || drawing === 'plate' ? '#d58045' : drawing === 'brain' ? '#b96b65' : '#3f876d'
  return (
    <svg className="v3-film-art" viewBox="0 0 640 250" role="img" aria-label="科普动画画面">
      <path d="M0 209H640" stroke="#d5dfd7" strokeWidth="2" />
      {drawing === 'brain' && <>
        <path d="M249 171c-42 3-66-27-58-57 4-16 16-27 30-33-5-29 20-48 47-39 18-25 56-17 64 8 30-4 49 23 40 49 25 23 13 62-16 70-17 21-52 17-67-2-15 13-29 11-40 4Z" fill="#efd2c5" stroke="#9c625a" strokeWidth="4" />
        <path d="M279 72c-14 23 18 31 2 52s14 29 2 52m43-111c-15 20 13 31-2 48-15 17 12 28-1 44m-81-77c18 7 18 22 2 33m91 1c16-9 27 3 17 16" fill="none" stroke="#bc7d70" strokeWidth="4" strokeLinecap="round" />
        <path d={`M320 ${50 + pulse % 7}c-19 16-19 30 0 43 19-13 19-27 0-43Z`} fill="#6eae93" opacity=".8" />
        <circle cx="320" cy="169" r="9" fill="#5d9e82" />
      </>}
      {drawing === 'sugar' && <>
        <path d="M102 172H548M122 179V52" fill="none" stroke="#9eaaa1" strokeWidth="3" />
        <path d={`M124 166C185 158 177 57 258 ${73 + pulse % 9}S351 174 411 143s57-55 133-39`} fill="none" stroke={accent} strokeWidth="7" strokeLinecap="round" />
        <path d="M125 186v-12m100 12v-12m100 12v-12m100 12v-12m100 12v-12" stroke="#9eaaa1" strokeWidth="3" />
        <circle cx="258" cy={73 + pulse % 9} r="10" fill="#fff" stroke={accent} strokeWidth="5" />
      </>}
      {drawing === 'clock' && <>
        <circle cx="320" cy="125" r="76" fill="#fffefa" stroke="#aebeb3" strokeWidth="5" />
        <path d="M320 68v57l44 25" fill="none" stroke="#3e6655" strokeWidth="7" strokeLinecap="round" />
        <circle cx="320" cy="125" r="8" fill={accent} />
        <path d="M280 40h80M310 25h20" stroke="#83968a" strokeWidth="5" strokeLinecap="round" />
        <circle cx={320 + Math.sin(pulse / 15) * 49} cy={125 + Math.cos(pulse / 15) * 49} r="7" fill="#d7ad4a" />
      </>}
      {drawing === 'caffeine' && <>
        <path d="M243 79h141l-13 105H258Z" fill="#e7f1e8" stroke="#628674" strokeWidth="5" />
        <path d="M384 96h26a29 29 0 0 1 0 58h-34" fill="none" stroke="#628674" strokeWidth="7" />
        <path d="M263 111h102" stroke="#b87947" strokeWidth="8" />
        <circle cx="278" cy="98" r="9" fill={accent} /><circle cx="305" cy="98" r="9" fill="#d4a747" />
        <path d={`M282 ${61 - pulse % 10}c-20-18 21-20 0-40m41 40c-20-18 21-20 0-40`} fill="none" stroke="#b7c8bb" strokeWidth="5" strokeLinecap="round" />
      </>}
      {drawing === 'reward' && <>
        <path d="M125 173h390" stroke="#8aa093" strokeWidth="4" />
        <path d={`M145 166C205 155 205 91 266 98s58 62 114 48 70-56 115-70`} fill="none" stroke={accent} strokeWidth="7" strokeLinecap="round" />
        <circle cx="266" cy="98" r="9" fill="#fff" stroke={accent} strokeWidth="5" />
        <path d="M445 48v44m-20-22h40" stroke="#d5ac47" strokeWidth="5" strokeLinecap="round" />
      </>}
      {drawing === 'desk' && <>
        <path d="M139 91h362v103H139Z" fill="#d8e4d9" stroke="#698776" strokeWidth="4" />
        <path d="M171 118h97m-97 23h132m-132 23h76" stroke="#739080" strokeWidth="5" strokeLinecap="round" />
        <rect x="349" y="111" width="102" height="66" rx="5" fill="#fffefa" stroke="#c6a24d" strokeWidth="4" />
        <path d={`M365 ${130 + pulse % 4}h69m-69 16h55`} stroke="#799285" strokeWidth="4" strokeLinecap="round" />
        <path d="M178 194v23m281-23v23" stroke="#698776" strokeWidth="8" />
      </>}
      {drawing === 'plate' && <>
        <circle cx="320" cy="128" r="79" fill="#fffefa" stroke="#b8c9bc" strokeWidth="7" />
        <path d="M320 53a75 75 0 0 1 65 113l-65-38Z" fill="#c9dfcf" />
        <path d="M320 128 255 166a75 75 0 0 1 0-76Z" fill="#e7c17a" />
        <path d="M320 128h75a75 75 0 0 1-75 75 75 75 0 0 1-65-37Z" fill="#d98b70" />
        <circle cx="320" cy="128" r={8 + pulse % 3} fill="#fffefa" />
      </>}
      {drawing === 'notes' && <>
        <rect x="209" y="55" width="222" height="137" rx="6" fill="#fffefa" stroke="#87998d" strokeWidth="4" />
        <path d="M241 91h157m-157 28h129m-129 28h147" stroke="#b2c0b5" strokeWidth="5" strokeLinecap="round" />
        <path d="m245 163 10 10 20-22" fill="none" stroke={accent} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      </>}
    </svg>
  )
}

export function EnduranceRehab({
  api, account, canPlay, onUpgrade, onShop, refresh, customLessons = [],
}: {
  api: ApiClient
  account: Account
  canPlay: boolean
  onUpgrade: () => void
  onShop: () => void
  refresh: () => void
  customLessons?: AdminLesson[]
}) {
  const [format, setFormat] = useState<'article' | 'video'>('article')
  const [topic, setTopic] = useState<Topic>('sleep')
  const [level, setLevel] = useState(0)
  const [customId, setCustomId] = useState('')
  const custom = useMemo(() => mergeEnduranceLessons([], customLessons), [customLessons])
  const selectedCustom = custom.find(item => item.id === customId)
  const article = useMemo(() => articles.find(item => item.topic === topic && item.level === level), [topic, level])
  const film = useMemo(() => videos.find(item => item.topic === topic && item.level === level), [topic, level])
  const packLocked = isPack(topic) && !account.packs.includes(topic)
  const customArticle = selectedCustom ? articleFromLesson(selectedCustom) : undefined
  const customFilm = selectedCustom ? videoFromLesson(selectedCustom) : undefined
  return (
    <section className="v3-training-section" aria-labelledby="endurance-title">
      <style>{preparationStyles}</style>
      <header className="v3-training-heading">
        <h2 id="endurance-title">原速看干货练习</h2>
      </header>
      <div className="v3-format-tabs" role="group" aria-label="选择练习形式">
        <button className="border-trace" aria-pressed={!customId && format === 'article'} onClick={() => {
          setCustomId('')
          setFormat('article')
        }}>读科普长文章</button>
        <button className="border-trace" aria-pressed={!customId && format === 'video'} onClick={() => {
          setCustomId('')
          setFormat('video')
        }}>看科普长视频（小动画 / 真人讲解）</button>
      </div>
      <div className="v3-topic-row" aria-label="选择主题">
        {(Object.entries(topics) as [Topic, string][]).map(([key, label]) => {
          const locked = isPack(key) && !account.packs.includes(key)
          return <button key={key} className="v3-topic-pill border-trace" aria-pressed={!customId && topic === key} onClick={() => {
            setCustomId('')
            setTopic(key)
          }}>
            {locked && <LockKeyhole size={14} />}{label}
          </button>
        })}
      </div>
      <div className="v3-level-tabs" role="group" aria-label="选择时长">
        {levels.map((label, index) => <button key={label} aria-pressed={level === index} onClick={() => setLevel(index)}>{label}</button>)}
      </div>
      {custom.length > 0 && <section className="v3-custom-lessons" aria-label="新添加的训练内容">
        <h3>新添加的内容</h3>
        <div>{custom.map(item => <button className="border-trace" key={item.id} aria-pressed={customId === item.id} onClick={() => setCustomId(customId === item.id ? '' : item.id)}>{item.kind === 'video' ? '视频' : '文章'} · {item.title}</button>)}</div>
      </section>}
      {!selectedCustom && packLocked && <div className="v3-pack-lock"><p>{bonusTitles[topic as 'exam' | 'afternoon']} · 用专注能量豆解锁</p><button onClick={onShop}>打开能量豆小屋</button></div>}
      {selectedCustom && customArticle && customFilm && <LessonFlow
        key={`custom-${selectedCustom.id}`}
        api={api} article={customArticle} film={customFilm} format={selectedCustom.kind}
        canPlay={canPlay} onUpgrade={onUpgrade} refresh={refresh}
      />}
      {!packLocked && !selectedCustom && article && film && <LessonFlow
        key={`${format}-${topic}-${level}`}
        api={api} article={article} film={film} format={format} canPlay={canPlay}
        onUpgrade={onUpgrade} refresh={refresh}
      />}
    </section>
  )
}

function articleFromLesson(item: AdminLesson): Article {
  const paragraphs = item.body.split(/\n+/).map(text => text.trim()).filter(Boolean)
  return {
    id: item.id, topic: 'mind', level: 0, title: item.title, source: item.source,
    coreClaim: paragraphs[0] || item.title,
    keyConditions: ['说出一个与内容有关的细节。'],
    keywords: [[...new Set((paragraphs[0] || item.title).split(/[，。；、\s]+/).filter(word => word.length > 1))], ['细节|条件|例子|原因|步骤|重点']],
    paragraphs: paragraphs.length ? paragraphs : [item.title],
  }
}

function videoFromLesson(item: AdminLesson): Video {
  const lesson = articleFromLesson(item)
  return item.kind === 'video'
    ? { ...lesson, durationSec: 90, videoUrl: item.videoUrl }
    : { ...lesson, durationSec: 90, scenes: [{ start: 0, end: 90, caption: item.body, drawing: 'notes', label: item.source }] }
}

function LessonFlow({ api, article, film, format, canPlay, onUpgrade, refresh }: {
  api: ApiClient
  article: Article
  film: Video
  format: 'article' | 'video'
  canPlay: boolean
  onUpgrade: () => void
  refresh: () => void
}) {
  const [stage, setStage] = useState<'prepare' | 'lesson' | 'recall' | 'result'>('prepare')
  const [breathingStyle, setBreathingStyle] = useState<'dot' | 'breath'>('dot')
  const [prepSeconds, setPrepSeconds] = useState(45)
  const [paragraph, setParagraph] = useState(0)
  const [paragraphMs, setParagraphMs] = useState<number[]>(Array(article.paragraphs.length).fill(0))
  const [currentSec, setCurrentSec] = useState(0)
  const [maxWatchedSec, setMaxWatchedSec] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [blurCount, setBlurCount] = useState(0)
  const [rewinds, setRewinds] = useState<Rewind[]>([])
  const [tip, setTip] = useState('')
  const [claimAnswer, setClaimAnswer] = useState('')
  const [conditionAnswer, setConditionAnswer] = useState('')
  const [activeField, setActiveField] = useState<0 | 1>(0)
  const [recallSeconds, setRecallSeconds] = useState(20)
  const [feedback, setFeedback] = useState<RecallFeedback>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [muted, setMuted] = useState(true)
  const [uploadedUrl, setUploadedUrl] = useState('')
  const [uploadName, setUploadName] = useState('')
  const [videoDuration, setVideoDuration] = useState(film.durationSec)
  const videoRef = useRef<HTMLVideoElement>(null)
  const playingRef = useRef(false)
  const durationRef = useRef(film.durationSec)
  const filmStartedAt = useRef(0)
  const filmBase = useRef(0)
  const lessonStartedAt = useRef(0)
  const paragraphStartedAt = useRef(0)
  const previousSecond = useRef(0)
  const objectUrl = useRef('')
  const recognition = useRef<Recorder | undefined>(undefined)
  const [recording, setRecording] = useState(false)
  const [voiceSupported, setVoiceSupported] = useState(false)
  const scenes = film.scenes ?? []
  const source = uploadedUrl || film.videoUrl
  const duration = source ? videoDuration : film.durationSec
  const sceneIndex = Math.min(scenes.length - 1, Math.floor(currentSec / Math.max(1, duration / Math.max(1, scenes.length))))
  const scene = scenes[Math.max(0, sceneIndex)]

  useEffect(() => {
    if (stage !== 'prepare') return
    const timer = window.setInterval(() => setPrepSeconds(value => Math.max(0, value - 1)), 1000)
    const finish = window.setTimeout(() => {
      window.clearInterval(timer)
      if (canPlay) startLesson()
    }, 45000)
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(finish)
    }
  }, [stage, breathingStyle, canPlay])
  useEffect(() => {
    if (stage !== 'lesson' || format !== 'video' || source || !playing) return
    filmStartedAt.current = performance.now()
    filmBase.current = currentSec
    playingRef.current = true
    const timer = window.setInterval(() => {
      const next = Math.min(durationRef.current, filmBase.current + (performance.now() - filmStartedAt.current) / 1000)
      setCurrentSec(next)
      updateDwell(next)
      setMaxWatchedSec(value => Math.max(value, next))
      if (next >= durationRef.current) {
        playingRef.current = false
        setPlaying(false)
        enterRecall()
      }
    }, 100)
    return () => { window.clearInterval(timer); playingRef.current = false }
  }, [stage, format, source, playing])
  useEffect(() => {
    if (stage !== 'lesson' || format !== 'video' || !source || !playing || !videoRef.current) return
    void videoRef.current.play().catch(() => setError('视频没能播放，请检查文件格式或重新选择文件。'))
  }, [stage, format, source, playing])
  useEffect(() => {
    if (stage !== 'lesson' || !playing) return
    const pause = () => {
      if (!playingRef.current) return
      playingRef.current = false
      setPlaying(false)
      videoRef.current?.pause()
      setBlurCount(value => value + 1)
    }
    const visibility = () => document.hidden && pause()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('blur', pause)
    return () => { document.removeEventListener('visibilitychange', visibility); window.removeEventListener('blur', pause) }
  }, [stage, playing])
  useEffect(() => {
    if (stage !== 'lesson' || format !== 'video' || source || !scene || muted || !playing || !('speechSynthesis' in window)) return
    const speech = new SpeechSynthesisUtterance(scene.caption)
    speech.lang = 'zh-CN'
    speech.rate = 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(speech)
    return () => window.speechSynthesis.cancel()
  }, [stage, format, source, sceneIndex, muted, playing])
  useEffect(() => () => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    window.speechSynthesis?.cancel()
    recognition.current?.stop()
  }, [])
  useEffect(() => {
    const browser = window as RecorderWindow
    setVoiceSupported(Boolean(browser.SpeechRecognition || browser.webkitSpeechRecognition))
  }, [])
  useEffect(() => {
    if (stage !== 'recall') return
    const timer = window.setInterval(() => setRecallSeconds(value => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [stage])

  function updateDwell(nextSec: number) {
    const delta = Math.max(0, nextSec - previousSecond.current)
    previousSecond.current = nextSec
    if (!delta) return
    const count = scenes.length || article.paragraphs.length
    const slot = Math.min(count - 1, Math.floor(nextSec / Math.max(1, durationRef.current / Math.max(1, count))))
    setParagraphMs(values => values.map((value, index) => index === slot ? value + delta * 1000 : value))
  }

  function startLesson() {
    if (!canPlay) { onUpgrade(); return }
    lessonStartedAt.current = Date.now()
    paragraphStartedAt.current = performance.now()
    previousSecond.current = 0
    setParagraphMs(Array(article.paragraphs.length).fill(0))
    setError('')
    durationRef.current = source ? videoDuration : film.durationSec
    setStage('lesson')
    if (format === 'video') {
      setPlaying(true)
      playingRef.current = true
    }
  }

  function nextParagraph() {
    const dwell = Math.max(0, Math.round(performance.now() - paragraphStartedAt.current))
    const next = paragraphMs.map((value, index) => index === paragraph ? value + dwell : value)
    setParagraphMs(next)
    if (paragraph >= article.paragraphs.length - 1) enterRecall(next)
    else {
      setParagraph(value => value + 1)
      paragraphStartedAt.current = performance.now()
    }
  }

  function enterRecall(values = paragraphMs) {
    if (format === 'article') setParagraphMs(values)
    if (format === 'video') {
      playingRef.current = false
      setPlaying(false)
      videoRef.current?.pause()
      window.speechSynthesis?.cancel()
    }
    setStage('recall')
    setRecallSeconds(20)
  }

  function seek(target: number) {
    const fromSec = currentSec
    const toSec = clampVideoSeek(target, maxWatchedSec)
    if (target > maxWatchedSec) setTip('还没看到的地方不能快进跳过，已经看过的部分可以随时往回拉着重听。')
    else if (maxWatchedSec - toSec > 0.05) setTip('')
    if (Math.abs(fromSec - toSec) > 0.05) setRewinds(events => [...events, { fromSec, toSec }])
    previousSecond.current = toSec
    setCurrentSec(toSec)
    filmBase.current = toSec
    filmStartedAt.current = performance.now()
    if (source && videoRef.current) videoRef.current.currentTime = toSec
  }

  function togglePlayback() {
    if (playing) {
      playingRef.current = false
      setPlaying(false)
      videoRef.current?.pause()
      window.speechSynthesis?.pause()
      filmBase.current = currentSec
      return
    }
    if (currentSec >= durationRef.current) seek(0)
    playingRef.current = true
    setPlaying(true)
    window.speechSynthesis?.resume()
  }

  function onTimeUpdate() {
    const video = videoRef.current
    if (!video) return
    const next = video.currentTime
    setCurrentSec(next)
    setMaxWatchedSec(value => Math.max(value, next))
    updateDwell(next)
    if (video.playbackRate !== 1) video.playbackRate = 1
  }

  function uploadVideo(file?: File) {
    if (!file) return
    if (!/\.(mp4|webm)$/i.test(file.name)) { setError('请选择 mp4 或 webm 视频文件。'); return }
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = URL.createObjectURL(file)
    videoRef.current?.pause()
    playingRef.current = false
    setPlaying(false)
    setUploadedUrl(objectUrl.current)
    setUploadName(file.name)
    setVideoDuration(0)
    setCurrentSec(0)
    setMaxWatchedSec(0)
    setRewinds([])
    setError('')
  }

  function startVoice() {
    const browser = window as RecorderWindow
    const Constructor = browser.SpeechRecognition || browser.webkitSpeechRecognition
    if (!Constructor) {
      setClaimAnswer(article.coreClaim)
      setConditionAnswer(article.keyConditions.join('；'))
      return
    }
    const recorder = new Constructor()
    recognition.current = recorder
    recorder.lang = 'zh-CN'
    recorder.onresult = event => {
      const text = event.results[0][0].transcript
      if (activeField === 0) setClaimAnswer(value => value + text)
      else setConditionAnswer(value => value + text)
    }
    recorder.onerror = () => setError('语音没听清，直接打字也可以。')
    recorder.onend = () => { recognition.current = undefined; setRecording(false) }
    recorder.start()
    setRecording(true)
  }

  async function submitRecall() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api.evaluateEnduranceRecall({
        ...article,
        answer: [claimAnswer, conditionAnswer].filter(Boolean).join('。'),
        paragraphMs,
        rewindCount: rewinds.length,
        blurCount,
      })
      const at = Date.now()
      const itemId = format === 'article' ? article.id : film.id
      await api.train(format, {
        id: crypto.randomUUID(), at, itemId, kind: format,
        seconds: Math.max(1, Math.round((at - lessonStartedAt.current) / 1000)),
        conditionScore: result.conditionScore, paragraphMs, rewinds, blurCount,
      })
      setFeedback(result)
      setStage('result')
      refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '复述没能记下来，请再试一次。')
    } finally {
      setBusy(false)
    }
  }

  const articleElapsed = stage === 'lesson' && format === 'article' ? Math.max(0, Math.floor((performance.now() - paragraphStartedAt.current) / 1000)) : 0
  const lessonElapsed = stage === 'lesson' ? Math.max(0, Math.floor((Date.now() - lessonStartedAt.current) / 1000)) : 0
  const maxPercent = Math.max(0, Math.min(100, maxWatchedSec / Math.max(1, duration) * 100))
  const currentPercent = Math.max(0, Math.min(maxPercent, currentSec / Math.max(1, duration) * 100))
  const progressStyle = { '--played': `${currentPercent}%`, '--watched': `${maxPercent}%` } as CSSProperties
  const reminderElapsed = format === 'article' ? lessonElapsed : Math.floor(currentSec)

  return (
    <div key={stage} className="v3-endurance-flow elastic-scale">
      {stage === 'prepare' && <div className="v3-prepare-panel">
        <div className="v3-prepare-copy">
          <Artwork id={0} training />
          <h3 className="v3-step-label">第一步 · 开始前先静心 45 秒</h3>
          <div className="v3-prepare-tabs" role="group" aria-label="静心方式">
            {(['dot', 'breath'] as const).map(style => (
              <button
                key={style}
                aria-pressed={breathingStyle === style}
                onClick={() => {
                  if (style === breathingStyle) return
                  setPrepSeconds(45)
                  setBreathingStyle(style)
                }}
              >
                {style === 'dot' ? '看着圆点' : '跟着呼吸'}
              </button>
            ))}
          </div>
          <p>{breathingStyle === 'dot' ? '看着圆心，走神了就把目光移回来。' : '跟着圆球的起伏，慢慢吸气、呼气。'}</p>
          {(!canPlay || prepSeconds <= 35) && (
            <button className="v3-secondary" onClick={startLesson}>
              {canPlay ? '心静下来了，直接开始' : '解锁下一段练习'}
            </button>
          )}
        </div>
        <div key={breathingStyle} className="v3-focus-practice elastic-scale">
          {breathingStyle === 'breath' ? <Breath seconds={45} /> : <>
            <div className="v3-focus-target" aria-hidden="true" />
            <strong className="v3-countdown">本轮剩余 {prepSeconds} 秒</strong>
          </>}
        </div>
      </div>}

      {stage === 'lesson' && <div className="v3-lesson-panel">
        {reminderElapsed >= 70 && durationFor(levelOf(article)) >= 90 && <p className="v3-gentle-reminder" role="status">现在手痒想按快进挺正常的，深呼吸一下，把眼前这一小段看完就过关了。</p>}
        <div className="v3-lesson-meta"><span>{format === 'article' ? '第二步 · 逐段点亮阅读' : '第二步 · 原速看科普'}</span><span>{format === 'article' ? `第 ${paragraph + 1} / ${article.paragraphs.length} 段` : `已看 ${Math.floor(currentSec)} / ${Math.floor(duration)} 秒`}</span></div>
        <h3>{format === 'article' ? article.title : film.title}</h3>
        {format === 'article' ? <div className="v3-article-reader" aria-live="polite">
          {article.paragraphs.map((text, index) => <p key={index} className={index < paragraph ? 'v3-read-paragraph' : index === paragraph ? 'v3-current-paragraph' : 'v3-unread-paragraph'}>{text}</p>)}
          <p className="v3-dwell-note">这一段停留 {articleElapsed} 秒</p>
          <button className="v3-primary" onClick={nextParagraph}>{paragraph === article.paragraphs.length - 1 ? '读完了，盖住文章' : '读完这段，下一段'}</button>
        </div> : <>
          {source ? <div className="v3-video-screen">
            <video
              ref={videoRef}
              src={source}
              playsInline
              controls={false}
              tabIndex={-1}
              disablePictureInPicture
              controlsList="nodownload noplaybackrate noremoteplayback"
              onContextMenu={event => event.preventDefault()}
              onLoadedMetadata={event => {
                const length = event.currentTarget.duration
                if (Number.isFinite(length)) { durationRef.current = length; setVideoDuration(length) }
                event.currentTarget.playbackRate = 1
              }}
              onTimeUpdate={onTimeUpdate}
              onPlay={() => { playingRef.current = true; setPlaying(true) }}
              onPause={() => { playingRef.current = false; setPlaying(false) }}
              onEnded={() => enterRecall()}
              onRateChange={event => { if (event.currentTarget.playbackRate !== 1) event.currentTarget.playbackRate = 1 }}
            />
            {uploadName && <span className="v3-upload-name">本地视频：{uploadName}</span>}
          </div> : <div className="v3-storyboard">
            <SceneArt drawing={scene?.drawing ?? 'brain'} pulse={sceneIndex} />
            <p className="v3-caption" aria-live="polite">{scene?.caption}</p>
            <p className="v3-scene-label">{scene?.label}</p>
          </div>}
          <div className="v3-video-controls">
            <button className="v3-icon-button" aria-label={playing ? '暂停' : '播放'} title={playing ? '暂停' : '播放'} onClick={togglePlayback}>{playing ? <Pause /> : <Play />}</button>
            {!source && <button className="v3-icon-button" aria-label={muted ? '打开旁白' : '关闭旁白'} title={muted ? '打开旁白' : '关闭旁白'} onClick={() => setMuted(value => !value)}>{muted ? <VolumeX /> : <Volume2 />}</button>}
            <label className="v3-video-scrub" aria-label="原速视频进度">
              <input
                type="range" min="0" max={duration || 1} step="0.1" value={currentSec}
                style={progressStyle}
                onChange={event => seek(Number(event.target.value))}
              />
            </label>
            <span className="v3-video-time">{Math.floor(currentSec)} / {Math.floor(duration)} 秒</span>
          </div>
          <p className="v3-video-tip">已看过的部分可以拖动回看，没看过的部分不能快进。</p>
          {tip && <p className="v3-inline-tip" role="status">{tip}</p>}
          <label className="v3-upload-control">添加设备上的 mp4 / webm
            <input type="file" accept="video/mp4,video/webm,.mp4,.webm" onChange={event => uploadVideo(event.target.files?.[0])} />
          </label>
        </>}
      </div>}

      {stage === 'recall' && <div className="v3-recall-panel">
        <p className="v3-step-label">第三步 · 看完盖住问两句</p>
        <div className="v3-recall-time">还剩 {recallSeconds} 秒</div>
        <label>这段内容最主要的结论是什么？
          <textarea rows={3} value={claimAnswer} onFocus={() => setActiveField(0)} onChange={event => setClaimAnswer(event.target.value)} />
        </label>
        <label>里面提到了什么前提条件、时间范围或例外情况？
          <textarea rows={3} value={conditionAnswer} onFocus={() => setActiveField(1)} onChange={event => setConditionAnswer(event.target.value)} />
        </label>
        <button className="v3-secondary" onPointerDown={event => { if (voiceSupported) { event.preventDefault(); startVoice() } }} onPointerUp={() => recognition.current?.stop()} onKeyDown={event => { if (event.key === 'Enter' && voiceSupported) startVoice() }} onKeyUp={event => { if (event.key === 'Enter') recognition.current?.stop() }} onClick={() => { if (!voiceSupported) startVoice(); else if (recording) recognition.current?.stop() }}>
          {voiceSupported ? <><Mic size={18} />{recording ? '松开结束录音' : '按住说话 / 语音输入'}</> : <><Mic size={18} />语音输入演示：填入一段口述</>}
        </button>
        <button className="v3-primary" disabled={busy || (!claimAnswer.trim() && !conditionAnswer.trim())} onClick={submitRecall}>{busy ? '正在整理复述…' : '提交复述'}</button>
        {error && <p className="v3-inline-error" role="alert">{error}</p>}
      </div>}

      {stage === 'result' && feedback && <div className="v3-recall-result" role="status">
        <p className="v3-bean-award"><Check size={24} /> +45 专注能量豆</p>
        <p>{feedback.caught_well}</p>
        <p><strong>条件与例外：</strong>{feedback.missed_condition}</p>
        <p><strong>下次留意：</strong>{feedback.next_cue}</p>
        <button className="v3-secondary" onClick={() => {
          setStage('prepare')
          setPrepSeconds(45)
          setParagraph(0)
          setCurrentSec(0)
          setMaxWatchedSec(0)
          setRewinds([])
          setBlurCount(0)
          setTip('')
          setFeedback(undefined)
          setClaimAnswer('')
          setConditionAnswer('')
        }}>再练一段</button>
      </div>}
      {error && stage !== 'recall' && <p className="v3-inline-error" role="alert">{error}</p>}
    </div>
  )
}

function levelOf(article: Article) {
  return article.level
}
