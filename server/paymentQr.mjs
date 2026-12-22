// 微信扫码地址很短。固定使用第 5 版、L 级、字节模式，在本机画码，不把收款地址交给外部网站。
function codewords(url) {
  const bytes = Buffer.from(url)
  if (bytes.length > 106) throw new Error('收款地址太长，请重新下单。')
  const data = [0x40 | (bytes.length >> 4), (bytes.length & 15) << 4]
  for (const byte of bytes) {
    data[data.length - 1] |= byte >> 4
    data.push((byte & 15) << 4)
  }
  for (let i = 0; data.length < 108; i++) data.push(i % 2 ? 0x11 : 0xec)

  // 单个数据块，末尾附 26 个纠错字节。
  function multiply(a, b) {
    let result = 0
    while (b) {
      if (b & 1) result ^= a
      a = (a << 1) ^ (a & 128 ? 0x11d : 0)
      b >>= 1
    }
    return result
  }
  let generator = [1]
  let root = 1
  for (let i = 0; i < 26; i++) {
    generator = [...generator, 0].map((n, j) => n ^ multiply(generator[j - 1] ?? 0, root))
    root = multiply(root, 2)
  }
  const parity = Array(26).fill(0)
  for (const byte of data) {
    const lead = byte ^ parity.shift()
    parity.push(0)
    for (let i = 0; i < 26; i++) parity[i] ^= multiply(lead, generator[i + 1])
  }
  return [...data, ...parity]
}

export function paymentQr(url) {
  const size = 37
  const rows = Array.from({ length: size }, () => Array(size).fill(null))
  function mark(x, y, value) {
    if (x >= 0 && y >= 0 && x < size && y < size) rows[y][x] = value
  }
  for (let i = 0; i < size; i++) {
    mark(i, 6, i % 2 === 0)
    mark(6, i, i % 2 === 0)
  }
  for (const [x, y, radius] of [[3, 3, 4], [33, 3, 4], [3, 33, 4], [30, 30, 2]]) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        mark(x + dx, y + dy, radius === 2 ? d !== 1 : d !== 2 && d !== 4)
      }
    }
  }

  // 两份格式信息，使用第 0 种掩码。
  for (let i = 0; i < 15; i++) {
    const bit = Boolean(0x77c4 & (1 << i))
    if (i < 8) mark(8, i < 6 ? i : i + 1, bit)
    else mark(i === 8 ? 7 : 14 - i, 8, bit)
    if (i < 8) mark(size - 1 - i, 8, bit)
    else mark(8, size - 15 + i, bit)
  }
  mark(8, size - 8, true)
  const bytes = codewords(url)
  let offset = 0
  let up = true
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--
    for (let i = 0; i < size; i++) {
      const y = up ? size - 1 - i : i
      for (const x of [right, right - 1]) {
        if (rows[y][x] !== null) continue
        const bit = (bytes[offset >> 3] >> (7 - (offset % 8))) & 1
        mark(x, y, Boolean(bit) !== ((x + y) % 2 === 0))
        offset++
      }
    }
    up = !up
  }
  let path = ''
  rows.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) path += 'M' + x + ' ' + y + 'h1v1h-1z'
  }))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 45 45" width="270" height="270" shape-rendering="crispEdges"><rect x="-4" y="-4" width="45" height="45" fill="white"/><path d="${path}"/></svg>`
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
}
