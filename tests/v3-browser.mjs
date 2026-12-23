// 运行 npm run build 后执行 node tests/v3-browser.mjs。只在浏览器测试中控制抽题和时间。
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { groups, titles } from '../src/v3Tasks.ts'

const browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
page.setDefaultTimeout(2500)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const folder = 'test-results/v3'
await mkdir(folder, { recursive: true })
const snap = (name) => page.screenshot({ path: folder + '/' + name + '.png', fullPage: true })
const find = (text) => page.getByText(text, { exact: true }).first()
const see = (text) => find(text).waitFor({ state: 'visible' })
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const press = (key) => page.keyboard.press(key)
const run = (ms) => page.clock.runFor(ms)
const content = () => page.locator('main.v3').innerText()
const stage = (id) => page.locator('main.v3[data-task="' + id + '"]')
const direct = '跳过试做，直接正式开始'
const practice = '先试做几题（推荐）'
const start = '开始抽题并测试'
const url = pathToFileURL('index.html').href
const checkWidth = async () => {
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    await content(),
  )
}

async function draw(ids) {
  const values = ids.map((id, i) => {
    const options = groups[i].ids
    assert.ok(options.includes(id))
    return (options.indexOf(id) + 0.5) / options.length
  })
  await button(start).evaluate((el, values) => {
    const random = Math.random
    Math.random = () => values.shift() ?? random()
    try {
      el.click()
    } finally {
      Math.random = random
    }
  }, values)
  await stage(ids[0]).waitFor()
}

async function formal(id) {
  await stage(id).waitFor()
  await see(titles[id])
  await checkWidth()
  await click(direct)
}

async function repeatKey(key, n) {
  for (let i = 0; i < n; i++) await press(key)
}

async function standalone() {
  await page.goto(url + '?mode=miniapp')
  const guide = page.locator('.v3-help-sheet')
  const begin = button('我知道了，开始体验')
  if (await page.evaluate(() => localStorage.getItem('suibian.v3.guideSeen') !== '1')) {
    await begin.waitFor({ state: 'visible' })
  }
  if (await begin.isVisible()) {
    await see('新朋友上手指南 · 四步找回专注定力')
    assert.equal(await guide.locator('.v3-guide-steps > li').count(), 4)
    await begin.click()
    await run(350)
    await guide.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => localStorage.getItem('suibian.v3.guideSeen')), '1')
  }
  await see('六项日常注意力小测试')
  await checkWidth()
  await snap('intro-mobile')
  await page.getByLabel('睡得挺足').check()
  await page.getByLabel('每天 1 小时内').check()
  await page.getByLabel('偶尔开 1.25–1.5x').check()
  await page.getByRole('checkbox').check()
  await draw(['sart', 'flanker', 'mot', 'two_back', 'switch', 'listening'])
  await snap('instructions')
  await formal('sart')
  for (let i = 0; i < 36; i++) {
    if (!i) {
      await run(499)
      assert.match(await content(), /\d{2}/)
      await run(1)
      await page.locator('.v3-mask').waitFor()
      await click('不含 3 · 按')
      await run(749)
      await page.locator('.v3-mask').waitFor()
      await run(1)
    } else {
      await press('Space')
      await run(1250)
    }
  }
  await stage('flanker').waitFor()
  await click(practice)
  for (let i = 0; i < 4; i++) {
    const middle = await page.locator('.v3-arrows > span').nth(2).innerText()
    await press(middle === '←' ? 'ArrowLeft' : 'ArrowRight')
    await see('对啦')
    await run(1600)
  }
  await click('正式开始')
  await run(12000)
  await repeatKey('ArrowRight', 28)
  await formal('mot')
  await checkWidth()
  const balls = page.locator('.v3-mot g')
  assert.equal(await balls.count(), 8)
  const positions = () => balls.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('transform')))
  const initial = await positions()
  await run(1000)
  await see('盯住刚才那几个球…')
  await run(500)
  assert.notDeepEqual(await positions(), initial)
  await run(2000)
  await see('这个球刚才最开始带圈吗？')
  const frozen = await positions()
  await run(1200)
  assert.deepEqual(await positions(), frozen)
  await snap('balls')
  await press('ArrowLeft')
  await click('画面看久了不舒服？跳过此项')
  await formal('two_back')
  for (const block of [1, 2]) {
    await see('第 ' + block + ' 组')
    await run(1600)
    await click('记住了，下一个')
    await repeatKey('ArrowRight', 8)
  }
  await formal('switch')
  await repeatKey('ArrowLeft', 23)
  await formal('reading')
  for (let i = 0; i < 2; i++) {
    await run(2000)
    await click('我读完了，收起正文答题')
    assert.doesNotMatch(await content(), /林晓/)
    await press('ArrowRight')
  }
  await repeatKey('ArrowLeft', 2)
  await see('免费基础结果')
  const text = await content()
  assert.match(text, /误按了 12 次/)
  assert.match(text, /已跳过/)
  await checkWidth()
  await snap('results')
  await click('再测一轮')
  await see(start)
}

try {
  const time = new Date('2026-01-01T00:00:00Z')
  await page.clock.install({ time })
  await page.clock.pauseAt(new Date(+time + 10000))
  await standalone()
  assert.deepEqual(errors, [])
  console.log('六项独立测试完成')
} finally {
  await browser.close()
}
