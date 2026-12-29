// 由 scripts/build-v3-rules.mjs 从前端规则生成。请修改对应的源文件。

// src/commerce.ts
var dayMs = 864e5;
var plans = {
  single: { name: "单次 AI 测试分析", days: 0, cents: 300 },
  weekly: { name: "AI 分析 + 一周训练计划", days: 7, cents: 690 },
  quarterly: { name: "季卡", days: 90, cents: 3990 },
  yearly: { name: "年卡", days: 365, cents: 6900 }
};
var shop = {
  protection: { name: "断签保护卡", price: 200 },
  retest: { name: "同日额外重测券", price: 150 },
  exam: { name: "考公审题防漏条件特辑", price: 240 },
  afternoon: { name: "防下午犯困饮食特辑", price: 240 },
  sage: { name: "松林晨雾", price: 180 },
  apricot: { name: "暖杏书页", price: 180 }
};
function newId(prefix) {
  return prefix + "_" + (crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-"));
}
function createAccount(id = newId("guest"), name) {
  return {
    id,
    name,
    assessments: [],
    betaUnlocks: [],
    orders: [],
    logs: [],
    study: [],
    beans: 0,
    retestTickets: 0,
    protectionCards: 0,
    packs: [],
    skins: [],
    theme: "cream",
    mergedGuests: []
  };
}
function mergeGuest(user, guest) {
  if (!guest.id.startsWith("guest_") || user.mergedGuests.includes(guest.id)) return user;
  function combine(a, b) {
    return [...new Map([...b, ...a].map((row) => [row.id, row])).values()];
  }
  const unlocks = /* @__PURE__ */ new Map();
  for (const row of [...user.betaUnlocks ?? [], ...guest.betaUnlocks ?? []]) {
    const previous = unlocks.get(row.sessionId);
    if (!previous || row.unlockedAt < previous.unlockedAt) unlocks.set(row.sessionId, row);
  }
  return {
    ...user,
    betaUnlocks: [...unlocks.values()].sort((a, b) => a.unlockedAt - b.unlockedAt),
    assessments: combine(user.assessments, guest.assessments).sort((a, b) => b.completedAt - a.completedAt),
    orders: combine(user.orders, guest.orders).sort((a, b) => a.paidAt - b.paidAt),
    logs: combine(user.logs, guest.logs).sort((a, b) => a.at - b.at),
    study: combine(user.study ?? [], guest.study ?? []).sort((a, b) => a.at - b.at),
    beans: user.beans + guest.beans,
    protectionCards: user.protectionCards + guest.protectionCards,
    retestTickets: user.retestTickets + guest.retestTickets,
    packs: [.../* @__PURE__ */ new Set([...user.packs, ...guest.packs])],
    skins: [.../* @__PURE__ */ new Set([...user.skins, ...guest.skins])],
    theme: guest.theme === "cream" ? user.theme : guest.theme,
    profile: user.profile ?? guest.profile,
    mergedGuests: [...user.mergedGuests, guest.id]
  };
}
function activePass(user, now = Date.now()) {
  return user.orders.filter((o) => o.planId !== "single" && o.paidAt <= now && (o.expiresAt ?? 0) > now).sort((a, b) => plans[b.planId].days - plans[a.planId].days)[0];
}
function singleFor(user, sessionId, now) {
  return user.orders.find((o) => o.planId === "single" && o.sessionId === sessionId && o.paidAt <= now);
}
function reportTier(user, sessionId, now = Date.now()) {
  return activePass(user, now)?.planId ?? (singleFor(user, sessionId, now) ? "single" : "free");
}
function quotePlan(user, planId, sessionId, weeklyPriceCents = plans.weekly.cents, now = Date.now(), prices) {
  const configured = planId === "single" ? prices?.singleCents : planId === "weekly" ? weeklyPriceCents : planId === "quarterly" ? prices?.quarterCents : prices?.yearCents;
  const priceCents = configured ?? plans[planId].cents;
  const single = singleFor(user, sessionId, now);
  const pass = activePass(user, now);
  let from;
  let credit = 0;
  if (planId === "weekly" && single && now - single.paidAt < 72 * 36e5) {
    from = single;
    credit = single.paidCents;
  }
  if ((planId === "quarterly" || planId === "yearly") && pass?.planId === "weekly") {
    from = pass;
    const prior = user.orders.find((o) => o.id === pass.upgradeFromOrderId);
    credit = pass.paidCents + (prior?.paidCents ?? 0);
  }
  if (from && user.orders.some((o) => o.upgradeFromOrderId === from?.id)) {
    from = void 0;
    credit = 0;
  }
  return { priceCents, amountCents: priceCents - credit, upgradeFromOrderId: from?.id };
}
function payDemoOrder(user, planId, sessionId, weeklyPriceCents, now = Date.now(), provider = "wechat_official", id = newId("order"), prices) {
  if (user.orders.some((o) => o.id === id)) return user;
  const pass = activePass(user, now);
  if (pass && !(pass.planId === "weekly" && ["quarterly", "yearly"].includes(planId))) {
    throw new Error("你的会员卡还在有效期内。");
  }
  if (planId === "single" && (!sessionId || singleFor(user, sessionId, now))) {
    throw new Error("请先查看这次报告的解锁状态。");
  }
  const quote = quotePlan(user, planId, sessionId, weeklyPriceCents, now, prices);
  const days = plans[planId].days;
  const order = {
    id,
    planId,
    sessionId,
    provider,
    paidCents: quote.amountCents,
    paidAt: now,
    expiresAt: days ? now + days * dayMs : void 0,
    upgradeFromOrderId: quote.upgradeFromOrderId
  };
  return { ...user, orders: [...user.orders, order] };
}
function localDay(at) {
  const d = new Date(at);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / dayMs;
}
function isBetaReportUnlocked(user, sessionId, now = Date.now()) {
  return Boolean(user.betaUnlocks?.some((row) => row.sessionId === sessionId)) || reportTier(user, sessionId, now) !== "free";
}
function betaQuotaUsedToday(user, now = Date.now()) {
  const today = localDay(now);
  return (user.betaUnlocks ?? []).filter((row) => row.method === "quota" && localDay(row.unlockedAt) === today).length;
}
function log(user, kind, beans, at, item) {
  return {
    ...user,
    beans: user.beans + beans,
    logs: [...user.logs, { id: newId("log"), kind, beans, at, item }]
  };
}
function dailyAccess(user, now = Date.now()) {
  if (activePass(user, now)) return "pass";
  if (!user.assessments.some((s) => localDay(s.completedAt) === localDay(now))) return "free";
  return user.retestTickets ? "ticket" : "blocked";
}
function completeAssessment(user, session) {
  if (user.assessments.some((s) => s.id === session.id)) return user;
  const access = dailyAccess(user, session.completedAt);
  if (access === "blocked") throw new Error("今天已测过一次，再测需要一张重测券。");
  const next = { ...user, assessments: [session, ...user.assessments] };
  if (access !== "ticket") return next;
  next.retestTickets--;
  return log(next, "retest", 0, session.completedAt);
}
function signedDays(user) {
  return new Set(user.logs.filter((l) => l.kind === "checkIn" || l.kind === "protected").map((l) => localDay(l.at)));
}
function streak(user, at = Date.now()) {
  const days = signedDays(user);
  let last = localDay(at);
  if (!days.has(last)) last--;
  let count = 0;
  while (days.has(last - count)) count++;
  return count;
}
function signIn(user, at = Date.now()) {
  const today = localDay(at);
  const days = signedDays(user);
  if (days.has(today)) return user;
  let next = user;
  if (!days.has(today - 1) && days.has(today - 2) && user.protectionCards > 0) {
    const yesterday = new Date(at);
    yesterday.setDate(yesterday.getDate() - 1);
    next = log({ ...user, protectionCards: user.protectionCards - 1 }, "protected", 0, +yesterday);
  }
  const n = (streak(next, at) + 1) % 7;
  return log(next, "checkIn", 80 + (n === 3 ? 60 : n === 0 ? 150 : 0), at);
}
function finishTraining(user, kind, at = Date.now(), row) {
  if (row) {
    const study = user.study ?? [];
    if (study.some((entry) => entry.id === row.id)) return user;
    if (row.kind !== kind || row.at !== at) throw new Error("练习记录和本次内容不一致。");
    return log({ ...user, study: [...study, row] }, kind, kind === "game" ? 30 : 45, at);
  }
  if (user.logs.some((l) => l.kind === kind && localDay(l.at) === localDay(at))) return user;
  return log(user, kind, kind === "game" ? 30 : 50, at);
}
function redeem(user, item, at = Date.now()) {
  if (!Object.hasOwn(shop, item)) throw new Error("能量豆只能兑换屋里的物品。");
  const { price } = shop[item];
  if (user.beans < price) throw new Error("能量豆不够，先去签到或做个小练习吧。");
  const next = log(user, "redeem", -price, at, item);
  switch (item) {
    case "protection":
      next.protectionCards++;
      break;
    case "retest":
      next.retestTickets++;
      break;
    case "exam":
    case "afternoon":
      if (user.packs.includes(item)) throw new Error("这个专题已经有了。");
      next.packs = [...user.packs, item];
      break;
    case "sage":
    case "apricot":
      if (user.skins.includes(item)) throw new Error("这个皮肤已经有了。");
      next.skins = [...user.skins, item];
      next.theme = item;
      break;
  }
  return next;
}

// src/v3Tasks.ts
var titles = {
  sart: "含 3 不按",
  pvt: "等灯亮",
  flanker: "只看中间",
  stroop: "字色冲突",
  posner: "提示会出错",
  search: "寻找字母 T",
  mot: "跟住小球",
  two_back: "往前数两格",
  visual_wm: "瞬间辨变化",
  corsi: "按顺序回点",
  switch: "看提示换规则",
  pm_task: "忙中记事",
  unravel: "接着做哪步",
  reading: "读完再回答",
  listening: "听完能用吗"
};
var groups = [
  { name: "盯住信号与管住手", ids: ["sart", "pvt"] },
  { name: "抗干扰防带偏", ids: ["flanker", "stroop", "posner"] },
  { name: "找细节与盯移动目标", ids: ["search", "mot"] },
  { name: "临时记东西与记顺序", ids: ["two_back", "visual_wm", "corsi"] },
  { name: "换规则与被打断接回", ids: ["switch", "pm_task", "unravel"] },
  { name: "看完听完抓条件", ids: ["reading", "listening"] }
];
var words = "鲸鱼、雨衣、书包、袋鼠、雨伞、台灯、水杯、兔子、海马、雨伞、手套、斑马、眼镜、海豚、雨鞋、骆驼、雨伞、刺猬、花瓶、企鹅、杯盖、雨伞、燕子、钥匙".split(
  "、"
);
var animals = "鲸鱼 袋鼠 兔子 海马 斑马 海豚 骆驼 刺猬 企鹅 燕子 山羊".split(" ");

// src/v3Training.ts
function matches(answer, source, terms) {
  const clean = (s) => s.replace(/[\s，。、“”！：；,.]/g, "").toLowerCase();
  const text = clean(answer);
  return text.includes(clean(source)) || terms.every((group) => group.split("|").some((word) => text.includes(clean(word))));
}
function evaluateRecall(input) {
  const { answer, coreClaim, keyConditions, keywords, paragraphMs, rewindCount, blurCount } = input;
  const main = matches(answer, coreClaim, keywords[0]);
  const missing = keyConditions.filter((line, i) => !matches(answer, line, keywords[i + 1]));
  const dwell = paragraphMs.filter((value) => value > 0);
  const shortest = Math.min(...dwell);
  const quick = dwell.length > 0 && shortest < 5e3 ? `第 ${paragraphMs.indexOf(shortest) + 1} 段只停了 ${(shortest / 1e3).toFixed(1)} 秒，下次可以在这里多停一会儿。` : "";
  const observation = rewindCount ? `刚才回看了 ${rewindCount} 次，${missing.length ? "下次可以专门听听转折后面那句。" : "这一步很管用。"}` : quick || (blurCount ? `中途切出暂停了 ${blurCount} 次，回来先接上前一句就好。` : "");
  return {
    caught_well: main ? "你抓住了主线：" + coreClaim : "可以把主线再说清楚一点：" + coreClaim,
    missed_condition: (missing.length ? "还差这个条件：" + missing.join("还有，") : "条件也说到了：" + keyConditions.join("")) + observation,
    next_cue: missing.length ? "下次碰到“但”“前提是”“几点后”或“除外”，停一下，把后半句也带上。" : "下次也这样，先用一句话说结论，再说它在什么时候才成立。",
    conditionScore: Math.round(100 * (1 - missing.length / keyConditions.length))
  };
}
function game(id, name, hint, ...indices) {
  return { id, name, hint, groups: indices.map((i) => groups[i].name) };
}
var games = [
  game("urgent", "插队急件", "回完消息，接着做哪一步？", 4),
  game("lanes", "双线来回切", "窗口一换，判断规则也跟着换。", 4, 1),
  game("bell", "手里忙着还记着事", "给词语分类，别忘了刚才的约定。", 4, 3),
  game("last", "只记最后两个", "消息一条条来，只留住最后两条。", 3, 4),
  game("grid", "重排方格找数", "数字换了位置，照样挨个找。", 2),
  game("breath", "数呼吸 1 到 9", "发现走神了，就从一再来。", 0),
  game("stop", "看提示该停就停", "改看形状还是填充？见到停就忍住。", 0, 1),
  game("notice", "45 秒短通知盖住问答", "记下截止时间，再试试特殊情况。", 5),
  game("proof", "密集错字排雷", "逐行对照，揪出差了一笔的字。", 2, 1, 5),
  game("stars", "星星找搭子", "只找紧挨在星星右边的圆点。", 0, 2)
];
function mean(values) {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}
function formatTime(seconds) {
  const s = Math.floor(seconds);
  return s < 60 ? s + " 秒" : Math.floor(s / 60) + " 分" + (s % 60 ? s % 60 + " 秒" : "");
}
function trainingWeek(user, now = Date.now()) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now);
    date.setDate(date.getDate() + i - 6);
    const day = localDay(+date);
    const rows = (user.study ?? []).filter((r) => localDay(r.at) === day);
    const reading = rows.filter((r) => r.kind !== "game");
    const accuracy = (entries) => {
      const total = entries.reduce((n, r) => n + (r.total ?? 0), 0);
      return total ? Math.round(100 * entries.reduce((n, r) => n + (r.hits ?? 0), 0) / total) : null;
    };
    const speed = (mode) => mean(rows.flatMap((r) => r.reactions?.[mode] ?? []));
    return {
      day,
      streak: streak(user, +date),
      rounds: rows.length,
      seconds: reading.length ? Math.round(reading.reduce((n, r) => n + r.seconds, 0)) : null,
      condition: mean(reading.flatMap((r) => r.conditionScore === void 0 ? [] : [r.conditionScore])),
      accuracy: accuracy(rows.filter((r) => r.kind === "game")),
      interruption: accuracy(rows.filter((r) => ["urgent", "lanes", "bell", "last"].includes(r.itemId))),
      touch: speed("touch"),
      keyboard: speed("keyboard"),
      late: rows.some((r) => {
        const at = new Date(r.at);
        return at.getHours() === 23 && at.getMinutes() >= 30;
      }),
      rushed: rows.some((r) => r.paragraphMs?.some((ms) => ms > 0 && ms < 5e3) || r.details?.early)
    };
  });
}
function reviewWeek(days) {
  const active = days.filter((d) => d.rounds);
  if (!active.length) return {
    highlight: "这七天还没有完成的练习。",
    next_tweak: "先选一篇 90 秒短文，看完试着说出一个例外。"
  };
  const seconds = active.reduce((n, d) => n + (d.seconds ?? 0), 0);
  const condition = mean(active.flatMap((d) => d.condition ?? []));
  const accuracy = mean(active.flatMap((d) => d.accuracy ?? []));
  const highlight = `这周有 ${active.length} 天做了练习。` + (seconds ? `原速看了 ${formatTime(seconds)}。` : "") + (condition !== null ? `平均每天记住了 ${condition}% 的条件。` : "") + (accuracy !== null ? `小训练的日均准确率是 ${accuracy}%。` : "");
  const late = active.some((d) => d.late);
  const rushed = active.some((d) => d.rushed);
  const tweak = late ? "有练习在 23:30 或更晚结束，困了容易漏看细节，明天试着往前挪一小时。" : "";
  return {
    highlight,
    next_tweak: tweak + (rushed ? "有几下赶得有点急，下次先把条件念完再动手。" : late ? "" : "明天先用一句话说出要做的下一步，回完消息再接着做。")
  };
}

