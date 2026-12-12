// Chi tiết từng bước của một video — dữ liệu cho "sơ đồ bước" trên bảng. Không cần thư viện ngoài.
// Mỗi bước: trạng thái, giờ chạy, cổng duyệt, tóm tắt báo cáo (bao-cao/K*.json), file sinh ra (kèm xem trước), số đếm (voice, ảnh…).
import fsp from 'node:fs/promises';
import path from 'node:path';

const readJSON = async f => { try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch { return null; } };
const stat = async f => { try { return await fsp.stat(f); } catch { return null; } };
const rel = (root, f) => path.relative(root, f).split(path.sep).join('/');
async function ls(d) { try { return (await fsp.readdir(d, { withFileTypes: true })).filter(e => !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name)); } catch { return []; } }
const IMG = /\.(jpe?g|png|webp|gif)$/i, VID = /\.(mp4|mov|webm)$/i, AUD = /\.(wav|mp3|m4a|flac|aac)$/i, TXT = /\.(md|txt|json|srt|csv|py|yml|yaml|html)$/i, MEDIA = /\.(jpe?g|png|webp|gif|mp4|mov|webm)$/i;
const kindOf = f => IMG.test(f) ? 'img' : VID.test(f) ? 'vid' : AUD.test(f) ? 'aud' : TXT.test(f) ? 'txt' : 'other';
const PREVIEW = /\.(md|txt)$/i;

// tên tiếng Việt của từng bước
export const STEP_VI = {
  K1: 'Playlist', K2: 'Nghiên cứu & đề cương', K3: 'Kịch bản', K3b: 'Tách Shorts', K4: 'Chuẩn bị dựng', K4h: 'Hoạt cảnh tự vẽ', K5s: 'Soát storyboard', K5: 'Storyboard & render', K6: 'Bộ đăng YouTube',
  'trinh-sat': 'Trinh sát chủ đề', 'chon-chu-de': 'Chọn chủ đề', 'nghien-cuu': 'Nghiên cứu', 'ke-hoach': 'Kế hoạch kịch bản', 'chon-ban': 'Chọn bản', viet: 'Viết kịch bản',
  'duyet-ban-cuoi': 'Duyệt bản cuối', 'dong-goi': 'Đóng gói', 'anh-video': 'Ảnh cho video', 've-anh': 'Vẽ ảnh', 'cho-voice-anh': 'Chờ voice & ảnh', 'kiem-tra': 'Kiểm tra',
  'chon-theme': 'Chọn theme', 'duyet-theme': 'Duyệt theme', 'dao-dien': 'Đạo diễn', 'duyet-storyboard': 'Duyệt storyboard', 'dung-giao': 'Dựng & giao',
  'kiem-trung': 'Kiểm trùng', 'anh-bai': 'Ảnh bài', 'chon-anh': 'Chọn ảnh', giao: 'Giao', 'tach-phien': 'Tách phiên',
};
const GATE_VI = { outline: 'đề cương', script_vi: 'kịch bản', script: 'kịch bản', hoat_canh: 'hoạt cảnh', storyboard: 'storyboard', titles: 'tiêu đề' };

