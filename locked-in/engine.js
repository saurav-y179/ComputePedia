export const DAY = 86400000;
export const BLOCK = 25 * 60000;
export const START = Date.UTC(2026, 10, 28);
export const END = START + 105 * DAY;
export const dateKey = ms => new Date(ms).toISOString().slice(0, 10);
export const fresh = () => ({version: 1, start: dateKey(START), off: [], days: {}, active: null});
export const potential = d => 10000 * Math.expm1(0.02 * d) / Math.expm1(2);
export const weight = d => potential(d) - potential(d - 1);
export const multiplier = d => 1 + 1.25 * (Math.exp(-0.02 * (d - 1)) - Math.exp(-1.98)) / -Math.expm1(-1.98);
const beta = 0.18886382520668843;
export function performance(b) {
  if (b === 16) return 1;
  if (b < 12) return -0.75 * Math.expm1(-0.12 * (12 - b)) / Math.expm1(-1.44);
  return 0.3 * Math.expm1(beta * (b - 8.5)) / Math.expm1(beta * 3.5);
}
export const dayScore = (d, b) => weight(d) * performance(b) * (b < 12 ? multiplier(d) : 1);
export const levelAt = score => Array.from({length: 10}, (_, i) => potential(10 * (i + 1))).filter(t => score + 1e-8 >= t).length;
export function calendar(s) {
  const rows = [];
  for (let t = START; t < END && rows.length < 100; t += DAY) {
    const key = dateKey(t);
    if (!s.off.includes(key)) rows.push({key, t, d: rows.length + 1, b: s.days[key]?.length || 0});
  }
  return rows;
}
export function validate(s) {
  if (!s || s.version !== 1 || s.start !== dateKey(START) || !Array.isArray(s.off) ||
      s.off.length > 5 || new Set(s.off).size !== s.off.length || !s.days || typeof s.days !== 'object' ||
      Array.isArray(s.days) || !(s.active === null || (Number.isSafeInteger(s.active) && s.active >= START && s.active < END))) {
    throw new Error('This file does not contain a compatible challenge record.');
  }
  for (const key of s.off) {
    const ms = Date.parse(key);
    if (!(ms >= START && ms < END) || dateKey(ms) !== key) throw new Error('Invalid off-day in this record.');
  }
  const allowed = new Set(calendar(s).map(r => r.key));
  for (const [key, ends] of Object.entries(s.days)) {
    if (!allowed.has(key) || !Array.isArray(ends) || ends.length > 16 ||
        !ends.every((end, i) => Number.isSafeInteger(end) && dateKey(end) === key && end >= START + BLOCK && (!i || end - ends[i-1] >= BLOCK))) {
      throw new Error('Invalid block history in this record.');
    }
  }
  return s;
}
export function settle(s, now) {
  if (s.active === null || now < s.active + BLOCK) return;
  const end = s.active + BLOCK;
  const key = dateKey(end);
  const row = calendar(s).find(r => r.key === key);
  if (row && row.b < 16) {
    const ends = s.days[key] ||= [];
    if (!ends.includes(end)) ends.push(end);
  }
  s.active = null;
}
export function eligible(s, now) {
  if (now < START) return 'Opens at 5:30 a.m. IST';
  const rows = calendar(s);
  const today = rows.find(r => r.key === dateKey(now));
  if (!today) return s.off.includes(dateKey(now)) ? 'Off-day booked' : 'Challenge complete';
  if (today.b >= 16) return 'Day complete';
  if (!rows.some(r => r.key === dateKey(now + BLOCK))) return 'Scoring window closed';
  return '';
}
export function startBlock(s, now) {
  if (s.active !== null) throw new Error('A focus block is already running.');
  const reason = eligible(s, now);
  if (reason) throw new Error(reason);
  const latest = Math.max(START, ...Object.values(s.days).map(ends => ends.at(-1) || START));
  if (now < latest) throw new Error('A block has just finished on another device. Start again.');
  s.active = now;
}
export function toggleOff(s, key, now, book) {
  const t = Date.parse(key);
  if (!Number.isFinite(t) || dateKey(t) !== key || t < START || t >= END || t <= now) {
    throw new Error('Choose a challenge day before its 5:30 a.m. IST opening.');
  }
  if (!book) { s.off = s.off.filter(k => k !== key); return; }
  if (s.off.includes(key)) return;
  if (s.active !== null && dateKey(s.active + BLOCK) === key) throw new Error('A running block already finishes on that date.');
  if (s.off.length >= 5) throw new Error('All five off-days are reserved.');
  if (!calendar(s).some(r => r.key === key)) throw new Error('That date is outside the remaining scored days.');
  s.off.push(key);
  s.off.sort();
}
export function summary(s, now) {
  const rows = calendar(s);
  let score = 0, streak = 0, best = 0, highest = 0, closed = 0, perfect = 0;
  for (const r of rows) {
    r.closed = r.t + DAY <= now || (r.b === 16 && r.t <= now);
    if (!r.closed) continue;
    r.delta = dayScore(r.d, r.b);
    score += r.delta;
    streak = r.b === 16 ? streak + 1 : 0;
    if (r.b === 16) perfect++;
    best = Math.max(best, streak);
    highest = Math.max(highest, levelAt(score));
    r.total = score;
    closed++;
  }
  return {rows, score, streak, best, highest, closed, perfect, today: rows.find(r => r.key === dateKey(now))};
}
