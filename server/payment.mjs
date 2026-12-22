import {
  createDecipheriv, createHash, randomBytes, sign, timingSafeEqual, verify,
} from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { paymentQr } from './paymentQr.mjs'

const payjsGateway = 'https://payjs.cn/api/native'
const xunhuGateway = 'https://api.xunhupay.com/payment/do.html'
const nonce = () => randomBytes(16).toString('hex')
const seconds = () => String(Math.floor(Date.now() / 1000))

export function getPaymentStatus(env = process.env) {
  const has = (...keys) => keys.every(key => Boolean(env[key]?.trim()))
  const merchant = has('WECHAT_APPID', 'WECHAT_MCHID', 'WECHAT_SERIAL_NO',
    'WECHAT_PRIVATE_KEY_PATH', 'WECHAT_APIV3_KEY', 'WECHAT_NOTIFY_URL')
  const platform = has('WECHAT_PLATFORM_PUBLIC_KEY_PATH', 'WECHAT_PLATFORM_SERIAL_NO')
  const wechat = merchant && platform && Buffer.byteLength(env.WECHAT_APIV3_KEY) === 32
  const xunhupay = has('XUNHUPAY_APPID', 'XUNHUPAY_APPSECRET', 'PAY_NOTIFY_URL')
  const payjs = has('PAYJS_MCHID', 'PAYJS_KEY', 'PAY_NOTIFY_URL')
  const provider = env.PAY_PROVIDER || (xunhupay ? 'xunhupay' : payjs ? 'payjs' : wechat ? 'wechat_official' : 'mock')
  const aggregator = provider === 'xunhupay' ? xunhupay : provider === 'payjs' && payjs
  const mock = env.ALLOW_MOCK_PAY !== 'false' && provider === 'mock'
  return {
    wechat_official: {
      configured: wechat,
      note: wechat ? '已填写商户和验签资料' : merchant && !platform ? '还需微信支付公钥和公钥编号' : '请检查商户资料和密钥长度',
    },
    aggregator: {
      provider: ['xunhupay', 'payjs', 'mock'].includes(provider) ? provider : 'unknown',
      configured: aggregator,
      xunhupay, payjs,
      note: aggregator ? (provider === 'payjs' ? '已选择 PayJS' : '已选择虎皮椒') : '请检查收款平台、商户资料和通知地址',
    },
    mock,
  }
}

function unavailable(status) {
  if (status.mock) return { mode: 'mock', message: '这是模拟收银台，确认后不会扣款。' }
  throw new Error('这个支付通道尚未配置好，请换一个通道或联系管理员。')
}

function merchantSignature(text, key) {
  return sign('RSA-SHA256', Buffer.from(text), key).toString('base64')
}

export async function buildWechatV3AuthHeader(method, urlPath, bodyStr, env = process.env) {
  const timestamp = seconds()
  const random = nonce()
  const key = await readFile(env.WECHAT_PRIVATE_KEY_PATH)
  const signature = merchantSignature([method.toUpperCase(), urlPath, timestamp, random, bodyStr, ''].join('\n'), key)
  return 'WECHATPAY2-SHA256-RSA2048 ' + [
    `mchid="${env.WECHAT_MCHID}"`, `nonce_str="${random}"`, `timestamp="${timestamp}"`,
    `serial_no="${env.WECHAT_SERIAL_NO}"`, `signature="${signature}"`,
  ].join(',')
}

export function decryptWechatV3Resource(ciphertext, nonce, associatedData, apiV3Key) {
  const bytes = Buffer.from(ciphertext, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(apiV3Key), Buffer.from(nonce))
  decipher.setAAD(Buffer.from(associatedData ?? ''))
  decipher.setAuthTag(bytes.subarray(-16))
  const content = Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()])
  return JSON.parse(content.toString('utf8'))
}