// gom file của một bước, không trùng, chỉ file có thật và nằm trong thư mục dự án
class Collector {
  constructor(root) { this.root = root; this.seen = new Set(); this.files = []; this.chips = []; }
  inside(abs) { return abs === this.root || abs.startsWith(this.root + path.sep); }
  async add(abs, note = '', max = 12) {
    abs = path.resolve(abs); if (!this.inside(abs)) return;
    const r = rel(this.root, abs); if (this.seen.has(r)) return;
    const s = await stat(abs); if (!s) return;
    if (s.isDirectory()) { let n = 0; for (const e of await ls(abs)) { if (n >= max) break; if (e.isFile() && kindOf(e.name) !== 'other') { await this.add(path.join(abs, e.name)); n++; } } return; }
    if (this.files.length >= 40) return;
    this.seen.add(r);
    this.files.push({ f: r, name: path.basename(r), kind: kindOf(r), size: s.size, mtime: s.mtimeMs, note });
  }
  async glob(dir, re, max = 12) { let n = 0; for (const e of await ls(dir)) { if (n >= max) break; if (e.isFile() && re.test(e.name)) { await this.add(path.join(dir, e.name)); n++; } } }
  async count(dir, re) { return (await ls(dir)).filter(e => e.isFile() && re.test(e.name)).length; }
  chip(label, have, need) { if (need || have) this.chips.push({ label, have, need: need ?? null }); }
  // đếm voice: số file .txt và số file âm thanh cùng tên trong một thư mục
  async voice(dir, label = 'voice') {
    const txt = (await ls(dir)).filter(e => e.isFile() && /^(voice_\d+|S\d+)\.txt$/i.test(e.name)).map(e => e.name.replace(/\.txt$/i, '').toLowerCase());
    if (!txt.length) return;
    const aud = new Set((await ls(dir)).filter(e => e.isFile() && AUD.test(e.name)).map(e => e.name.replace(/\.[^.]+$/, '').toLowerCase()));
    this.chip(label, txt.filter(t => aud.has(t)).length, txt.length);
  }
}

// giải nghĩa danh sách files trong bao-cao/K*.json: đường dẫn so với gốc dự án hoặc thư mục video; "a_01.txt..a_10.txt" → số đếm; "(ghi chú)" bỏ
async function fromReport(c, root, dir, list) {
  for (let s of Array.isArray(list) ? list : []) {
    if (typeof s !== 'string') continue;
    const noteM = s.match(/\(([^)]*)\)\s*$/); const note = noteM ? noteM[1].trim() : '';
    s = s.replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (!s || /[()]/.test(s)) continue;
    if (s.includes('..')) {                                     // dải file: data/voice_01.txt..voice_24.txt
      const a = s.split('..')[0], d = path.dirname(a), m = path.basename(a).match(/^(.*?)\d+(\.\w+)$/);
      if (!m) continue;
      const esc = x => x.replace(/[.*+?^${}|[\]\\]/g, '\\$&');
      for (const base of [root, dir]) {
        const dd = path.resolve(base, d); if (!c.inside(dd) || !(await stat(dd))?.isDirectory()) continue;
        const n = await c.count(dd, new RegExp('^' + esc(m[1]) + '\\d+' + esc(m[2]) + '$', 'i'));
        if (n) { c.chip(path.basename(a).replace(/\d+(\.\w+)$/, 'NN$1'), n); break; }
      }
      continue;
    }
    for (const base of [root, dir]) { const abs = path.resolve(base, s); if (c.inside(abs) && await stat(abs)) { await c.add(abs, note, 6); break; } }
  }
}

const trunc = (s, n = 180) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function lines(x, max = 8) {
  if (!x) return [];
  const out = [];
  if (Array.isArray(x)) for (const v of x) out.push(trunc(typeof v === 'string' ? v : JSON.stringify(v)));
  else if (typeof x === 'object') for (const [k, v] of Object.entries(x)) out.push(trunc(`${k}: ${typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : JSON.stringify(v)}`));
  else out.push(trunc(x));
  return out.slice(0, max);
}
function summary(rep) {
  if (!rep || typeof rep !== 'object') return null;
  const s = { checks: lines(rep.checks), decisions: lines(rep.decisions, 5), unsure: lines(rep.unsure, 5), status: rep.status || '', mode: rep.mode || '', rounds: rep.rounds || '' };
  if (rep.stats) s.stats = lines(rep.stats, 6);
  if (rep.tokens && typeof rep.tokens === 'object') s.tokens = lines(rep.tokens, 4);
  return s;
}
const PRIO = /(kich-ban|brief\.md|mo-ta|voice\.md|metadata\.md|^s\d+\.txt$|playlist|outline|lich-dang\.md|VIEC-CAN-LAM)/i;
async function previews(root, files, n = 2) {
  const cands = files.filter(f => PREVIEW.test(f.name) && f.size > 0 && f.size < 2e6)
    .map((f, i) => ({ f, i, p: PRIO.test(f.name) ? 0 : 1 })).sort((a, b) => a.p - b.p || a.i - b.i).slice(0, n);
  for (const { f } of cands) { try { f.preview = (await fsp.readFile(path.join(root, f.f), 'utf8')).slice(0, 700); } catch {} }
}

