export const arenaSize = 300
export const radius = 14
const margin = radius + 7
const diameter = 2 * radius

interface Ball {
  x: number
  y: number
  vx: number
  vy: number
}

export function createBalls(random = Math.random): Ball[] {
  // 在九宫格里留出一个空位。每个起点都有些变化，也给外圈留足空间。
  const empty = Math.floor(random() * 9)
  return Array.from({ length: 8 }, (_, i) => {
    const cell = i < empty ? i : i + 1
    const angle = random() * 2 * Math.PI
    const speed = 68 + random() * 22
    return {
      x: 32 + (cell % 3) * 100 + random() * 36,
      y: 32 + Math.floor(cell / 3) * 100 + random() * 36,
      vx: speed * Math.cos(angle),
      vy: speed * Math.sin(angle),
    }
  })
}

function bounce(a: Ball, b: Ball) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const distance = Math.hypot(dx, dy)
  if (distance >= diameter) return false

  const nx = dx / distance
  const ny = dy / distance
  const offset = (diameter - distance) / 2 + 0.001
  a.x -= nx * offset
  a.y -= ny * offset
  b.x += nx * offset
  b.y += ny * offset

  // 两球质量相同，只交换相向的那部分速度，保留沿切线的运动。
  const approaching = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny
  if (approaching > 0) {
    a.vx -= approaching * nx
    a.vy -= approaching * ny
    b.vx += approaching * nx
    b.vy += approaching * ny
  }
  return true
}

function contain(ball: Ball) {
  const max = arenaSize - margin
  if (ball.x < margin || ball.x > max) {
    ball.vx = (ball.x < margin ? 1 : -1) * Math.abs(ball.vx)
    ball.x = Math.max(margin, Math.min(ball.x, max))
  }
  if (ball.y < margin || ball.y > max) {
    ball.vy = (ball.y < margin ? 1 : -1) * Math.abs(ball.vy)
    ball.y = Math.max(margin, Math.min(ball.y, max))
  }
}

// 速度以像素/秒计。把慢帧分成小步，避免穿过另一颗球；只更新当前题的坐标。
export function advanceBalls(balls: Ball[], elapsedMs: number) {
  const count = Math.ceil(elapsedMs / 8)
  const dt = elapsedMs / 1000 / count
  for (let step = 0; step < count; step++) {
    for (const ball of balls) {
      ball.x += ball.vx * dt
      ball.y += ball.vy * dt
      contain(ball)
    }
    // 贴墙或三球相遇时，刚分开的球可能又被邻球挤回去。
    for (let pass = 0; pass < 16; pass++) {
      let collision = false
      for (let i = 0; i < balls.length; i++) {
        for (let j = i + 1; j < balls.length; j++) {
          if (bounce(balls[i], balls[j])) collision = true
        }
      }
      if (!collision) break
      balls.forEach(contain)
    }
  }
}
