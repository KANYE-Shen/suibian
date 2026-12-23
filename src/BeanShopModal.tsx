import { Fragment, useState } from 'react'
import { ArrowRight, CalendarCheck, Gift, ShoppingBag, Sparkles } from 'lucide-react'
import { localDay, shop, streak, type Item } from './commerce.ts'
import type { ApiClient } from './apiClient.ts'
import { AnimatedPresenceSheet } from './v3MotionUI.tsx'

const categories: { title?: string; note: string; items: Item[] }[] = [
  { note: '断签时自动保护昨天', items: ['protection'] },
  { note: '今天多测一回，不开会员也能用', items: ['retest'] },
  { title: '专题干货包', note: '随时打开阅读专题干货', items: ['exam', 'afternoon'] },
  { title: '护眼皮肤', note: '马上换上，也可随时换回', items: ['sage', 'apricot'] },
]

const weekdays = ['日', '一', '二', '三', '四', '五', '六']

export function BeanShopModal({ api, close, sync }: {
  api: ApiClient
  close: () => void
  sync: () => void
}) {
  const [, update] = useState(0)
  const [error, setError] = useState('')
  const user = api.account
  const today = Date.now()
  const signed = user.logs.some(log => log.kind === 'checkIn' && localDay(log.at) === localDay(today))
  const checked = new Set(user.logs
    .filter(log => log.kind === 'checkIn' || log.kind === 'protected')
    .map(log => localDay(log.at)))

  async function checkIn() {
    try {
      await api.checkIn()
      update(n => n + 1)
      sync()
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '签到没成功，请再试一次。')
    }
  }

  async function buy(item: Item) {
    try {
      await api.buy(item)
      update(n => n + 1)
      sync()
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '兑换没成功，请再试一次。')
    }
  }

  return (
    <AnimatedPresenceSheet open onClose={close} label="专注能量豆兑换屋" className="v3-bean-modal">
      <header>
        <div><span><Sparkles />专注能量豆</span></div>
        <h2 aria-live="polite" className={signed ? 'elastic-scale' : undefined}>你有 {user.beans} 豆</h2>
      </header>
      <div className="v3-signin">
        <div>
          <CalendarCheck />
          <p>
            <b>{streak(user, today)} 天连续打卡</b>
            <br />每天签到 +80 豆，连续 3 天 +60 豆，连续 7 天 +150 豆
          </p>
        </div>
        <ol>
          {Array.from({ length: 7 }, (_, i) => {
            const date = new Date(today)
            date.setDate(date.getDate() - 6 + i)
            const day = localDay(date.getTime())
            const weekday = '周' + weekdays[date.getDay()]
            return (
              <li key={day} data-done={checked.has(day)} data-today={i === 6} title={weekday}>
                <small>{weekday}</small>{date.getDate()}
              </li>
            )
          })}
        </ol>
        <button className="v3-primary" disabled={signed} onClick={checkIn}>
          {signed ? '今天已签到' : '今天签到，领 80 豆'}
        </button>
      </div>
      <h3><ShoppingBag />能量豆兑换屋</h3>
      <ul>
        {categories.map(({ title, note, items }) => (
          <li key={items[0]} className="border-trace" style={{ boxShadow: 'var(--near)' }}>
            {title && (
              <div style={{ gridColumn: '1 / -1' }}>
                <b>{title}</b>
                <small>{note}</small>
              </div>
            )}
            {items.map(id => {
              const item = shop[id]
              return (
                <Fragment key={id}>
                  <div>
                    {title ? <span>{item.name}</span> : <b>{item.name}</b>}
                    <small>{item.price} 豆</small>
                    {!title && <small>{note}</small>}
                  </div>
                  <button disabled={user.beans < item.price} onClick={() => buy(id)}>
                    {id === 'sage' || id === 'apricot' ? <Gift /> : <ArrowRight />}
                    兑换
                  </button>
                </Fragment>
              )
            })}
          </li>
        ))}
      </ul>
      <p className="v3-cost-note">
        每日训练里，完成一局小训练 +30 豆，看完干货并复述 +45 豆。豆子只换店里的物品。
      </p>
      {error && <p className="v3-error" role="alert">{error}</p>}
    </AnimatedPresenceSheet>
  )
}
