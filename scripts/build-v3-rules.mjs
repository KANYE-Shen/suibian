import { build } from 'esbuild'

// 服务器直接用随项目提供的普通脚本，不要求运行环境能读 TypeScript。
await build({
  stdin: {
    contents: `
      export {
        activePass, betaQuotaUsedToday, isBetaReportUnlocked, completeAssessment, createAccount, dayMs, finishTraining, mergeGuest,
        payDemoOrder, plans, quotePlan, redeem, reportTier, signIn,
      } from './src/commerce.ts'
      export { defaultLinks, grantMembership, grantBeans, addAudit, createInvites, unlockBetaSession } from './src/v3AdminData.ts'
      export { games, evaluateRecall, reviewWeek, trainingWeek } from './src/v3Training.ts'
      export { summarizeSession } from './src/v3Scoring.ts'
      export { titles, groups } from './src/v3Tasks.ts'
      export { generateGroundedAiReport } from './src/v3Analysis.ts'
    `,
    resolveDir: process.cwd(),
  },
  outfile: 'server/v3Rules.mjs',
  banner: { js: '// 由 scripts/build-v3-rules.mjs 从前端规则生成。请修改对应的源文件。' },
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  charset: 'utf8',
  external: ['../server/prompts.mjs'],
})