async function verifyWechatMessage(headers, raw, env) {
  const field = key => headers.get ? headers.get('wechatpay-' + key) : headers['wechatpay-' + key]
  const timestamp = field('timestamp')
  const random = field('nonce')
  const signature = field('signature')
  if (!random || !signature || !/^\d+$/.test(timestamp) ||
      Math.abs(Number(seconds()) - Number(timestamp)) > 300 ||
      !env.WECHAT_PLATFORM_SERIAL_NO || field('serial') !== env.WECHAT_PLATFORM_SERIAL_NO) return false
  const key = await readFile(env.WECHAT_PLATFORM_PUBLIC_KEY_PATH)
  const text = [timestamp, random, raw, ''].join('\n')
  return verify('RSA-SHA256', Buffer.from(text), key, Buffer.from(signature, 'base64'))
}

export async function verifyWechatWebhook(headers, raw, env) {
  if (!await verifyWechatMessage(headers, raw, env)) return null
  const event = JSON.parse(raw)
  const resource = event.resource
  if (event.event_type !== 'TRANSACTION.SUCCESS' || resource?.algorithm !== 'AEAD_AES_256_GCM') return null
  const data = decryptWechatV3Resource(
    resource.ciphertext, resource.nonce, resource.associated_data, env.WECHAT_APIV3_KEY,
  )
  if (data.appid !== env.WECHAT_APPID || data.mchid !== env.WECHAT_MCHID ||
      data.trade_state !== 'SUCCESS' || data.amount?.currency !== 'CNY') return null
  return { id: data.out_trade_no, amount: data.amount.total, transaction: data.transaction_id, channel: 'wechat_official' }
}

export async function createWechatOrder(order, env = process.env, request = fetch) {
  const status = getPaymentStatus(env)
  if (!status.wechat_official.configured) return unavailable(status)
  const jsapi = ['jsapi', 'miniapp'].includes(order.tradeType)
  if (jsapi && !order.openid) throw new Error('请先在微信里登录。')
  const path = '/v3/pay/transactions/' + (jsapi ? 'jsapi' : 'native')
  const body = JSON.stringify({
    appid: env.WECHAT_APPID, mchid: env.WECHAT_MCHID, description: order.description,
    out_trade_no: order.id, notify_url: env.WECHAT_NOTIFY_URL,
    amount: { total: order.amountCents, currency: 'CNY' },
    time_expire: order.expiresAt ? new Date(order.expiresAt).toISOString() : undefined,
    payer: jsapi ? { openid: order.openid } : undefined,
  })
  const response = await request('https://api.mch.weixin.qq.com' + path, {
    method: 'POST', body, signal: AbortSignal.timeout(10000), redirect: 'error',
    headers: {
      Accept: 'application/json', 'Content-Type': 'application/json',
      Authorization: await buildWechatV3AuthHeader('POST', path, body, env),
      'Wechatpay-Serial': env.WECHAT_PLATFORM_SERIAL_NO,
    },
  })
  const raw = await response.text()
  if (!response.ok || !await verifyWechatMessage(response.headers, raw, env)) {
    throw new Error('微信下单失败，请检查商户和公钥配置。')
  }
  const result = JSON.parse(raw)
  if (!jsapi && result.code_url?.startsWith('weixin://')) {
    return { mode: 'live', codeUrl: result.code_url, qrImage: paymentQr(result.code_url) }
  }
  if (!jsapi || !result.prepay_id) throw new Error('微信没有返回付款信息。')
  const appId = env.WECHAT_APPID
  const timeStamp = seconds()
  const nonceStr = nonce()
  const packageValue = 'prepay_id=' + result.prepay_id
  const key = await readFile(env.WECHAT_PRIVATE_KEY_PATH)
  const paySign = merchantSignature([appId, timeStamp, nonceStr, packageValue, ''].join('\n'), key)
  return { mode: 'live', jsapi: { appId, timeStamp, nonceStr, package: packageValue, signType: 'RSA', paySign } }
}

function canonical(params, excluded) {
  return Object.keys(params).filter(key =>
    key !== excluded && params[key] != null && params[key] !== '',
  ).sort().map(key => key + '=' + params[key]).join('&')
}

function md5(value) {
  return createHash('md5').update(value, 'utf8').digest('hex')
}

