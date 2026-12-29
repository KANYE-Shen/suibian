import { useEffect, useState } from 'react'
import type { ApiClient } from './apiClient.ts'
import { download } from './ui.tsx'

const titles = { privacy: '隐私政策', terms: '用户协议', disclaimer: '免责声明' }
type Page = keyof typeof titles

export function currentLegalPage() {
  const value = new URLSearchParams(location.search).get('legal')
  return value === 'privacy' || value === 'terms' || value === 'disclaimer' ? value : null
}

function pageUrl(page?: Page) {
  const url = new URL(location.href)
  if (page) url.searchParams.set('legal', page)
  else url.searchParams.delete('legal')
  url.hash = ''
  return url.href
}

export function LegalLinks({ consent = false }: { consent?: boolean }) {
  const link = (page: Page) => (
    <a href={pageUrl(page)}>{consent ? '《' + titles[page] + '》' : titles[page]}</a>
  )
  if (consent) return (
    <p className="v3-consent">注册或登录即代表已阅读{link('terms')}{link('privacy')}与{link('disclaimer')}</p>
  )
  return (
    <div className="v3-legal-links" role="navigation" aria-label="网站政策与协议">
      {link('privacy')} · {link('terms')} · {link('disclaimer')}
    </div>
  )
}

function PrivacyActions({ api, connected }: { api: ApiClient; connected: boolean }) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [cleared, setCleared] = useState(false)
  const loggedIn = connected && api.mode === 'live' && !api.account.id.startsWith('guest_')

  async function act(action: 'clear' | 'delete' | 'logout') {
    if (action === 'clear' && !confirm('清除随便 Lab 在本机保存的全部记录并退出登录？未同步的记录无法恢复，服务器账号不会被删除。')) return
    if (action === 'delete' && !confirm('向开发者提交当前账号的删除申请？核实归属后，账号和记录将被永久删除。')) return
    setBusy(true)
    try {
      if (action === 'clear') {
        await api.clearLocalRecords()
        setCleared(true)
        setMessage('已清除本机记录。返回随便 Lab 时将开始新的访客体验。')
      } else if (action === 'delete') {
        await api.requestDeletion()
        setMessage('已提交删除申请。开发者核实账号归属后，将在 7 个工作日内完成清除。')
      } else {
        await api.logout()
        setMessage('已退出登录。')
      }
    } catch {
      setMessage(action === 'clear' ? '未能完成全部清除，请在浏览器设置中清除此网站的数据和 Cookie。' : '操作未完成，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <h2>管理我的记录</h2>
      <p>一键清除本机浏览记录会退出登录，并移除本站保存在此浏览器中的记录和偏好。请先导出需要保留的数据。</p>
      <div className="v3-privacy-actions">
        {connected && !cleared && <button disabled={busy} onClick={() => download(api.account, '随便 Lab-个人记录')}>导出我的记录</button>}
        {loggedIn && !cleared && <>
          <button disabled={busy} onClick={() => act('logout')}>退出登录</button>
          <button disabled={busy} onClick={() => act('delete')}>申请删除账号</button>
        </>}
        <button disabled={busy || cleared || api.mode === 'loading'} onClick={() => act('clear')}>清除本机全部缓存记录</button>
      </div>
      <p role="status">{message}</p>
    </section>
  )
}

function Privacy() {
  return <>
    <p>随便 Lab（suibian.fun）由国内个人开发者独立开发与维护，目前处于免费内测阶段。</p>
    <section>
      <h2>我们收集哪些信息</h2>
      <p><strong>免注册体验。</strong>首次访问时，浏览器本地存储（localStorage）和会话 Cookie 会保存随机访客编号，如 guest_xxx。我们记录题目作答、毫秒级用时、失焦次数和日常训练打卡进度。在线体验时，访客记录会同步至服务器，方便下次继续或绑定账号。</p>
      <p>您无需注册即可体验。我们不收集真实姓名、手机号、身份证号、通讯录或精确地理位置。</p>
      <p><strong>主动注册。</strong>使用密码注册时，服务器保存您填写的用户名（昵称），并用随机盐值和 scrypt 单向哈希保存密码摘要，不保存明文密码。选择微信快捷登录时，服务器会保存微信提供的用户标识，用来识别账号。您可以自愿填写睡眠情况、短视频时长、倍速习惯，以及分享长图上的年龄段、身份角色和 MBTI。</p>
      <p><strong>访问来源与安全。</strong>为统计访问渠道，服务器记录来源标签，如 ?from=xhs、?from=douyin、?from=share。为防止批量注册和高频请求，注册、登录或生成报告时，服务器可临时校验客户端 IP 地址。注册限流使用最近 24 小时的记录。</p>
    </section>
    <section>
      <h2>数据存在哪里，哪些内容会交给模型</h2>
      <p>服务器数据存放在中国境内的腾讯云上海节点，数据文件设有访问权限。</p>
      <p>使用 AI 详细报告、原速复述点评或每周小结时，服务器通过加密连接将生成建议所需的脱敏数据发送至大语言模型接口，不附带账号名、密码或设备 IP。</p>
      <p>详细报告使用当轮题目统计、作答时长和选填习惯；复述点评还需要材料要点和您提交的复述文字；每周小结使用最近七天的练习统计。请勿在复述中填写个人身份信息。</p>
    </section>
    <section>
      <h2>如何查询、导出和删除</h2>
      <p>您可在结果页查看测试记录，或在本页底部导出当前记录。未绑定账号的本机数据可用下方按钮清除，也可在浏览器设置中清除本站数据、缓存和 Cookie。清除本机记录不会删除服务器上的数据。</p>
      <p>登录后，您可在本页退出登录或申请删除账号。也可通过小红书或抖音官方账号「随便研究所」私信发送用户名申请删除，请勿发送密码。开发者核实账号归属后，将在 7 个工作日内从服务器和滚动备份中清除账号及相关记录。</p>
    </section>
    <section>
      <h2>未成年人保护</h2>
      <p>本站面向成年人日常学习和办公中的注意力习惯练习。未满 18 周岁，请在监护人知情、阅读本政策并同意后，在其指导下使用。未满 14 周岁请勿自行注册账号。</p>
    </section>
  </>
}

function Terms() {
  return <>
    <section>
      <h2>免费内测提供什么</h2>
      <p>随便 Lab 提供日常注意力小测试、每日换新小训练，以及 1.0x 原速阅读和观看练习。个人备案免费内测期间，全站功能免费体验，不接入现金充值或付费交易。</p>
      <p>AI 详细报告可用每日免费额度或官方免费发放的内测邀请码解锁。禁止倒卖或有偿转让邀请码。</p>
    </section>
    <section>
      <h2>合理使用</h2>
      <p>禁止使用爬虫、脚本或自动化工具批量注册、撞库、高频调用大模型报告接口，或干扰服务器正常运行。触发安全限流或出现异常刷量时，相关会话可能被临时拦截或封禁。</p>
    </section>
    <section>
      <h2>内容与知识产权</h2>
      <p>网站的软件代码、视觉插画、题库编排和科普改编文本受著作权保护。您可以自由保存和分享自己的测试长图。未经许可，不得整站镜像或将网站内容用于商业售卖。</p>
    </section>
    <section>
      <h2>服务调整与暂停</h2>
      <p>内测期间，个人开发者可能根据服务器负载和体验反馈调整每日免费额度、更新练习内容，或临时停机维护。</p>
    </section>
    <section>
      <h2>未成年人使用</h2>
      <p>未成年人须在监护人同意和引导下使用，请合理控制每次看屏幕的时间。</p>
    </section>
  </>
}

function Disclaimer() {
  return <>
    <section>
      <h2>一次测试能说明什么</h2>
      <p>随便 Lab 的测试题目、分项命中率、反应毫秒数和风格标签，<strong>仅描述您当次在当前设备（触屏或键盘）、网络和周围环境下的网页操作表现</strong>，供您回顾日常学习、阅读和工作习惯。</p>
    </section>
    <section>
      <h2>使用结果时请留意</h2>
      <p>本站是个人日常注意力习惯练习工具，<strong>不提供任何健康筛查、生理或心理状态鉴定，也不承诺任何改善效果。</strong></p>
      <p>睡眠质量、屏幕尺寸、触控延迟和环境打断都可能影响结果。请勿把一次表现当成个人能力的固定结论。如果持续感到身心不适或受睡眠问题困扰，请及时前往正规专业机构咨询。</p>
    </section>
    <section>
      <h2>AI 生成内容仅供参考</h2>
      <p>AI 详细原因分析、7 天练习安排、原速复述点评和每周小结由大语言模型根据相应练习记录生成。模型不可用时，本站会根据本地规则提供建议。内容可能存在理解偏差，也可能不适合您的处境，请结合实际独立判断和取舍。</p>
    </section>
  </>
}

export function V3LegalPage({ page, api, connected }: { page: Page; api: ApiClient; connected: boolean }) {
  useEffect(() => {
    document.title = titles[page] + ' · 随便 Lab'
  }, [page])
  const back = <a className="v3-legal-back" href={pageUrl()}>← 返回随便 Lab</a>
  return (
    <main className="v3-legal">
      {back}
      <article>
        <h1>{titles[page]}</h1>
        {page === 'privacy' && <><Privacy /><PrivacyActions api={api} connected={connected} /></>}
        {page === 'terms' && <Terms />}
        {page === 'disclaimer' && <Disclaimer />}
      </article>
      {back}
    </main>
  )
}