// src/v3AdminData.ts
import { prompts } from "../server/prompts.mjs";
var defaultLinks = [
  {
    id: "sleep-rhythm",
    title: "《睡眠时间与作息规律》",
    takeaway: "美国疾控中心建议固定就寝和起床时间；可以先记录几天睡眠时间和白天状态。",
    source: "美国疾病控制与预防中心 · 健康科普",
    url: "https://www.cdc.gov/sleep/about/",
    enabled: true,
    clicks: 0
  },
  {
    id: "after-meal",
    title: "《饭后犯困：一项小样本试验观察了什么》",
    takeaway: "一项含 19 名健康成年人的试验，只在一个餐后时点测出犯困差异，不能外推到所有人。",
    source: "Physiology & Behavior · 研究摘要",
    url: "https://pubmed.ncbi.nlm.nih.gov/9661987/",
    enabled: true,
    clicks: 0
  },
  {
    id: "retrieval-practice",
    title: "《读完先回想：提取练习与重复阅读》",
    takeaway: "一项课文材料研究发现，延后测验时，主动回想组比重复阅读组记得更多。",
    source: "Psychological Science · 原始研究",
    url: "https://doi.org/10.1111/j.1467-9280.2006.01693.x",
    enabled: true,
    clicks: 0
  },
  {
    id: "short-video",
    title: "《短视频切换与稍后要做的事》",
    takeaway: "一项实验观察到短视频切换与稍后记起任务有关；结果不代表每个人都会一样。",
    source: "CHI 2023 · 原始研究",
    url: "https://doi.org/10.1145/3544548.3580778",
    enabled: true,
    clicks: 0
  },
  {
    id: "resume-task",
    title: "《工作被打断后，怎样接回下一步》",
    takeaway: "暂停前写下正在做的步骤和接下来的动作，回来时就有清楚的提示。",
    source: "Human Factors · 30 名护士实验",
    url: "https://doi.org/10.1177/0018720816689513",
    enabled: true,
    clicks: 0
  }
];
function inviteError(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function randomInviteCode() {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return "SB" + Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}
function createInvites(invites, input, now) {
  const { count = 1, maxUses = 10, note = "", code = "" } = input;
  if (!Number.isInteger(count) || count < 1 || count > 50) inviteError("生成数量应为 1 到 50 的整数。");
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1e4) inviteError("可用次数应为 1 到 10000 的整数。");
  if (typeof note !== "string" || note.length > 100) inviteError("备注不能超过 100 个字。");
  if (typeof code !== "string") inviteError("请填写有效的邀请码。");
  const custom = code.trim().toUpperCase();
  if (custom && count !== 1) inviteError("自定义邀请码时只能生成一个。");
  if (custom && !/^[A-Z0-9-]{4,32}$/.test(custom)) inviteError("邀请码为 4 到 32 位，只能使用英文字母、数字和短横线。");
  if (custom && Object.hasOwn(invites, custom)) inviteError("这个邀请码已存在。", 409);
  const created = [];
  for (let i = 0; i < count; i++) {
    let key = custom || randomInviteCode();
    while (Object.hasOwn(invites, key)) key = randomInviteCode();
    invites[key] = {
      code: key,
      note: note.trim(),
      maxUses,
      usedCount: 0,
      revoked: false,
      createdAt: now,
      usages: []
    };
    created.push(key);
  }
  return created;
}
function unlockBetaSession(account, invites, sessionId, limit, now, code) {
  if (!account.assessments.some((row) => row.id === sessionId)) inviteError("没有找到这次测试记录。", 404);
  account.betaUnlocks ??= [];
  if (isBetaReportUnlocked(account, sessionId, now)) return;
  if (code !== void 0) {
    if (typeof code !== "string" || !code.trim() || code.length > 40) inviteError("请输入内测邀请码。");
    const cleanCode = code.trim().toUpperCase();
    const invite = invites[cleanCode];
    if (!invite) inviteError("邀请码不存在，请核对后再试。", 404);
    if (invite.revoked) inviteError("这个邀请码已作废。", 403);
    if (invite.usedCount >= invite.maxUses) inviteError("这个邀请码的使用次数已达上限。", 403);
    invite.usedCount++;
    invite.usages.push({
      accountId: account.id,
      accountName: account.name || "访客 " + account.id.slice(-6),
      sessionId,
      usedAt: now
    });
    account.betaUnlocks.push({ sessionId, unlockedAt: now, method: "invite", code: cleanCode });
    return;
  }
  if (limit <= 0) inviteError("当前内测报告仅限邀请码解锁，请输入邀请码。", 429);
  if (betaQuotaUsedToday(account, now) >= limit) {
    inviteError("今天的免费报告解锁额度已用完，可输入邀请码解锁或明天再来。", 429);
  }
  account.betaUnlocks.push({ sessionId, unlockedAt: now, method: "quota" });
}
function grantMembership(config, user, planId, at = Date.now()) {
  const duration = planId === "weekly" ? 7 : planId === "quarterly" ? 90 : 365;
  const current = activePass(user, at);
  const expiresAt = Math.max(current?.expiresAt ?? 0, at) + duration * dayMs;
  const label = planId === "weekly" ? "周卡" : planId === "quarterly" ? "季卡" : "年卡";
  const order = {
    id: newId("grant"),
    planId,
    sessionId: "",
    provider: "wechat_official",
    paidCents: 0,
    paidAt: at,
    expiresAt
  };
  const account = { ...user, orders: [...user.orders, order] };
  const entry = {
    id: order.id,
    at,
    targetUserId: user.id,
    action: `手动开通${label}`,
    detail: `有效至 ${new Date(expiresAt).toLocaleString("zh-CN")}`
  };
  return { config: { ...config, audit: [entry, ...config.audit] }, user: account };
}
function grantBeans(config, user, amount, at = Date.now()) {
  const count = Math.max(1, Math.round(amount));
  const entry = {
    id: newId("grant"),
    at,
    targetUserId: user.id,
    action: "补发能量豆",
    detail: `补发 ${count} 颗`
  };
  return { config: { ...config, audit: [entry, ...config.audit] }, user: { ...user, beans: user.beans + count } };
}
function addAudit(config, userId, action, detail, at = Date.now()) {
  return {
    ...config,
    audit: [{ id: newId("audit"), at, targetUserId: userId, action, detail }, ...config.audit]
  };
}

