import { useState, type JSX } from 'react'
import { ArrowUpRight, BookOpen, CalendarCheck, Coins } from 'lucide-react'
import { localDay } from './commerce.ts'
import { enabledScienceLinks, recordScienceClick, saveAdminConfig } from './v3AdminData.ts'
import { safeLink, type ApiClient } from './apiClient.ts'

const shelfStyles = `
  .v3-science-grid > a:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }
`

export interface HomepageProps {
  api: ApiClient
  refresh: () => void
  openShop: () => void
}

function ScienceShelf({ api }: { api: ApiClient }) {
  const [config, setConfig] = useState(() => api.adminConfig)

  function opened(id: string) {
    if (api.mode === 'live') {
      void api.recordScienceClick(id)
      return
    }
    const next = recordScienceClick(config, id)
    saveAdminConfig(next)
    setConfig(next)
  }

  return (
    <section className="v3-science-shelf" aria-labelledby="v3-science-title">
      <header>
        <div>
          <span>有来源的短读</span>
          <h2 id="v3-science-title">专注科学精选</h2>
        </div>
        <BookOpen aria-hidden="true" />
      </header>
      <div className="v3-science-grid">
        {enabledScienceLinks(config).map(item => {
          let href: string
          try {
            href = safeLink(item.url)
          } catch {
            return null
          }
          return (
            <a
              key={item.id}
              className="hover-lift border-trace"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => opened(item.id)}
            >
              <small>{item.source}</small>
              <strong>{item.title}</strong>
              <span>{item.takeaway}</span>
              <i><ArrowUpRight aria-hidden="true" />打开原文</i>
            </a>
          )
        })}
      </div>
    </section>
  )
}

function CheckInStrip({ api, refresh, openShop }: HomepageProps) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const today = localDay(Date.now())
  const signed = api.account.logs.some(log => log.kind === 'checkIn' && localDay(log.at) === today)

  async function checkIn() {
    setPending(true)
    try {
      await api.checkIn()
      setError('')
      refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '签到没成功，请再试一次。')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="v3-checkin-strip">
      <div className={signed ? 'elastic-scale' : undefined} role="status">
        <Coins aria-hidden="true" />
        <span>
          <b>{api.account.beans} 颗能量豆</b>
          <small>{signed ? '今天已签到' : '签到可领 80 颗，训练豆也在这里累积'}</small>
        </span>
      </div>
      <button className="v3-secondary" disabled={signed || pending} onClick={checkIn}>
        <CalendarCheck aria-hidden="true" />
        {signed ? '已签到' : pending ? '签到中…' : '签到领豆'}
      </button>
      <button className="v3-link" onClick={openShop}>打开兑换屋</button>
      {error && <small role="alert">{error}</small>}
    </section>
  )
}

export function V3CheckInStrip(props: HomepageProps): JSX.Element {
  return <CheckInStrip {...props} />
}

export function V3ScienceShelf({ api }: { api: ApiClient }): JSX.Element {
  return (
    <>
      <style>{shelfStyles}</style>
      <ScienceShelf api={api} />
    </>
  )
}

export function V3HomepageSections(props: HomepageProps): JSX.Element {
  return (
    <div className="v3-home-sections">
      <V3CheckInStrip {...props} />
      <V3ScienceShelf api={props.api} />
    </div>
  )
}
