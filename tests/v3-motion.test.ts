import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceBalls, createBalls, radius, arenaSize } from '../src/v3Motion.ts'

test('两球正面相撞时交换速度，碰到墙后反向', () => {
  const balls = [
    { x: 100, y: 100, vx: 80, vy: 0 },
    { x: 100 + 2 * radius + 1, y: 100, vx: -50, vy: 0 },
  ]
  advanceBalls(balls, 20)
  assert.equal(balls[0].vx, -50)
  assert.equal(balls[1].vx, 80)
  advanceBalls(balls, 2400)
  assert.equal(balls[0].vx, 50)
  assert.equal(balls[1].vx, -80)
})

test('每轮 8 个球，掉帧也不重叠、不出界，碰撞前后总动能一致', () => {
  let seed = 11
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let round = 0; round < 60; round++) {
    const balls = createBalls(random)
    assert.equal(balls.length, 8)
    const energy = () => balls.reduce((n, b) => n + b.vx ** 2 + b.vy ** 2, 0)
    const initial = energy()
    for (let ms = 0; ms < 2500; ) {
      for (const [i, a] of balls.entries()) {
        assert.ok(a.x >= radius && a.x <= arenaSize - radius)
        assert.ok(a.y >= radius && a.y <= arenaSize - radius)
        for (const b of balls.slice(i + 1)) {
          assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 2 * radius - 0.001)
        }
      }
      const frame = random() < 0.05 ? 95 : 1000 / 60
      advanceBalls(balls, frame)
      ms += frame
    }
    assert.ok(Math.abs(energy() - initial) < 0.00001)
  }
})