// src/v3Scoring.ts
function summarizeSession(results, inputMethod, preSurvey) {
  const ranked2 = results.filter((result) => !result.skipped).sort((a, b) => a.friction - b.friction);
  const solid = ranked2.filter((r) => r.friction <= 0.1).slice(0, 3), weak = ranked2.filter((r) => r.friction > 0 && !solid.includes(r)).reverse().slice(0, 2);
  const names = (list) => list.map((r) => `「${titles[r.id]}」`).join("、");
  const weakestGroups = weak.map((r) => groups.find((g) => g.ids.includes(r.id)).name);
  const styleTag = weak.length ? ["先等一下型", "看清再选型", "细看目标型", "默记顺序型", "停顿接续型", "抓住细节型"][groups.findIndex((g) => g.name === weakestGroups[0])] : "稳稳作答型";
  const freeOverview = (solid.length ? `这次${names(solid)}做得比较稳。` : "") + (weak.length ? `下次可以多练练${names(weak)}。` : "");
  return { results, freeOverview, styleTag, weakestGroups, inputMethod, preSurvey };
}

// src/v3Analysis.ts
var tips = {
  sart: ["连续按了几次，手容易跟着上一次的动作走", "每次都先找一遍 3，确定没有再按"],
  pvt: ["等的时间一变，按熟悉的节奏出手就容易早一步或晚一步", "手指放松地搭在按键上，看见绿色才按"],
  flanker: ["两侧的箭头也在指方向，容易把视线带到旁边", "先看正中间的箭头尖，再选方向"],
  stroop: ["读出字的意思和看清颜色是两件事，先读字容易选成字义", "只看一笔的颜色，默念颜色再选"],
  posner: ["箭头有时会指反，跟着箭头按可能错过真正的亮点", "让视线留在中间，等亮点出现再按"],
  search: ["来回扫同一片字母时，旁边的位置就容易漏掉", "从左上角开始，按行找 T，查完一行再换行"],
  mot: ["几个球靠近时，视线容易跟到旁边的球上", "先记住几个球围成的形状，靠近时再逐个确认"],
  two_back: ["新字母一出现，刚看到的那个容易和前两格的混在一起", "默念最近两个字母，拿新字母和第一个比完再往后移"],
  visual_wm: ["位置和方向需要一起记，只记住其中一个就不容易对上", "沿一个固定方向看，给每条线配上位置和朝向"],
  corsi: ["既要找对格子又要按顺序点，记住位置也可能点乱顺序", "把亮起的格子连成一条路线，沿原路点回去"],
  switch: ["换了规则，上一题的判断方法还很顺手", "每道题先念一遍“大小”或“单双”，再看数字"],
  pm_task: ["忙着给词语分类时，还得留意另一个约定", "每看到一个词，先确认是不是雨伞，再分类"],
  unravel: ["中间做了别的事，回来时容易把刚做完的那一步当成下一步", "停下前说出下一步的名字，回来先核对再动手"],
  reading: ["读到后面，前面出现的时间和顺序容易混在一起", "每读完一段，合上文字说一遍谁先做了什么"],
  listening: ["听明白例子后，换个情境还要记得原来的条件", "听完用“如果……就……”复述一遍，再换个例子试试"]
};
function ranked(results) {
  return results.filter((r) => !r.skipped && r.total).sort((a, b) => b.friction - a.friction);
}
function resultText(result, text = result.line) {
  return result.id === "unravel" ? text.replace("安静等 5 秒", "安静等 3 秒") : text;
}
function taskComparison(rows) {
  const scores = (items) => items.map((r) => `「${titles[r.id]}」${r.hits}/${r.total}`).join("、");
  const correct = rows.filter((r) => r.hits === r.total);
  const missed = rows.filter((r) => r.hits < r.total);
  return [
    correct.length && `主任务全对：${scores(correct)}。`,
    missed.length && `有答错或超时：${scores(missed)}。`
  ].filter(Boolean).join("\n");
}
function observations(result) {
  const rows = (result.conditions ?? []).map((c) => ({
    ...c,
    label: resultText(result, c.label),
    total: c.hits + c.errors + c.timeouts
  })).sort((a, b) => a.hits / a.total - b.hits / b.total || b.total - a.total);
  const worst = rows[0];
  const name = "「" + titles[result.id] + "」";
  function speeds(condition) {
    return [
      condition.touchMedianMs !== null && `触屏答对通常用了 ${condition.touchMedianMs} 毫秒`,
      condition.keyboardMedianMs !== null && `键盘答对通常用了 ${condition.keyboardMedianMs} 毫秒`
    ].filter(Boolean);
  }
  if (!worst || worst.hits === worst.total) {
    const timing2 = rows.flatMap((condition) => {
      const byMethod = speeds(condition);
      return byMethod.length ? [condition.label + "时，" + byMethod.join("；")] : [];
    });
    return name + "：" + resultText(result) + (timing2.length ? "分开来看，" + timing2.join("；") + "。" : "");
  }
  const best = rows.at(-1);
  let text = `${name}里，${worst.label}时，${worst.total} 次答对 ${worst.hits} 次`;
  if (worst.errors) text += `，答错 ${worst.errors} 次`;
  if (worst.timeouts) text += `，超时 ${worst.timeouts} 次`;
  if (best !== worst) text += `；${best.label}时，${best.total} 次答对 ${best.hits} 次`;
  const timing = speeds(worst);
  if (timing.length) text += `。“${worst.label}”时，` + timing.join("；");
  return text + "。";
}
function generateGroundedAiReport(session, tier) {
  const rows = ranked(session.results);
  const target = rows[0];
  const { styleTag } = summarizeSession(rows, session.inputMethod, session.preSurvey);
  const { sleep, speed, shortVideo } = session.preSurvey;
  const habits = [
    sleep && "昨晚睡眠「" + sleep + "」",
    shortVideo && "刷短视频「" + shortVideo + "」",
    speed && "看视频或听课「" + speed + "」"
  ].filter(Boolean);
  const method = session.inputMethod === "touch" ? "触屏" : "键盘";
  const [reason, tip] = tips[target.id];
  const moments = [observations(target)];
  if (rows[1]?.friction) moments.push(observations(rows[1]));
  if (session.focusLosses) {
    moments.push(`这轮离开页面 ${session.focusLosses} 次。下次可以先关掉通知，看看漏答的次数有没有变化。`);
  }
  let explanation = `做「${titles[target.id]}」时，${reason}。`;
  if (!target.friction) {
    explanation = "这轮没有明显失误。下次换一组题，看看能不能继续用同样的办法答对。";
  } else if (target.id === "unravel" && target.hits === target.total) {
    explanation = "你每次都接对了装箱步骤，失分在插播小题。下次先默念要接的那一步，再看清小题问的是不是单数。";
  } else if (target.id === "unravel" && !target.metrics.repeatedPrevStep) {
    explanation = target.metrics.skippedStep ? `这轮跳步 ${target.metrics.skippedStep} 次。记住最后做完的步骤后，只往前数一格。比如停在「4 贴签」，下一步就是「1 取盒」。` : "这轮有题没来得及选。停下时先想好下一步的编号，回来后再按循环顺序核对一次。";
  }
  if (habits.length) {
    explanation += `
测试前的自评：${habits.join("，")}。复测时也记下当天的情况，看看哪些失误会反复出现。`;
  }
  const detail = {
    style_tag: `${styleTag}
${taskComparison(rows)}`,
    key_moment: moments.join("\n\n"),
    mechanism_explain: explanation,
    direction_advice: `再做「${titles[target.id]}」时，${tip}。
下次仍用${method}做这一项，先比答对的比例，再比同类题答对时花了多久。触屏和键盘的用时分开看。`
  };
  if (tier === "single") return detail;
  const group = groups.find((g) => g.ids.includes(target.id));
  const other = group.ids.find((id) => id !== target.id) ?? target.id;
  return {
    ...detail,
    week_plan: [
      {
        title: "先记下平时的表现",
        days: "第 1–2 天",
        task: target.id,
        action: `第 1 天用${method}做一轮「${titles[target.id]}」，记下试做时在哪一步犹豫了。
第 2 天再做一轮。试试这个办法：${tip}。留意昨天拿不准的地方，今天能不能顺利做完。`
      },
      {
        title: "换一项练习，试着用上提示",
        days: "第 3–5 天",
        task: other,
        action: `第 3 天换成「${titles[other]}」。${tips[other][1]}。
第 4 天挑一道拿不准的题，说说自己是怎么判断的。第 5 天不看提示再做一轮，看看能不能记住这个办法。`
      },
      {
        title: "回到原题型，看看变化",
        days: "第 6–7 天",
        task: target.id,
        action: `第 6 天用${method}再做「${titles[target.id]}」，试做时留意第 1 天犹豫的地方，这次能不能一次做对。
第 7 天在相近的时段再做一轮。做完写下一条最管用的提醒，明天在学习或工作中试一次。`
      }
    ],
    scene_micro_actions: [
      { scene: "工作", action: target.id === "unravel" ? "回消息前，在草稿末尾写下回来先做哪一步。" : "发文件前，只核对收件人、附件和日期。" },
      { scene: "学习", action: speed?.includes("2.0") ? "挑一小段课用原速听，关掉画面复述条件。" : "每看完一页，合上书说出一个要点。" },
      { scene: "日常", action: shortVideo?.includes("停不下来") ? "打开短视频前先定个结束提醒，响了就放下手机。" : "出门前按固定顺序摸一遍钥匙、手机和卡。" }
    ]
  };
}
export {
  activePass,
  addAudit,
  betaQuotaUsedToday,
  completeAssessment,
  createAccount,
  createInvites,
  dayMs,
  defaultLinks,
  evaluateRecall,
  finishTraining,
  games,
  generateGroundedAiReport,
  grantBeans,
  grantMembership,
  groups,
  isBetaReportUnlocked,
  mergeGuest,
  payDemoOrder,
  plans,
  quotePlan,
  redeem,
  reportTier,
  reviewWeek,
  signIn,
  summarizeSession,
  titles,
  trainingWeek,
  unlockBetaSession
};