function sameSignature(value, expected) {
  return typeof value === 'string' && /^[0-9a-f]{32}$/i.test(value) &&
    timingSafeEqual(Buffer.from(value, 'hex'), Buffer.from(expected, 'hex'))
}

export function signXunhupay(params, appSecret) {
  return md5(canonical(params, 'hash') + appSecret)
}

export function verifyXunhupayWebhook(params, appSecret) {
  return Boolean(appSecret) && sameSignature(params.hash, signXunhupay(params, appSecret))
}

export function signPayjs(params, key) {
  return md5(canonical(params, 'sign') + '&key=' + key).toUpperCase()
}

export function verifyPayjsWebhook(params, key) {
  return Boolean(key) && sameSignature(params.sign, signPayjs(params, key))
}

export function verifyAggregatorWebhook(params, env) {
  if (Object.values(params).some(v => !['number', 'string'].includes(typeof v))) return null
  if (params.hash && params.appid === env.XUNHUPAY_APPID && params.status === 'OD' &&
      verifyXunhupayWebhook(params, env.XUNHUPAY_APPSECRET) && /^\d+(\.\d{1,2})?$/.test(params.total_fee)) {
    return {
      channel: 'xunhupay', id: params.trade_order_id, transaction: params.open_order_id ?? params.transaction_id,
      amount: Math.round(Number(params.total_fee) * 100),
    }
  }
  if (params.sign && params.mchid === env.PAYJS_MCHID && String(params.return_code) === '1' &&
      verifyPayjsWebhook(params, env.PAYJS_KEY) && /^\d+$/.test(params.total_fee)) {
    return {
      channel: 'payjs', id: params.out_trade_no, transaction: params.transaction_id ?? params.payjs_order_id,
      amount: Number(params.total_fee),
    }
  }
  return null
}

export async function createAggregatorOrder(order, env = process.env, request = fetch) {
  const status = getPaymentStatus(env)
  if (!status.aggregator.configured) return unavailable(status)
  const isPayjs = status.aggregator.provider === 'payjs'
  const url = isPayjs ? payjsGateway : env.XUNHUPAY_GATEWAY || xunhuGateway
  if (new URL(url).protocol !== 'https:') throw new Error('请给收款平台填写安全的网址。')
  const params = isPayjs ? {
    mchid: env.PAYJS_MCHID, out_trade_no: order.id, total_fee: order.amountCents,
    body: order.description, notify_url: env.PAY_NOTIFY_URL,
  } : {
    version: '1.1', appid: env.XUNHUPAY_APPID, trade_order_id: order.id, time: seconds(),
    total_fee: (order.amountCents / 100).toFixed(2), title: order.description,
    notify_url: env.PAY_NOTIFY_URL, nonce_str: nonce(),
    plugins: 'suibian',
  }
  if (isPayjs) params.sign = signPayjs(params, env.PAYJS_KEY)
  else params.hash = signXunhupay(params, env.XUNHUPAY_APPSECRET)
  const response = await request(url, {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error('收款平台没有接收订单。')
  const result = await response.json()
  const valid = isPayjs
    ? String(result.return_code) === '1' && verifyPayjsWebhook(result, env.PAYJS_KEY)
    : String(result.errcode) === '0' && verifyXunhupayWebhook(result, env.XUNHUPAY_APPSECRET)
  if (!valid) throw new Error('收款平台返回的订单信息不对，请检查商户配置。')
  const cashier = { mode: 'live' }
  const details = result.data ?? result
  const qr = isPayjs ? details.qrcode : details.url_qrcode
  if (qr?.startsWith('https://')) cashier.qrImage = qr
  if (!isPayjs && details.url?.startsWith('https://')) cashier.payUrl = details.url
  if (!cashier.qrImage && details.code_url?.startsWith('weixin://')) cashier.qrImage = paymentQr(details.code_url)
  if (!cashier.qrImage && !cashier.payUrl) throw new Error('没有收到可用的付款码或收银台地址。')
  return cashier
}