const ymd = t => t ? new Date(t).toISOString() : '';

// ---------- luồng K2–K6 (EA, Cosmic Chortle) ----------
async function kSteps(p, it, { dir, st, order, gateOf, fallback }) {
  const root = p.abs, blocks = st.blocks || {}, A = st.approvals || {}, steps = [];
  for (const k of order) {
    const b = blocks[k] || {};
    if (!blocks[k] && !fallback[k]) continue;
    let rep = await readJSON(path.join(dir, 'bao-cao', k + '.json'));
    if (!rep && b.report) rep = await readJSON(path.resolve(root, b.report));
    const c = new Collector(root);
    await fromReport(c, root, dir, rep && rep.files);
    if (fallback[k]) await fallback[k](c);
    const luot = await readJSON(path.join(dir, 'bao-cao', k + '.luot.json'));   // khối nhiều lượt: viet / xem-thu / sua / soat… mỗi lượt một agent
    if (Array.isArray(luot)) for (const l of luot.slice(-8)) c.chips.push({ label: `${l.ok === false ? '⚠ ' : ''}${l.luot || '?'}${l.model ? ' · ' + String(l.model).replace(/^claude-/, '') : ''}`, have: null, need: null });
    await previews(root, c.files);
    const stage = (it.stages || []).find(s => s.id === k);
    const gate = gateOf[k] || '';
    steps.push({
      id: k, label: STEP_VI[k] || k, status: stage ? stage.status : (b.status || 'pending'), at: b.at || '', note: b.note || '',
      gate, gateVi: GATE_VI[gate] || gate, approval: gate ? (A[gate] || 'pending') : '', summary: summary(rep), report: rep ? rel(root, path.join(dir, 'bao-cao', k + '.json')) : '',
      files: c.files, chips: c.chips, events: [],
    });
  }
  return steps;
}

