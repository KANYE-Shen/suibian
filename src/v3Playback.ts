type SpeechEvents = {
  onStart: () => void
  onEnd: () => void
  onFallback: () => void
}

// 部分手机能创建朗读对象，但不会真正开口。以开始事件为准，超时后不再接收迟到的回调。
export function speakChinese(text: string, events: SpeechEvents) {
  let active = true
  let started = false
  let queued = false
  let timer: number | undefined
  const synth = window.speechSynthesis

  function stop() {
    if (!active) return
    active = false
    window.clearTimeout(timer)
    if (queued) {
      try {
        synth.cancel()
      } catch {
        // 部分内置浏览器无法取消朗读，仍需继续播放字幕。
      }
    }
  }

  function fallback() {
    if (!active) return
    stop()
    events.onFallback()
  }

  try {
    const voices = synth?.getVoices().filter((voice) => /^zh(?:[-_]|$)/i.test(voice.lang))
    const voice = voices?.find((voice) => /^zh[-_]CN/i.test(voice.lang)) ?? voices?.[0]
    if (!voice || !window.SpeechSynthesisUtterance) {
      fallback()
      return stop
    }
    const speech = new SpeechSynthesisUtterance(text)
    speech.voice = voice
    speech.lang = 'zh-CN'
    speech.rate = 1
    speech.onstart = () => {
      if (!active) return
      started = true
      window.clearTimeout(timer)
      events.onStart()
    }
    speech.onend = () => {
      if (!active) return
      if (!started) return fallback()
      active = false
      events.onEnd()
    }
    speech.onerror = fallback
    timer = window.setTimeout(() => {
      if (!started) fallback()
    }, 1800)
    queued = true
    synth.speak(speech)
  } catch {
    fallback()
  }
  return stop
}

export function captionLines(text: string) {
  // 先按句号分句，长句在逗号处分开，不把前一行留在屏幕上。
  return (
    text
      .match(/[^。！？]+[。！？]?/g)
      ?.flatMap((sentence) =>
        sentence.length > 18 ? (sentence.match(/[^，]+，?/g) ?? [sentence]) : [sentence],
      ) ?? [text]
  )
}
