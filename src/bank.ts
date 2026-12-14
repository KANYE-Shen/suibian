import bank from '../docs/专注力基线评估-四套题库.json' with { type: 'json' }

export const ids = ['sart', 'flanker', 'search', 'two_back', 'switch', 'reading'] as const
export type Task = typeof ids[number]
export type Timed = Exclude<Task, 'reading'>
export type Form = keyof typeof bank.forms
export const forms = Object.keys(bank.forms) as Form[]
export const stages = { A: '初测', B: '确认', C: '复测', D: '确认' }
export const tasks = bank.tasks
export const meta = bank.meta
export const goals = meta.self_report.priority
export const texts = (form: Form | 'practice') =>
  form === 'practice' ? bank.practice.reading : bank.forms[form].reading
export type Passage = ReturnType<typeof texts>
export type Trial = (typeof bank.forms.A)[Timed][number]
export const trials = (form: Form | 'practice', id: Timed): Trial[] =>
  (form === 'practice' ? bank.practice : bank.forms[form])[id]
export const lengthLabels = ['4 分 19 秒', '1 分 36 秒', '2 分 40 秒', '1 分 48 秒', '2 分 10 秒', '约 3–5 分']
export const preview = [
  '连续看数字，遇到 3 不按', '忽略两侧，判断中央箭头', '在一组 L 里判断有无 T',
  '与前面第二个字母比较', '轮流判断大小或单双', '读一篇短文并回答六题',
]
export const details: Record<Task, string> = {
  sart: '正式呈现 225 个数字。数字出现 250 毫秒，带叉的圆圈出现 900 毫秒。',
  flanker: '正式共 64 题。箭头出现 1,200 毫秒，随后空屏 300 毫秒。',
  search: '正式共 64 题。每题有 8 或 16 个字形，出现 2,200 毫秒，随后空屏 300 毫秒。',
  two_back: '正式分两组，每组 26 个字母。字母出现 600 毫秒，中心小点出现 1,400 毫秒，期间仍可按键。换组时重新开始记。',
  switch: '正式共 65 题。提示和数字出现 1,600 毫秒，随后空屏 400 毫秒。第一题也要答。',
  reading: '正式阅读共三段，第二段和第三段后各问一次阅读状态。阅读和答题都不限时。',
}
export function no(i: number) { return String(i + 1).padStart(2, '0') }
export function trialMs(id: Timed) {
  const t = tasks[id]
  return t.window_ms + ('blank_ms' in t ? t.blank_ms : 0)
}
export function durationMs(id: Timed, practice = false) {
  return trials(practice ? 'practice' : 'A', id).length * trialMs(id) +
    (id === 'two_back' && !practice ? tasks.two_back.between_blocks_ms : 0)
}
