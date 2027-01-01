import { execFileSync } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function run(cmd, args) {
  execFileSync(cmd, args, { stdio: 'inherit' })
}

function capture(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8' }).trim()
}

const node = process.execPath
let tscBin
try {
  tscBin = require.resolve('typescript/bin/tsc')
} catch {
  console.error('[ERROR] node_modules is not installed in this checkout. Run "npm ci" before "npm run verify".')
  process.exit(1)
}

console.log('=== [1/4] Typecheck & Build (syncing server/v3Rules.mjs + index.html) ===')
run(node, [tscBin, '--noEmit'])
run(node, ['./build.mjs'])

console.log('=== [2/4] Audit timeout budget, compliance redlines & secret hygiene ===')
for (const file of ['.env.example', 'server/v3Server.mjs']) {
  const text = readFileSync(file, 'utf8')
  const envMatch = text.match(/OPENAI_TIMEOUT_MS=(\d+)/)
  if (envMatch && Number(envMatch[1]) < 30000) {
    throw new Error(`${file}: OPENAI_TIMEOUT_MS=${envMatch[1]} is below 30000ms budget for real gpt-6.3-astra weekly reports`)
  }
  const codeMatch = text.match(/provider\('OPENAI',\s*'OpenAI',\s*'[^']+',\s*'gpt-6\.3-astra',\s*(\d+)/)
  if (codeMatch && Number(codeMatch[1]) < 30000) {
    throw new Error(`${file}: default OpenAI timeout ${codeMatch[1]}ms is below 30000ms budget`)
  }
  if (/sk-proj-[A-Za-z0-9_-]{20,}/.test(text)) {
    throw new Error(`${file}: live OpenAI project key detected`)
  }
}

for (const srcFile of globSync('src/**/*.{ts,tsx}')) {
  const srcText = readFileSync(srcFile, 'utf8')
  if (srcText.includes('一刻专注')) {
    throw new Error(`${srcFile}: legacy brand '一刻专注' detected (must be '随便 Lab')`)
  }
}

const trackedEnv = capture('git', ['ls-files', '.env', '.env.local', '.env.production'])
if (trackedEnv) {
  throw new Error(`Secret env file tracked by git: ${trackedEnv}`)
}

console.log('=== [3/4] Run full test suite ===')
const testFiles = globSync('tests/*.test.ts').sort()
if (testFiles.length === 0) {
  throw new Error('Zero test files discovered under tests/*.test.ts')
}
run(node, ['--test', ...testFiles])

console.log('=== [4/4] Check tracked build artifacts match current source ===')
if (process.env.CI === 'true') {
  run('git', ['diff', '--exit-code', '--', 'index.html', 'server/v3Rules.mjs'])
} else {
  const artifactStatus = capture('git', ['status', '--porcelain', '--', 'index.html', 'server/v3Rules.mjs'])
  if (artifactStatus) {
    console.log('[NOTE] Rebuilt artifacts updated in working tree — stage them with your source changes:\n' + artifactStatus)
  }
}
console.log('=== Preflight verification passed ===')
