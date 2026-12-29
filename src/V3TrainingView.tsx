import type { ApiClient } from './apiClient.ts'
import { activePass } from './commerce.ts'
import { EnduranceRehab } from './EnduranceRehab.tsx'
import { MiniGames } from './MiniGames.tsx'
import { WeeklyChart } from './WeeklyChart.tsx'
import { Heading } from './ui.tsx'
import { Annotate } from './v3MotionUI.tsx'

const trainingStyles = `
  html main.wrap.v3-page.v3-training-home {
    width: min(1080px, calc(100% - 48px));
    margin: 0 auto;
    gap: clamp(32px, 4vw, 48px);
  }

  main.v3-training-home > .v3-training-section {
    width: 100%;
    padding: 0;
    box-shadow: none;
    gap: 20px;
  }

  .v3-training-home > .v3-training-heading {
    gap: 24px;
    padding: 0;
  }

  .v3-training-heading .annotate-group .annotate {
    min-width: 148px;
    text-align: center;
  }

  .v3-training-home .page-title {
    font-size: clamp(23px, 3vw, 34px);
  }

  .v3-training-home .v3-endurance-flow,
  .v3-training-home .v3-training-section .v3-round {
    width: 100%;
    max-width: none;
  }

  .v3-training-home :is(.v3-prepare-panel, .v3-lesson-panel, .v3-recall-panel,
    .v3-recall-result, .v3-round) {
    width: 100%;
    box-shadow: var(--raised);
  }

  .v3-training-home :is(.v3-format-tabs, .v3-prepare-tabs, .v3-topic-row, .v3-level-tabs) button {
    box-shadow: var(--near);
  }

  @media (max-width: 760px) {
    main.v3-training-home .v3-training-section .v3-topic-row {
      display: flex;
      flex-wrap: wrap;
    }

    .v3-training-home .v3-topic-row button {
      flex: 1 1 118px;
    }

    .v3-training-home :is(.v3-topic-row, .v3-format-tabs, .v3-level-tabs) button {
      padding: 9px 6px;
      font-size: 13px;
    }
  }
`

export function V3TrainingView({ api, sync, upgrade, onShop, now }: {
  api: ApiClient
  sync: () => void
  upgrade: () => void
  onShop: () => void
  now: number
}) {
  const { account, adminConfig } = api
  const member = Boolean(activePass(account, now))
  const used = (kind: 'game' | 'article') => {
    const matches = (row: { kind: string }) => kind === 'game'
      ? row.kind === 'game'
      : row.kind === 'article' || row.kind === 'video'
    return account.study?.some(matches) || account.logs.some(matches)
  }

  return (
    <main className="wrap v3-page v3-training-home">
      <style>{trainingStyles}</style>
      <header className="v3-training-heading">
        <Heading>每日小训练与原速复健</Heading>
        <Annotate note="先练反应 · 再练耐心">每天 10 分钟</Annotate>
      </header>
      <MiniGames
        api={api}
        weakestGroups={account.assessments[0]?.weakestGroups ?? []}
        canPlay={api.betaFree || member || !used('game')}
        onUpgrade={upgrade}
        refresh={sync}
        gameSettings={adminConfig.games}
      />
      <EnduranceRehab
        api={api}
        account={account}
        canPlay={api.betaFree || member || !used('article')}
        onUpgrade={upgrade}
        onShop={onShop}
        refresh={sync}
        customLessons={adminConfig.lessons}
      />
      <WeeklyChart account={account} api={api} />
    </main>
  )
}
