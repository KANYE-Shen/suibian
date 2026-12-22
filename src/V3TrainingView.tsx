import type { ApiClient } from './apiClient.ts'
import { activePass, type Account, type Activity } from './commerce.ts'
import { EnduranceRehab } from './EnduranceRehab.tsx'
import { MiniGames } from './MiniGames.tsx'
import { WeeklyChart } from './WeeklyChart.tsx'

export function V3TrainingView({ api, refresh, upgrade, onShop, now }: {
  api: ApiClient
  refresh: () => void
  upgrade: () => void
  onShop: () => void
  now: number
}) {
  const account: Account = api.account
  const adminConfig = api.adminConfig
  const member = Boolean(activePass(account, now))
  const used = (kind: Activity) => (account.study ?? []).some(row =>
    kind === 'game' ? row.kind === 'game' : row.kind === 'article' || row.kind === 'video') ||
    account.logs.some(row => kind === 'game' ? row.kind === 'game' : row.kind === 'article' || row.kind === 'video')
  return <main className="v3 v3-training-home">
    <header className="v3-training-heading"><span>日常训练</span><h1>把一小段内容看完，再试着接着做</h1></header>
    <EnduranceRehab api={api} account={account} canPlay={member || !used('article')} onUpgrade={upgrade} onShop={onShop} refresh={refresh} customLessons={adminConfig.lessons} />
    <MiniGames api={api} weakestGroups={account.assessments[0]?.weakestGroups ?? []}
      canPlay={member || !used('game')} onUpgrade={upgrade} refresh={refresh} gameSettings={adminConfig.games} />
    <WeeklyChart account={account} api={api} />
  </main>
}