export async function stepsOf(p, it) {
  const root = p.abs;
  if (p.adapter === 'ea') {
    const dir = path.join(root, it.folder), [pl, v] = [it.group, it.id], out = path.join(root, 'out', pl, v);
    const st = await readJSON(path.join(dir, 'trang-thai.json')) || {};
    const steps = await kSteps(p, it, {
      dir, st, order: ['K1', 'K2', 'K3', 'K3b', 'K4', 'K4h', 'K5', 'K5s', 'K6'], gateOf: { K2: 'outline', K3: 'script_vi', K4h: 'hoat_canh', K5: 'storyboard', K5s: 'storyboard' },
      fallback: {
        K2: async c => { for (const f of ['brief.json', 'research.json', 'outline.json']) await c.add(path.join(dir, f)); },
        K3: async c => { for (const f of ['kich-ban.md', 'review.json']) await c.add(path.join(dir, f)); },
        K3b: async c => { for (const f of ['shorts.json', 'review-shorts.json']) await c.add(path.join(dir, f)); },
        K4: async c => {
          await c.glob(dir, /(-voice\.md|^GHI-AM\.md|^VIEC-CAN-LAM\.md|^tu-lieu\.json|^prompt-anh-ai\.txt|^plan\.json|^noi-dung-kenh\.md)$/i);
          await c.voice(path.join(dir, 'data')); await c.voice(path.join(dir, 'data', 'shorts'), 'voice Shorts');
          if (it.images && it.images.need) c.chip('ảnh AI', it.images.have, it.images.need);
          if (st.voice && st.voice.status) c.chips.push({ label: 'voice: ' + st.voice.status + (st.voice.phut ? ` · ${st.voice.phut} phút` : ''), have: null, need: null });
        },
        K4h: async c => {
          await c.add(path.join(dir, 'hoat-canh.json'));
          await c.add(path.join(out, 'hoat-canh', 'review-hoat-canh.json'));
          await c.add(path.join(out, 'hoat-canh', 'index.html'));
          await c.add(path.join(out, 'hoat-canh'), 'clip & ảnh tĩnh', 10);
        },
        K5s: async c => { for (const f of ['review-storyboard.json', 'sb-soat.json']) await c.add(path.join(out, f)); },
        K5: async c => {
          await c.glob(out, new RegExp('^' + v.replace(/[.*+?^${}|[\]\\]/g, '\\$&') + '.*\\.(mp4|mov|jpe?g|png|srt)$', 'i'));
          for (const f of [`src/data/${v}.storyboard.json`, `src/data/${v}.timeline.json`]) await c.add(path.join(root, f));
        },
        K6: async c => { await c.add(path.join(out, 'mo-ta.txt')); await c.add(path.join(out, 'metadata'), '', 6); await c.add(path.join(out, 'metadata', 'shorts'), '', 8); await c.add(path.join(out, 'shorts'), 'Shorts', 6); },
      },
    });
    // --- quy trình mới: K4h chỉ hiện khi video có hoạt cảnh; K5s (soát storyboard) hiện khi K5 đã chạy hoặc đã có review ---
    const B = st.blocks || {}, k5 = B.K5 && B.K5.status;
    const hasHC = !!B.K4h || (await stat(path.join(dir, 'hoat-canh.json')));
    let rv = await readJSON(path.join(out, 'review-storyboard.json'));
    const out2 = [];
    for (const s of steps) {
      if (s.id === 'K4h') {
        if (!hasHC) continue;
        const hc = await readJSON(path.join(dir, 'hoat-canh.json')), sc = hc && (hc.canh || hc.scenes || hc.items || []);
        if (Array.isArray(sc) && sc.length) s.chips.unshift({ label: 'cảnh khoá', have: sc.filter(x => x.locked).length, need: sc.length });
        if (!B.K4h) s.status = 'pending';
      }
      if (s.id === 'K5s') {
        if (!rv && (!['done', 'running'].includes(k5) || (st.approvals || {}).storyboard === 'approved')) continue;
        if (rv) {
          const loi = Array.isArray(rv.loi) ? rv.loi : [], n = m => loi.filter(x => x.muc === m).length, chan = loi.filter(x => x.muc === 'chan');
          s.status = rv.pass || (st.approvals || {}).storyboard === 'approved' ? 'done' : 'failed'; s.at = s.at || ymd((await stat(path.join(out, 'review-storyboard.json')))?.mtimeMs);
          s.note = `${rv.pass ? 'đạt' : 'còn lỗi chặn'} · vòng ${rv.vong || 1}${rv.model ? ' · ' + String(rv.model).replace(/^claude-/, '') : ''}`;
          s.summary = { checks: [`lỗi chặn: ${n('chan')} · nên sửa: ${n('nen-sua')} · ghi chú: ${n('ghi-chu')}`, rv.may ? `máy soát: ${rv.may.errors ?? 0} lỗi, ${rv.may.warnings ?? 0} cảnh báo` : ''].filter(Boolean),
            decisions: chan.slice(0, 5).map(x => trunc(`${x.ma || 'lỗi'}${x.scene != null ? ' · cảnh ' + x.scene : ''}: ${x.sua || x.thay || ''}`)),
            unsure: lines(rv.viecCuaNguoi, 5), status: '', mode: 'soát storyboard', rounds: rv.vong || '' };
          if (Array.isArray(rv.thayThe) && rv.thayThe.length) s.chips.push({ label: 'ảnh thay thế', have: rv.thayThe.length, need: null });
          if (rv.alteredContent) s.chips.push({ label: 'Altered content: ' + (typeof rv.alteredContent === 'object' ? (rv.alteredContent.can ?? rv.alteredContent.value ?? 'có') : rv.alteredContent), have: null, need: null });
        } else s.status = k5 === 'running' ? 'pending' : 'current';
      }
      out2.push(s);
    }
    // cổng storyboard nằm ở K5s khi có bước soát; không thì giữ ở K5
    if (out2.some(s => s.id === 'K5s')) { const k = out2.find(s => s.id === 'K5'); if (k) { k.gate = ''; k.gateVi = ''; k.approval = ''; } }
    return { steps: out2, head: { folder: it.folder, out: rel(root, out) } };
  }
  if (p.adapter === 'ccyt') {
    const st = await readJSON(path.join(root, 'kenh', 'trang-thai.json')) || {};
    const ep = (st.episodes || {})[it.id] || {};
    const dir = path.join(root, it.folder || path.join('video', it.id)), outs = path.join(root, 'outs', it.id);
    const steps = await kSteps(p, it, {
      dir, st: ep, order: ['K2', 'K3', 'K4', 'K5', 'K6'], gateOf: { K3: 'script' },
      fallback: {
        K2: async c => { for (const f of ['brief.json', 'research.json', 'outline.json']) await c.add(path.join(dir, f)); },
        K3: async c => { for (const f of ['kich-ban.md', 'kich-ban.vi.md', 'review.json']) await c.add(path.join(dir, f)); },
        K4: async c => { await c.glob(dir, /^(voice\.md|flow-prompts\.md|plan\.json|hoat-canh\.json|noi-dung-kenh\.md|VIEC-CAN-LAM\.md|ghep\.json)$/i); await c.voice(path.join(dir, 'data')); if (it.images && it.images.need) c.chip('ảnh', it.images.have, it.images.need); },
        K5: async c => { await c.glob(dir, /^(storyboard\.json|timeline\.json|contact-sheet.*\.png)$/i); await c.add(path.join(dir, 'render'), '', 8); await c.glob(outs, MEDIA, 8); await c.add(path.join(outs, 'thumbnails'), 'bìa', 6); },
        K6: async c => { await c.glob(dir, /^(metadata\.(json|md)|mo-ta\.txt)$/i); await c.glob(outs, /^(metadata\.(json|md)|mo-ta\.txt|.*\.srt)$/i); await c.add(path.join(outs, 'shorts'), 'Shorts', 6); },
      },
    });
    if (ep.manual && ep.manual.status === 'waiting' && ep.next !== 'xong') steps.push({ id: 'viec-tay', label: 'Việc tay (VIEC-CAN-LAM.md)', status: 'waiting', at: ep.manual.at || '', gate: '', approval: '', summary: null, files: [], chips: [], events: [] });
    return { steps, head: { folder: it.folder, out: rel(root, outs) } };
  }
  if (p.adapter === 'dsvc' && it.tp) {   // tiểu phẩm: các bước tính từ file có thật (xem server.mjs → dsvcTieuPham)
    const dir = path.join(root, it.folder), name = path.basename(it.folder), out = path.join(root, 'out', 'tieu-pham', name);
    const G = {
      'kich-ban': async c => { await c.glob(dir, /^(kich-ban\.md|tieu-pham\.json)$/i); },
      'cho-voice': async c => { if (it.voice) c.chip('voice', it.voice.have, it.voice.need); await c.add(path.join(dir, 'voice'), '', 30); },
      'du-voice': async c => { if (it.voice) c.chip('voice', it.voice.have, it.voice.need); },
      'da-dan-canh': async c => { await c.glob(dir, /^(canh|timeline)\.json$/i); },
      'da-dung': async c => { await c.glob(out, MEDIA, 12); },
      xong: async c => { await c.glob(dir, /^mo-ta\.md$/i); },
    };
    const steps = [];
    for (const s of it.stages || []) {
      const c = new Collector(root);
      if (G[s.id]) await G[s.id](c);
      await previews(root, c.files);
      steps.push({ id: s.id, label: s.label, type: '', where: '', skills: [], ask: '', status: s.status, at: '', note: '', gate: '', gateVi: '', approval: '', summary: null, files: c.files, chips: c.chips, events: [] });
    }
    return { steps, head: { folder: it.folder, out: rel(root, out) } };
  }
  if (p.adapter === 'dsvc') {
    const flows = (await readJSON(path.join(root, 'agent', 'flows.json')))?.flows || {};
    const st = await readJSON(path.join(root, 'sessions', it.id, 'state.json')) || {};
    const fl = flows[st.luong] || [], v = st.vars || {};
    const bases = {};
    if (v.slug) bases.topic = path.join(root, 'research', 'topics', v.slug);
    if (bases.topic) bases.scripts = path.join(bases.topic, 'scripts');
    if (v.folder) {
      for (const b of ['inputs', 'hoan-thanh']) if (await stat(path.join(root, b, v.folder))) { bases.folder = path.join(root, b, v.folder); break; }
      bases.out = path.join(root, 'out', v.folder); bases.yt = path.join(root, 'youtube', 'videos', v.folder);
    }
    const F = {
      'trinh-sat': [['topic', /\.(md|json)$/i]], 'nghien-cuu': [['topic', /\.(md|json)$/i]], 'ke-hoach': [['scripts', /^plan\.json$/i]],
      'chon-ban': [['scripts', /^s\d+\.(txt|md|json)$/i]], viet: [['scripts', /\.(txt|md)$/i]], 'duyet-ban-cuoi': [['scripts', /\.(txt|md)$/i]],
      'dong-goi': [['folder', /\.md$/i]], 'anh-video': [['folder', /^(hinh\.json|prompts_hinh\.md|canva_links\.md)$/i]], 've-anh': [['folder', /^(hinh\.json|prompts_hinh\.md)$/i]],
      'kiem-tra': [['folder', /^(kiem|qc|check).*\.(json|md|txt)$/i]], 'chon-theme': [['folder', /theme/i]], 'duyet-theme': [['folder', /theme/i]],
      'dao-dien': [['folder', /(storyboard|dao-dien|contact)/i]], 'duyet-storyboard': [['folder', /(storyboard|contact)/i]],
      'dung-giao': [['out', MEDIA], ['yt', /\.(mp4|jpe?g|png|md|srt)$/i]], 'kiem-trung': [['topic', /\.(md|json)$/i]], 'anh-bai': [['folder', /\.(md|json)$/i]], 'chon-anh': [['folder', IMG]], giao: [['out', /./]],
    };
    const steps = [];
    for (let i = 0; i < fl.length; i++) {
      const f = fl[i], c = new Collector(root);
      for (const [b, re] of F[f.id] || []) if (bases[b]) await c.glob(bases[b], re, 10);
      if (f.id === 'cho-voice-anh' && bases.folder) { await c.voice(bases.folder); if (it.images && it.images.need) c.chip('ảnh', it.images.have, it.images.need); }
      if (f.id === 'dung-giao' && bases.out) { const n = (await ls(bases.out)).filter(e => e.isDirectory()).length; if (n) c.chip('đoạn', n); }
      await previews(root, c.files);
      const stage = (it.stages || []).find(s => s.id === f.id);
      const ev = (st.log || []).filter(e => (e.step === f.id) || (e.event === 'lock' && (f.skills || []).includes(e.skill))).slice(-6)
        .map(e => ({ at: e.at, text: e.event === 'lock' ? `bắt đầu ${e.skill}` : `${e.event}${e.result ? ' · ' + e.result : ''}${e.note ? ' · ' + e.note : ''}${e.gate ? ' · ' + e.gate : ''}` }));
      const d = (st.duyet || {})[f.id], status = stage ? stage.status : 'pending';
      steps.push({
        id: f.id, label: STEP_VI[f.id] || f.id, type: f.type, where: f.where || '', skills: f.skills || [], ask: f.ask || '',
        status, at: d?.at || ev.at(-1)?.at || '', note: d?.note || '',
        gate: f.type === 'duyet' ? f.id : '', gateVi: f.type === 'duyet' ? (STEP_VI[f.id] || f.id) : '', approval: f.type === 'duyet' ? (d || status === 'done' ? 'approved' : 'pending') : '',
        summary: null, files: c.files, chips: c.chips, events: ev,
      });
    }
    return { steps, head: { folder: it.folder, out: bases.out ? rel(root, bases.out) : '' } };
  }
  return { steps: (it.stages || []).map(s => ({ id: s.id, label: s.label, status: s.status, files: [], chips: [], events: [] })), head: {} };
}
