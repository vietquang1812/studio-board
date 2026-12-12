// Bảng điều khiển canvas cho các dự án video — không cần thư viện ngoài (Node >= 18)
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { metaOf } from './meta.mjs';
import { stepsOf } from './steps.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_VER = 19;   // tăng khi đổi API; trang web báo khởi động lại nếu lệch
const CFG = JSON.parse(fs.readFileSync(path.join(HERE, process.env.SB_CONFIG || 'config.json'), 'utf8'));
const PORT = Number(process.env.PORT || CFG.port || 4300);
const HOST = process.env.HOST || CFG.host || '0.0.0.0';
// Thư mục lưu board.json + .token: ưu tiên ./data cạnh server, nếu không ghi được thì dùng ~/.studio-board
function pickDataDir() {
  const cands = [process.env.SB_DATA, CFG.dataDir && path.resolve(HERE, CFG.dataDir), path.join(HERE, 'data'), path.join(os.homedir(), '.studio-board')].filter(Boolean);
  for (const d of cands) {
    try { fs.mkdirSync(d, { recursive: true }); const t = path.join(d, '.w'); fs.writeFileSync(t, ''); fs.rmSync(t); return d; } catch {}
  }
  return null;
}
const DATA = pickDataDir();
if (!DATA) console.warn('⚠ Không có thư mục nào ghi được — bảng sẽ không lưu nét vẽ/bố cục.');
else console.log('Lưu dữ liệu bảng tại:', DATA);
const BOARD_FILE = DATA ? path.join(DATA, 'board.json') : null;
const TOKEN_FILE = DATA ? path.join(DATA, '.token') : null;
let TOKEN = '';
try { TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch {}
if (!TOKEN) {
  TOKEN = crypto.randomBytes(9).toString('base64url');
  try { fs.writeFileSync(TOKEN_FILE, TOKEN + '\n', { mode: 0o600 }); } catch {}
}

// ---------- tạo voice một lần bấm: gọi bản dùng chung ../voice-chung/voice.py (gửi → Colab GPU → trả máy → nhận về đúng thư mục) ----------
// Tắt cho một dự án: "voice": false trong config.json; đổi mã dự án của voice-chung: "voiceKey": "…"
const VOICE_PY = path.resolve(HERE, '..', 'voice-chung', 'voice.py');
const VOICE_MAP = { ea: ['ea', '{video}'], ccyt: ['cc', '{name}'], dsvc: ['dsvc', '{voiceArg}'] };   // adapter → [mã trong voice-chung/du-an.json, tên video truyền cho voice_job.py]
function voiceActions(p) {
  const m = VOICE_MAP[p.adapter];
  if (p.voice === false || !m || !fs.existsSync(VOICE_PY)) return [];
  const base = ['python3', VOICE_PY, p.voiceKey || m[0]], A = (id, name, desc, extra, o = {}) => ({ id, group: 'voice', when: 'voice', name, desc, cmd: [...base, ...extra], ...o });
  return [
    A('voice-tao', 'Tạo voice', 'Gửi lời lên Drive → cấp máy Colab GPU → tạo voice (chỉ đoạn lời mới/đã đổi) → trả máy → tự chép voice về đúng thư mục của video.', [m[1], '--khong-hoi'], { primary: true }),
    A('voice-lam-lai', 'Tạo lại toàn bộ', 'Như Tạo voice nhưng tạo lại mọi đoạn, kể cả đoạn lời không đổi (voice cũ được cất vào _cu/).', [m[1], '--khong-hoi', '--lam-lai']),
    A('voice-nhan', 'Chỉ nhận về', 'Colab đã tạo xong từ trước: chỉ chép voice từ Drive về thư mục của video.', [m[1], '--khong-hoi', '--chi-nhan']),
    ...(p.adapter === 'dsvc' ? [{ id: 'voice-hieu-chinh', group: 'voice', when: 'tp', name: 'Hiệu chỉnh giọng', desc: 'Đo tốc độ mọi giọng (Mẹ, Ba, các giọng trong nhan-vat-tieu-pham) trên Colab rồi ghi vào channel.json. Phải làm trước khi tạo voice tiểu phẩm có giọng chưa hiệu chỉnh.', cmd: [...base, '--hieu-chinh', '--khong-hoi'] }] : []),
    { id: 'voice-tra-may', group: 'voice', when: 'voice', name: 'Trả máy Colab', desc: 'Trả máy Colab còn treo (khi lần chạy trước bị tắt ngang) để ngừng tốn đơn vị điện toán.', cmd: ['python3', VOICE_PY, '--tra-may'] },
  ];
}
const PROJECTS = CFG.projects.map(p => ({ ...p, abs: path.resolve(HERE, p.root) })).map(p => ({ ...p, actions: [...(p.actions || []), ...voiceActions(p)] }));
const PROJ = Object.fromEntries(PROJECTS.map(p => [p.id, p]));

// ---------- tiện ích đọc file ----------
const readJSON = async f => { try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch { return null; } };
const exists = async f => { try { await fsp.access(f); return true; } catch { return false; } };
const mtime = async f => { try { return (await fsp.stat(f)).mtimeMs; } catch { return 0; } };
async function dirs(d) {
  try { return (await fsp.readdir(d, { withFileTypes: true })).filter(e => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_')).map(e => e.name).sort(); }
  catch { return []; }
}
async function files(d, re) {
  try { return (await fsp.readdir(d, { withFileTypes: true })).filter(e => e.isFile() && re.test(e.name)).map(e => e.name).sort(); }
  catch { return []; }
}
const IMG = /\.(jpe?g|png|webp|gif)$/i, MP4 = /\.(mp4|mov|webm)$/i, DOC = /\.(md|json|txt|srt)$/i;
const rel = (root, f) => path.relative(root, f).split(path.sep).join('/');

async function mediaIn(root, dir, { thumbRe = /thumb|bia|cover/i, deep = ['thumbnails', 'shorts', 'shorts/covers', 'render'] } = {}) {
  const thumbs = [], videos = [];
  const scan = async (d) => {
    for (const f of await files(d, IMG)) if (thumbRe.test(f)) thumbs.push(rel(root, path.join(d, f)));
    for (const f of await files(d, MP4)) videos.push(rel(root, path.join(d, f)));
  };
  await scan(dir);
  for (const s of deep) await scan(path.join(dir, s));
  return { thumbs: thumbs.slice(0, 8), videos: videos.slice(0, 8) };
}
async function docsIn(root, dir) { return (await files(dir, DOC)).map(f => rel(root, path.join(dir, f))); }

// tên playlist hiển thị: ưu tiên nameVI/nameEN trong playlist.json, không có thì làm đẹp từ id thư mục
const prettyPl = id => { const t = String(id || '').replace(/^\d{4}-\d{2}-\d{2}[-_]/, '').replace(/^\d+[-_]/, '').replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : String(id || ''); };

// ---------- bộ đọc từng dự án ----------
const APPROVAL_AFTER = { outline: 'K2', script_vi: 'K3', script: 'K3', hoat_canh: 'K4h', storyboard: 'K5', titles: 'K1' };
function kStages(blocks, order) {
  const keys = order.filter(k => blocks?.[k]).concat(Object.keys(blocks || {}).filter(k => !order.includes(k)));
  return keys.map(k => ({ id: k, label: k, status: blocks[k].status || 'pending', note: blocks[k].note || '' }));
}
function kWaiting(st) {
  const w = [];
  for (const [k, v] of Object.entries(st.approvals || {})) {
    const after = APPROVAL_AFTER[k];
    if (v !== 'approved' && (!after || st.blocks?.[after]?.status === 'done')) w.push('Chờ duyệt: ' + k);
  }
  if (st.manual?.status === 'waiting' && st.next !== 'xong') w.push('Chờ việc tay (VIEC-CAN-LAM.md)');
  return w;
}

function kGates(st) {
  return Object.entries(st.approvals || {}).filter(([k, v]) => v !== 'approved' && (!APPROVAL_AFTER[k] || st.blocks?.[APPROVAL_AFTER[k]]?.status === 'done')).map(([k]) => k);
}

// ---------- trạng thái chi tiết The Empirical Ascetic ----------
const AUD_EXT = /\.(wav|mp3|m4a|flac|aac)$/i;
const EA_ORDER = ['K2', 'K3', 'K3b', 'K4', 'K4h', 'K5', 'K6'];   // K4h = hoạt cảnh tự vẽ (video cũ chưa có khối này coi như bỏ qua); K5s (soát storyboard) nằm trong K5
const EA_GATE = { K3: 'outline', K3b: 'script_vi', K4: 'script_vi', K4h: 'script_vi', K6: 'storyboard' };     // khối cần cổng duyệt trước khi chạy
const EA_GATE_FROM = { outline: 'K2', script_vi: 'K3', hoat_canh: 'K4h', storyboard: 'K5' };                 // cổng duyệt do khối nào tạo ra
const EA_GATE_VI = { outline: 'đề cương', script_vi: 'kịch bản', hoat_canh: 'hoạt cảnh', storyboard: 'storyboard', kieu_hinh: 'kiểu hình' };
async function audioCount(dir) {
  const txt = await files(dir, /^(voice_\d+|S\d+)\.txt$/i);
  const aud = new Set((await files(dir, AUD_EXT)).map(f => f.replace(/\.[^.]+$/, '').toLowerCase()));
  return { need: txt.length, have: txt.filter(t => aud.has(t.replace(/\.txt$/i, '').toLowerCase())).length };
}
async function eaReady(root, dir, v) {
  const voice = await audioCount(path.join(dir, 'data'));
  let aiNeed = [], aiHave = 0;
  try {
    const txt = await fsp.readFile(path.join(dir, 'prompt-anh-ai.txt'), 'utf8');
    aiNeed = [...new Set([...txt.matchAll(/\|\s*([\w.\-]+\.(?:png|jpe?g|webp))\s*$/gim)].map(m => m[1]))];
    for (const f of aiNeed) if (await exists(path.join(root, 'public', 'media', 'ai_generation', f))) aiHave++;
  } catch {}
  const tuLieu = await exists(path.join(root, 'assets', v, 'tai-ve.json')) || await exists(path.join(root, 'assets', v, 'ban-quyen.json'));
  const needTuLieu = await exists(path.join(dir, 'tu-lieu.json'));
  const shortsVoice = await audioCount(path.join(dir, 'data', 'shorts'));
  return { voice, ai: { need: aiNeed.length, have: aiHave }, tuLieu: !needTuLieu || tuLieu, shortsVoice };
}
// số hoạt cảnh trong hoat-canh.json và số cảnh đã có clip xem thử (out/<playlist>/<video>/hoat-canh/H##-*.mp4; chấp nhận cả out/<video>/ do có lượt ghi nhầm chỗ)
async function eaClipCount(root, dir, pl, v) {
  const sids = ((await readJSON(path.join(dir, 'hoat-canh.json')))?.scenes || []).map(x => x.sid).filter(Boolean);
  const have = new Set();
  for (const hc of [path.join(root, 'out', pl, v, 'hoat-canh'), path.join(root, 'out', v, 'hoat-canh')])
    for (const f of await files(hc, MP4)) { const m = /^(H\d+)/.exec(f); if (m) have.add(m[1]); }
  return { total: sids.length, built: sids.filter(x => have.has(x)).length };
}
async function eaStatus(root, dir, pl, v, st, shorts, isDone, live = true, queued = false) {
  const B = st.blocks || {}, A = st.approvals || {};
  const stat = b => (B[b] && B[b].status) || (b === 'K4h' ? 'skipped' : 'pending');
  const S = (block, text, kind, extra = {}) => ({ block, text, kind, ...extra });   // kind: run | err | wait | todo | ready | done
  if (isDone) return S('', 'Xong', 'done');
  const running = EA_ORDER.find(b => stat(b) === 'running');
  // khối ghi "running" nhưng không có lệnh nào đang xử lý video này và file trạng thái đã lâu không đổi → phiên bị ngắt giữa chừng, không phải đang chạy
  // K4h đợt 1: đã dựng clip thành phần cốt lõi, chưa có bản soát, không có lệnh nào đang xử lý → đang chờ người duyệt kiểu hình
  if (running === 'K4h' && !queued) {
    // K4h đợt 1: đã dựng (và có thể đã soát) clip của thành phần cốt lõi, còn cảnh trong hoat-canh.json chưa có clip, không có lệnh nào đang xử lý
    // → đang chờ người duyệt KIỂU HÌNH, không phải bị dừng giữa chừng. (sửa 2026-12-12: đợt 1 nay có cả lượt soát nên không còn dựa vào việc thiếu review-hoat-canh.json)
    const k = await eaClipCount(root, dir, pl, v);
    if (k.built && k.built < k.total)
      return S('K4h', `chờ duyệt kiểu hình (đợt 1): mới dựng ${k.built}/${k.total} cảnh — xem clip rồi bấm Duyệt (dựng nốt), hoặc gửi lệnh “sửa …”`, 'wait', { gate: 'kieu_hinh' });
  }
  if (running && !live) return S(running, 'bị dừng giữa chừng (trạng thái “đang chạy” cũ) — bấm Tiếp để chạy lại', 'todo');
  if (running) return S(running, 'đang chạy', 'run');
  const failed = EA_ORDER.find(b => stat(b) === 'failed');
  if (failed) return S(failed, 'lỗi — cần chạy lại', 'err');
  const nxt = EA_ORDER.find(b => !['done', 'skipped'].includes(stat(b)));
  if (!nxt) return S('', 'Xong', 'done');
  let gate = EA_GATE[nxt];
  if (nxt === 'K5' && stat('K4h') === 'done') gate = 'hoat_canh';   // có hoạt cảnh thì phải duyệt trước khi dựng storyboard
  if (gate && A[gate] !== 'approved') {
    const from = EA_GATE_FROM[gate];
    if (A[gate] === 'rejected') return S(from, `cần sửa ${EA_GATE_VI[gate]} (đã yêu cầu sửa)`, 'todo');
    if (gate === 'hoat_canh') {
      // K4h ghi "done" sau đợt 1 (mới dựng thành phần cốt lõi) → chưa phải lúc duyệt cả tập: đếm cảnh trong hoat-canh.json đã có clip.
      // Còn cảnh chưa có clip thì nút Duyệt là duyệt KIỂU HÌNH (Claude dựng nốt các cảnh còn lại), không phải khoá mọi cảnh. (lỗi tập 13, 2026-12-09)
      const k = await eaClipCount(root, dir, pl, v), sids = { length: k.total }, built = k.built;
      if (sids.length && built < sids.length)
        return S('K4h', `chờ duyệt kiểu hình (đợt 1): mới dựng ${built}/${sids.length} cảnh — Duyệt = dựng nốt các cảnh còn lại`, 'wait', { gate: 'kieu_hinh' });
    }
    // storyboard: K5 xong nhưng chưa duyệt
    return S(from, `chờ duyệt ${EA_GATE_VI[gate]}`, 'wait', { gate });
  }
  if (nxt === 'K5') {
    const r = await eaReady(root, dir, v), miss = [];
    if (r.voice.need && r.voice.have < r.voice.need) miss.push(`voice ${r.voice.have}/${r.voice.need}`);
    if (r.ai.need && r.ai.have < r.ai.need) miss.push(`ảnh AI ${r.ai.have}/${r.ai.need}`);
    if (!r.tuLieu) miss.push('tư liệu');
    const sv = r.shortsVoice.need && r.shortsVoice.have < r.shortsVoice.need ? `voice Shorts ${r.shortsVoice.have}/${r.shortsVoice.need}` : '';
    if (miss.length) return S('K5', `chờ ${miss.join(', ')}`, 'wait', { missing: miss, note: sv });
    return S('K5', 'đủ voice & ảnh — chờ chạy storyboard', 'ready', { note: sv ? `còn thiếu ${sv} (trước khi dựng Shorts)` : '' });
  }
  if (nxt === 'K6') {
    const mp4 = (await files(path.join(root, 'out', pl, v), MP4)).filter(f => f.startsWith(v));
    if (!mp4.length) return S('K5', 'storyboard đã duyệt — chờ render', 'ready');
    if (shorts && shorts.list.length && stat('K3b') !== 'skipped' && shorts.built < shorts.list.length) {
      const r = await audioCount(path.join(dir, 'data', 'shorts'));
      if (r.need && r.have < r.need) return S('K5', `chờ voice Shorts ${r.have}/${r.need}`, 'wait');
      return S('K5', `chờ dựng Shorts ${shorts.built}/${shorts.list.length}`, 'ready');
    }
  }
  return S(nxt, 'chờ chạy', 'ready');
}

const ADAPTERS = {
  // The Empirical Ascetic: inputs|hoan-thanh/<playlist>/<video>/trang-thai.json
  async ea(p) {
    const root = p.abs, items = [], plName = {}, plAt = {};
    // video đang có lệnh trong hàng chờ/đang xử lý (ctl.mjs chỉ xoá dòng khi xong)
    const inQueue = new Set((await tailLines(CTL_FILE, 200)).map(l => { const c = l.split(' | '); return c[2] === p.id ? c[3] : ''; }).filter(Boolean));
    for (const base of ['inputs', 'hoan-thanh']) for (const pl of await dirs(path.join(root, base))) for (const v of await dirs(path.join(root, base, pl))) {
      if (!(pl in plName)) { const pj = await readJSON(path.join(root, base, pl, 'playlist.json')) || await readJSON(path.join(root, 'inputs', pl, 'playlist.json')) || {}; plName[pl] = pj.nameVI || pj.nameEN || prettyPl(pl); plAt[pl] = Date.parse(pj.createdAt || '') || (pl.match(/^\d{4}-\d{2}-\d{2}/) ? Date.parse(pl.slice(0, 10)) : 0); }
      const dir = path.join(root, base, pl, v), stf = path.join(dir, 'trang-thai.json');
      const st = await readJSON(stf); if (!st) continue;
      const brief = await readJSON(path.join(dir, 'brief.json')) || {};
      const outline = await readJSON(path.join(dir, 'outline.json')) || {};
      const t0 = (outline.titles || [])[0] || {};
      const m = await mediaIn(root, path.join(root, 'out', pl, v));
      const sj = await readJSON(path.join(dir, 'shorts.json'));
      let shorts = null;
      if (sj && Array.isArray(sj.shorts)) {
        const built = await files(path.join(root, 'out', pl, v, 'shorts'), MP4), sImgs = await files(path.join(root, 'out', pl, v, 'shorts'), IMG);
        shorts = { list: sj.shorts.map(x => ({ id: x.id, title: x.tieuDe || '', voice: x.voice || '', state: x.trangThai || '',
          built: built.find(f => f.endsWith(`-${x.id}.mp4`)) ? `out/${pl}/${v}/shorts/` + built.find(f => f.endsWith(`-${x.id}.mp4`)) : '',
          thumb: sImgs.find(f => f.includes(`-${x.id}_thumb.`)) ? `out/${pl}/${v}/shorts/` + sImgs.find(f => f.includes(`-${x.id}_thumb.`)) : '' })) };
        shorts.built = shorts.list.filter(x => x.built).length;
      }
      const isDone = base === 'hoan-thanh' || st.next === 'xong';
      const live = inQueue.has(v) || (Date.now() - (await mtime(stf)) < 20 * 60e3);   // hoặc phiên chat đang ghi trạng thái trong 20 phút gần đây
      const status = await eaStatus(root, dir, pl, v, st, shorts, isDone, live, inQueue.has(v));
      const stages = kStages(st.blocks, ['K1', 'K2', 'K3', 'K3b', 'K4', 'K4h', 'K5', 'K6']);
      for (const g of stages) if (g.id === status.block && (g.status !== 'running' || status.kind === 'todo' || status.kind === 'wait') && g.status !== 'failed')
        g.status = status.kind === 'wait' ? 'waiting' : status.kind === 'todo' ? 'failed' : g.status === 'done' ? 'done' : 'current';
      items.push({
        id: v, group: pl, playlist: pl, playlistName: plName[pl], playlistAt: plAt[pl] || 0, folder: rel(root, dir), video: `${pl}/${v}`, shorts, status,
        title: brief.packaging?.titleEN || t0.en || v, subtitle: t0.vi || '',
        done: isDone, running: status.kind === 'run',
        stages,
        approvals: st.approvals || {}, next: st.next || '',
        gates: status.kind === 'wait' && status.gate ? [status.gate] : [],
        waiting: status.kind === 'wait' || status.kind === 'todo' ? [`${status.block} · ${status.text}`] : [],
        warn: status.kind === 'err' ? `${status.block} lỗi` : (status.note || ''),
        ...m, docs: await docsIn(root, dir), updatedAt: await mtime(stf),
      });
    }
    return items;
  },
  // Cosmic Chortle: kenh/trang-thai.json (episodes) + video/<id> | hoan-thanh/<playlist>/<id>
  async ccyt(p) {
    const root = p.abs, items = [];
    const stf = path.join(root, 'kenh', 'trang-thai.json');
    const st = await readJSON(stf) || {}; const up = await mtime(stf);
    const eps = { ...(st.episodes || {}) };
    const inQ = new Set((await tailLines(CTL_FILE, 200)).map(l => { const c = l.split(' | '); return c[2] === p.id ? c[3] : ''; }).filter(Boolean));
    for (const id of await dirs(path.join(root, 'video'))) if (!eps[id]) eps[id] = { planned: true };
    for (const [id, ep] of Object.entries(eps)) {
      let dir = path.join(root, 'video', id);
      if (!(await exists(dir)) && ep.playlist) dir = path.join(root, 'hoan-thanh', ep.playlist, id);
      const has = await exists(dir);
      const brief = await readJSON(path.join(dir, 'brief.json')) || {};
      const t0 = (brief.titles || [])[0] || {};
      let m = await mediaIn(root, path.join(root, 'outs', id));
      if (!m.videos.length && !m.thumbs.length && ep.playlist) m = await mediaIn(root, path.join(root, 'out', ep.playlist, id));   // bản dựng xong nằm ở out/<playlist>/<id>
      // khối "running" chỉ đáng tin khi có lệnh trong hàng chờ hoặc file trạng thái vừa được ghi (20 phút); ngược lại là phiên bị ngắt
      const live = inQ.has(id) || (Date.now() - up < 20 * 60e3);
      // K1 (playlist: tiêu đề + thứ tự) là khối của cả playlist, ghi ở st.playlists[<playlist>], không nằm trong từng tập.
      // Tập có next = K1 nghĩa là đang chờ K1 của playlist: hoặc chưa chạy, hoặc đã xong và chờ duyệt cổng "titles".
      const plSt = ep.playlist ? (st.playlists || {})[ep.playlist] : null;
      const k1 = plSt?.blocks?.K1 || null, k1Done = k1?.status === 'done';
      const titlesWait = !ep.planned && ep.next !== 'xong' && k1Done && plSt?.approvals?.titles !== undefined && plSt.approvals.titles !== 'approved';
      const plDoc = ep.playlist && await exists(path.join(root, 'kenh', 'playlists', ep.playlist + '.md')) ? `kenh/playlists/${ep.playlist}.md` : '';
      const stg = ep.planned ? [] : [...(k1 ? [{ id: 'K1', label: 'K1', status: titlesWait ? 'waiting' : (k1.status || 'pending'), note: k1.note || '' }] : []), ...kStages(ep.blocks, ['K2', 'K3', 'K4', 'K5', 'K6', 'K7'])];
      const hasRun = stg.some(g => g.status === 'running');
      let staleWarn = '';
      if (hasRun && !live) { for (const g of stg) if (g.status === 'running') g.status = 'failed'; staleWarn = 'bị dừng giữa chừng (trạng thái “đang chạy” cũ) — bấm Tiếp để chạy lại'; }
      items.push({
        running: hasRun && live,
        id, group: ep.playlist || '', playlist: ep.playlist || '', playlistName: ep.playlist ? prettyPl(ep.playlist) : '', playlistAt: ep.playlist && /^\d{4}-\d{2}-\d{2}/.test(ep.playlist) ? Date.parse(ep.playlist.slice(0, 10)) || 0 : 0, folder: has ? rel(root, dir) : '',
        title: t0.en || id, subtitle: brief.question || '',
        done: ep.next === 'xong', planned: !!ep.planned,
        stages: stg,
        approvals: { ...(plSt?.approvals?.titles !== undefined ? { titles: plSt.approvals.titles } : {}), ...(ep.approvals || {}) }, next: ep.planned ? 'chưa bắt đầu' : (ep.next || ''),
        gates: ep.planned ? [] : titlesWait ? ['titles'] : kGates(ep),
        waiting: ep.planned ? [] : titlesWait ? [`K1 xong · chờ duyệt tiêu đề & thứ tự playlist${plDoc ? ' (' + plDoc + ')' : ''}`] : kWaiting(ep), warn: staleWarn,
        ...m, docs: [...(titlesWait && plDoc ? [plDoc] : []), ...(has ? await docsIn(root, dir) : [])], updatedAt: has ? Math.max(up, await mtime(dir)) : up,
      });
    }
    return items;
  },
  // Đọc sách với con v2: sessions/<id>/state.json + agent/flows.json
  async dsvc(p) {
    const root = p.abs, items = [];
    const flows = (await readJSON(path.join(root, 'agent', 'flows.json')))?.flows || {};
    for (const sid of await dirs(path.join(root, 'sessions'))) {
      const sdir = path.join(root, 'sessions', sid), stf = path.join(sdir, 'state.json');
      const st = await readJSON(stf); if (!st) continue;
      const fl = flows[st.luong] || [];
      const fin = st.stepId === 'xong';
      const stages = fl.map((f, i) => ({
        id: f.id, label: f.id, type: f.type,
        status: fin || i < st.step ? 'done' : i === st.step ? (st.active ? 'running' : 'current') : 'pending',
      }));
      const cur = fl[st.step];
      const waiting = [];
      if (!fin && cur && (cur.type === 'duyet' || cur.type === 'cho')) waiting.push((cur.type === 'duyet' ? 'Chờ duyệt: ' : 'Chờ: ') + cur.id);
      const v = st.vars || {};
      let folder = '', m = { thumbs: [], videos: [] }, docs = await docsIn(root, sdir);
      if (v.folder) {
        for (const b of ['inputs', 'hoan-thanh']) if (await exists(path.join(root, b, v.folder))) { folder = `${b}/${v.folder}`; break; }
        const o = await mediaIn(root, path.join(root, 'out', v.folder), { thumbRe: /./ });
        const yt = await mediaIn(root, path.join(root, 'youtube', 'videos', v.folder), { thumbRe: /thumb|cover/i });
        m = { thumbs: yt.thumbs.concat(o.thumbs).slice(0, 8), videos: o.videos.concat(yt.videos).slice(0, 8) };
        if (folder) docs = docs.concat(await docsIn(root, path.join(root, folder)));
      }
      items.push({
        id: sid, group: st.luong || '', folder: folder || rel(root, sdir),
        title: v.title || v.topic || sid, subtitle: v.title && v.topic && v.topic !== v.title ? v.topic : '',
        done: fin, stages, approvals: st.duyet || {}, next: fin ? 'xong' : (st.stepId || ''),
        gates: !fin && cur && cur.type === 'duyet' ? [cur.id] : [],
        waiting, warn: fin ? '' : (st.su_co?.note || ''), running: !!st.active,
        ...m, docs, updatedAt: await mtime(stf),
      });
    }
    items.push(...await dsvcTieuPham(root));
    return items;
  },
};

// ---------- tiểu phẩm của Đọc sách với con: tieu-pham/<thư-mục>/ (đang làm) và tieu-pham/_hoan-thanh/<thư-mục>/ (đã xong) ----------
// Trạng thái tính từ file có thật, giống scripts/tieu_pham.py: kich-ban → cho-voice → du-voice → da-dan-canh → da-dung → xong.
const TP_STEPS = ['kich-ban', 'cho-voice', 'du-voice', 'da-dan-canh', 'da-dung', 'xong'];
const TP_VI = { 'kich-ban': 'Kịch bản', 'cho-voice': 'Chờ voice', 'du-voice': 'Đủ voice', 'da-dan-canh': 'Dàn cảnh', 'da-dung': 'Đã dựng', xong: 'Xong' };
const TP_LINE = /^\s*([a-z0-9][a-z0-9-]*)_(\d+)\s*(?:\[([a-z0-9-]+)\])?\s*:\s*(.+?)\s*$/;
async function tpVoiceLines(dir) {
  let t = ''; try { t = await fsp.readFile(path.join(dir, 'kich-ban.md'), 'utf8'); } catch { return []; }
  const m = /^##\s*Bản đọc voice[\s\S]*?```[^\n]*\n([\s\S]*?)```/m.exec(t);
  return m ? m[1].split('\n').map(l => TP_LINE.exec(l)).filter(Boolean).map(x => `${x[1]}_${x[2]}`) : [];
}
// câu giao việc cho Claude khi bấm ▶ Chạy bước trên thẻ tiểu phẩm (tiểu phẩm chưa có skill điều phối: câu lệnh tự mô tả đủ việc)
function tpAsk(it, step) {
  const d = it.folder, n = d.split('/').pop();
  const head = `Tiểu phẩm ${n} của kênh Đọc sách với con (thư mục ${d}, bước kế tiếp: ${step.replace(/-/g, '_')}). KHÔNG dùng skill điều phối video thường. Đọc trước tieu-pham/README.md và phần đầu scripts/tieu_pham.py. `;
  const tail = ' Không sửa lời thoại, không tạo lại voice, không đụng tới tiểu phẩm hay video khác. Xong chạy python3 scripts/tieu_pham.py list. Trả lời ngắn: đã làm gì, file nào, chỗ chưa chắc.';
  if (step === 'da-dan-canh') return head + `Voice đã đủ (${d}/voice/<mã dòng>.wav). Việc: DÀN CẢNH. Đọc ${d}/kich-ban.md (mục Dàn dựng, bảng Kịch bản, Bản đọc voice), kiểu SkitTimeline trong src/tieu-pham/Skit.tsx và một canh.json mẫu nếu có (tìm tieu-pham/*/thu-pha-a/canh.json). Viết ${d}/canh.json cho TOÀN BỘ các dòng của Bản đọc voice: đúng thứ tự, mỗi dòng một mục với mã dòng trùng tên file voice, khung và biểu cảm lấy từ bảng Kịch bản; chỉ dùng biểu cảm có file trong nhan-vat-tieu-pham/<nhân-vật>/bieu-cam-34/ và khung mà Skit.tsx hỗ trợ (thiếu thì chọn cái gần nhất và ghi rõ trong câu trả lời). Rồi chạy python3 scripts/tieu_pham.py timeline ${d}. Chưa dựng video.` + tail;
  if (step === 'da-dung') return head + `Đã có ${d}/canh.json và timeline.json. Việc: DỰNG VIDEO 9:16 bằng Remotion với src/tieu-pham/Skit.tsx từ timeline.json → out/tieu-pham/${n}/${n}.mp4 (chạy lại python3 scripts/tieu_pham.py timeline ${d} trước nếu voice mới hơn timeline; composition chưa đăng ký trong src/Root.tsx thì đăng ký thêm, không đổi composition khác). Dựng xong cắt 4 khung (đầu, 1/3, 2/3, cuối) và xem: đúng nhân vật, miệng có nhép, chữ không tràn; có lỗi thì sửa rồi dựng lại, tối đa 2 lần.` + tail;
  return head + `Video đã dựng ở out/tieu-pham/${n}/${n}.mp4. Việc: HOÀN TẤT. Viết ${d}/mo-ta.md (mô tả bài đăng theo giọng kênh trong channels/doc-sach-voi-con/, kèm hashtag), rồi chạy python3 scripts/tieu_pham.py hoan-thanh ${n}.` + tail;
}
async function dsvcTieuPham(root) {
  const items = [], base = path.join(root, 'tieu-pham');
  for (const [parent, done] of [[base, false], [path.join(base, '_hoan-thanh'), true]]) {
    for (const name of await dirs(parent)) {
      if (name.startsWith('_')) continue;
      const dir = path.join(parent, name);
      const meta = await readJSON(path.join(dir, 'tieu-pham.json'));
      const hasScript = await exists(path.join(dir, 'kich-ban.md'));
      if (!meta && !hasScript) continue;
      const lines = await tpVoiceLines(dir);
      let have = 0; for (const l of lines) if (await exists(path.join(dir, 'voice', l + '.wav'))) have++;
      const outDir = path.join(root, 'out', 'tieu-pham', name), mp4 = await exists(path.join(outDir, name + '.mp4'));
      const canh = await exists(path.join(dir, 'canh.json')), full = lines.length > 0 && have === lines.length;
      const st = done ? 'xong' : mp4 ? 'da-dung' : canh && full ? 'da-dan-canh' : full ? 'du-voice' : lines.length ? 'cho-voice' : 'kich-ban';
      const at = TP_STEPS.indexOf(st);
      const m = await mediaIn(root, outDir, { thumbRe: /./ });
      const next = { 'kich-ban': 'viết mục “Bản đọc voice” trong kich-ban.md', 'cho-voice': 'tạo voice', 'du-voice': 'dàn cảnh (canh.json)', 'da-dan-canh': 'dựng video', 'da-dung': 'viết mo-ta.md rồi chạy tieu_pham.py hoan-thanh' }[st] || '';
      items.push({
        id: 'tp_' + name, tp: true, voiceArg: 'tp:' + name, group: 'tieu-pham', playlist: 'tieu-pham', playlistName: 'Tiểu phẩm', folder: rel(root, dir),
        title: meta?.title || name, subtitle: 'Tiểu phẩm',
        done, stages: TP_STEPS.map((id, i) => ({ id, label: TP_VI[id], status: done || i < at ? 'done' : i === at ? 'current' : 'pending' })),
        approvals: {}, next: { 'du-voice': 'da-dan-canh', 'da-dan-canh': 'da-dung', 'da-dung': 'xong' }[st] || '', gates: [], waiting: [], warn: '', running: false,   // next = bước mà nút ▶ sẽ giao cho Claude (xem tpAsk); chờ voice thì dùng mục 🎙 Voice
        status: done ? { block: '', text: 'Xong', kind: 'done' } : { block: 'tiểu phẩm', text: st === 'cho-voice' ? `chờ voice ${have}/${lines.length}` : TP_VI[st], kind: st === 'cho-voice' ? 'wait' : st === 'da-dung' ? 'ready' : 'todo', note: next ? 'việc kế: ' + next : '' },
        tpVoice: lines.length ? { need: lines.length, have, shorts: { need: 0, have: 0 } } : null,
        thumbs: m.thumbs.slice(0, 8), videos: m.videos.slice(0, 8), docs: await docsIn(root, dir),
        updatedAt: Math.max(await mtime(path.join(dir, 'kich-ban.md')), await mtime(path.join(dir, 'voice')), await mtime(path.join(dir, 'canh.json')), await mtime(path.join(outDir, name + '.mp4'))),
      });
    }
  }
  return items;
}

async function commandsOf(p) {
  const out = [];
  for (const d of ['', ...(p.extraCommandDirs || [])]) for (const f of await files(path.join(p.abs, d), /\.command$/)) {
    const r = d ? `${d}/${f}` : f;
    let desc = '';
    try { desc = (await fsp.readFile(path.join(p.abs, r), 'utf8')).split('\n').slice(1, 4).filter(l => l.startsWith('#')).map(l => l.replace(/^#\s?/, '')).join(' '); } catch {}
    out.push({ file: r, name: f.replace(/\.command$/, ''), desc });
  }
  return out;
}

// ---------- ảnh cần tạo (prompt | tên-file) và thư viện ảnh của từng dự án ----------
// EA : <video>/prompt-anh-ai.txt          → public/media/ai_generation/
// CC : <tập>/flow-prompts.md               → kenh/library/flow/   (+ <tên>.txt chứa prompt, theo rule/10)
// DS : <thư-mục>/prompts_hinh.md + hinh.json → thu-vien-hinh/ (profile chibi-video → thu-vien-hinh/chibi/)
//      + ảnh Canva: mục hinh.json có nguon: canva (prompt + link trong mục đó hoặc canva_links.md), người tải từ link rồi thả vào
const IMG_CFG = {
  ea:   { promptFile: 'prompt-anh-ai.txt', lib: () => 'public/media/ai_generation' },
  ccyt: { promptFile: 'flow-prompts.md',   lib: () => 'kenh/library/flow', sidecar: true },
  dsvc: { promptFile: 'prompts_hinh.md',   lib: prof => prof === 'chibi-video' ? 'thu-vien-hinh/chibi' : 'thu-vien-hinh', libs: ['thu-vien-hinh', 'thu-vien-hinh/chibi'] },
};
const IMG_NAME = /^[\w][\w.\-]*\.(?:png|jpe?g|webp)$/i;
async function imageList(p, it) {
  const c = IMG_CFG[p.adapter]; if (!c || !it.folder) return null;
  const dir = path.join(p.abs, it.folder);
  let txt = ''; try { txt = await fsp.readFile(path.join(dir, c.promptFile), 'utf8'); } catch { if (p.adapter !== 'dsvc') return null; }
  const prof = {}; let hj = null;
  if (p.adapter === 'dsvc') { hj = await readJSON(path.join(dir, 'hinh.json')); if (Array.isArray(hj)) for (const h of hj) if (h && h.file) prof[h.file] = h.profile || 'butve-video'; }
  const seen = new Set(), list = [];
  for (const line of txt.split(/\r?\n/)) {
    const m = /^(.*\S)\s*\|\s*([\w.\-]+\.(?:png|jpe?g|webp))\s*$/i.exec(line.trim());
    if (!m || seen.has(m[2])) continue; seen.add(m[2]);
    const lib = c.lib(prof[m[2]]), f = `${lib}/${m[2]}`;
    let st = null; try { st = await fsp.stat(path.join(p.abs, f)); } catch {}
    list.push({ file: m[2], prompt: m[1].replace(/^[-*\d.\s]+(?=\S)/, ''), lib, path: f, have: !!st, mtime: st ? st.mtimeMs : 0 });
  }
  const nPrompt = list.length;
  if (Array.isArray(hj)) {                             // ảnh Canva của Đọc sách với con: không nằm trong prompts_hinh.md
    const links = {};
    try { for (const l of (await fsp.readFile(path.join(dir, 'canva_links.md'), 'utf8')).split(/\r?\n/)) { const m = /^\s*([\w.\-]+\.(?:png|jpe?g|webp))\s+—\s+(https?:\/\/\S+)/i.exec(l); if (m) links[m[1]] = m[2]; } } catch {}
    for (const h of hj) {
      if (!h || h.nguon !== 'canva' || !h.file || !IMG_NAME.test(h.file) || seen.has(h.file)) continue; seen.add(h.file);
      const lib = c.lib(prof[h.file]), f = `${lib}/${h.file}`;
      let st = null; try { st = await fsp.stat(path.join(p.abs, f)); } catch {}
      list.push({ file: h.file, prompt: h.prompt || h.canh || '', lib, path: f, have: !!st, mtime: st ? st.mtimeMs : 0, src: 'canva', url: (h.canva && h.canva.url) || links[h.file] || '' });
    }
  }
  if (!list.length) return null;
  return { lib: [...new Set(list.map(x => x.lib))].join(', '), promptFile: nPrompt ? `${it.folder}/${c.promptFile}` : `${it.folder}/hinh.json`, canva: list.length - nPrompt, list, need: list.length, have: list.filter(x => x.have).length };
}
// lưu ảnh tải lên: đổi định dạng nếu đuôi khác (sips trên Mac, PIL nếu có), giữ bản cũ ở <lib>/_cu/
async function saveImage(p, libRel, name, buf, srcName, prompt) {
  if (!IMG_NAME.test(name)) throw new Error('tên ảnh không hợp lệ: ' + name);
  const libAbs = safe(p, libRel); if (!libAbs) throw new Error('thư viện không hợp lệ');
  await fsp.mkdir(libAbs, { recursive: true });
  const dest = path.join(libAbs, name);
  const want = path.extname(name).toLowerCase().replace('jpeg', 'jpg'), got = (path.extname(srcName || '') || want).toLowerCase().replace('jpeg', 'jpg');
  const tmpIn = path.join(os.tmpdir(), `sb-up-${Date.now()}-${Math.random().toString(36).slice(2)}${got}`);
  const tmpOut = dest + '.tmp' + want;
  await fsp.writeFile(tmpIn, buf);
  let converted = false;
  try {
    if (got === want) await fsp.copyFile(tmpIn, tmpOut);
    else {
      const fmt = { '.jpg': 'jpeg', '.png': 'png', '.webp': 'webp' }[want];
      const run = (bin, args) => new Promise((ok, no) => execFile(bin, args, (e) => e ? no(e) : ok()));
      try { await run('sips', ['-s', 'format', fmt, ...(fmt === 'jpeg' ? ['-s', 'formatOptions', '92'] : []), tmpIn, '--out', tmpOut]); }
      catch { await run('python3', ['-c', `from PIL import Image;im=Image.open(${JSON.stringify(tmpIn)});im=im.convert('RGB') if ${JSON.stringify(fmt)}=='jpeg' else im;im.save(${JSON.stringify(tmpOut)},${JSON.stringify(fmt.toUpperCase())},quality=92)`]); }
      converted = true;
    }
    if (fs.existsSync(dest)) {
      const old = path.join(libAbs, '_cu'); await fsp.mkdir(old, { recursive: true });
      await fsp.rename(dest, path.join(old, name.replace(/(\.\w+)$/, `.${new Date().toISOString().replace(/[:.]/g, '-')}$1`)));
    }
    await fsp.rename(tmpOut, dest);
  } finally { fsp.rm(tmpIn, { force: true }).catch(() => {}); fsp.rm(tmpOut, { force: true }).catch(() => {}); }
  if (prompt && IMG_CFG[p.adapter]?.sidecar) await fsp.writeFile(dest.replace(/\.\w+$/, '.txt'), prompt + '\n').catch(() => {});
  return { path: `${libRel}/${name}`, converted };
}
async function rawBody(req, max = 80e6) { const ch = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Error('ảnh quá lớn (> 80 MB)'); ch.push(c); } return Buffer.concat(ch); }

// ---------- link đã đăng (video dài, Shorts, playlist): lưu ở data/links.json, không ghi vào thư mục dự án ----------
const LINKS_FILE = DATA ? path.join(DATA, 'links.json') : null;
const loadLinks = async () => { const j = (LINKS_FILE && await readJSON(LINKS_FILE)) || {}; return { items: j.items || {}, playlists: j.playlists || {} }; };
function cleanUrl(v) {
  let t = String(v ?? '').trim(); if (!t) return '';
  if (t.length > 600) throw new Error('link quá dài');
  if (!/^https?:\/\//i.test(t)) t = 'https://' + t;
  let u; try { u = new URL(t); } catch { u = null; }
  if (!u || !/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || /\s/.test(t)) throw new Error('link không hợp lệ: ' + t.slice(0, 80));
  return u.href;
}
// link có sẵn trong dự án: <root>/urls/*.json (EA: long[].key/url/shorts[]) và <root>/kenh/urls/*.json (Cosmic Chortle: videos[].id/long/shorts[]).
// Bảng tự đọc mỗi lần dựng trạng thái, nên dự án cập nhật file urls là bảng đổi theo; link dán tay trong data/links.json được ưu tiên.
const tryUrl = v => { try { return cleanUrl(v); } catch { return ''; } };
async function projectLinks(p, items) {
  const out = { items: {}, playlists: {}, src: {} };
  const byId = new Map(items.map(i => [i.id, i])), pls = new Set(items.map(i => i.playlist || ''));
  for (const sub of ['urls', 'kenh/urls']) {
    const dir = path.join(p.abs, sub);
    for (const f of (await files(dir, /\.json$/i)).sort()) {
      const j = await readJSON(path.join(dir, f)); if (!j || typeof j !== 'object') continue;
      const vids = Array.isArray(j.long) ? j.long : Array.isArray(j.videos) ? j.videos : [];
      let pl = typeof j.slug === 'string' && pls.has(j.slug) ? j.slug : null;
      for (const v of vids) {
        const id = String((v && (v.key || v.id)) || ''), it = byId.get(id); if (!it) continue;
        if (pl == null && it.playlist) pl = it.playlist;
        const e = { video: tryUrl(typeof v.url === 'string' ? v.url : v.long), shorts: {} };
        (Array.isArray(v.shorts) ? v.shorts : []).forEach((x, i) => {
          const u = tryUrl(x && x.url); if (!u) return;
          let k = String(x.key || x.id || x.kind || 'S' + String(i + 1).padStart(2, '0')).slice(0, 40);
          if (k.startsWith(id + '-')) k = k.slice(id.length + 1);
          if (k && k !== '__proto__') e.shorts[k] = u;
        });
        if (e.video || Object.keys(e.shorts).length) { out.items[id] = e; out.src[id] = sub + '/' + f; }
      }
      const pu = tryUrl(j.url); if (pu && pl) out.playlists[pl] = pu;
    }
  }
  return out;
}
let linksQ = Promise.resolve();
function setLinks(pp, it, b, items = []) {
  const run = async () => {
    if (!LINKS_FILE) throw new Error('không có chỗ lưu link');
    const L = await loadLinks(), key = pp.id + '/' + it.id;
    const A = await projectLinks(pp, items).catch(() => ({ items: {}, playlists: {} })), a = A.items[it.id] || { video: '', shorts: {} };   // chỉ lưu phần khác với link có sẵn trong dự án
    const cur = { video: '', shorts: {}, ...(L.items[key] || {}) };
    if ('video' in b) { cur.video = cleanUrl(b.video); if (cur.video === a.video) cur.video = ''; }
    if (b.shorts && typeof b.shorts === 'object') {
      const sh = {};
      for (const [k, v] of Object.entries(b.shorts).slice(0, 60)) { const id = String(k).trim().slice(0, 40), u = cleanUrl(v); if (id && id !== '__proto__' && u && u !== (a.shorts || {})[id]) sh[id] = u; }
      cur.shorts = sh;
    }
    if (cur.video || Object.keys(cur.shorts).length) L.items[key] = cur; else delete L.items[key];
    if ('playlist' in b) { const pk = pp.id + '/' + (it.playlist || ''), u = cleanUrl(b.playlist); if (u && u !== A.playlists[it.playlist || '']) L.playlists[pk] = u; else delete L.playlists[pk]; }
    if (fs.existsSync(LINKS_FILE)) await fsp.copyFile(LINKS_FILE, LINKS_FILE + '.bak').catch(() => {});
    await fsp.writeFile(LINKS_FILE + '.tmp', JSON.stringify(L, null, 1)); await fsp.rename(LINKS_FILE + '.tmp', LINKS_FILE);
  };
  const r = linksQ.then(run); linksQ = r.catch(() => {}); return r;
}

let STATE = { projects: [], at: 0 }, STATE_JSON = '';
async function buildState() {
  const projects = [], LK = await loadLinks();
  for (const p of PROJECTS) {
    let items = [], error = '';
    try { items = await (ADAPTERS[p.adapter] || (async () => []))(p); } catch (e) { error = String(e.message || e); }
    for (const it of items) { const im = await imageList(p, it).catch(() => null); if (im) it.images = { need: im.need, have: im.have, lib: im.lib }; }
    for (const it of items) it.voice = await voiceInfo(p, it).catch(() => null);
    for (const it of items) it.actions = (p.actions || []).filter(a => whenOk(a.when, it)).map(a => ({ id: a.id, name: a.name, desc: a.desc || '', pick: a.pick || '', primary: !!a.primary, group: a.group || '' }));
    const AL = await projectLinks(p, items).catch(() => ({ items: {}, playlists: {}, src: {} }));
    for (const it of items) { const lk = LK.items[p.id + '/' + it.id] || {}, a = AL.items[it.id] || {};
      it.links = { video: lk.video || a.video || '', shorts: { ...(a.shorts || {}), ...(lk.shorts || {}) }, playlist: LK.playlists[p.id + '/' + (it.playlist || '')] || AL.playlists[it.playlist || ''] || '', src: AL.src[it.id] || '' }; }
    projects.push({ id: p.id, name: p.name, color: p.color, items, commands: await commandsOf(p), error });
  }
  const j = JSON.stringify(projects);
  if (j !== STATE_JSON) { STATE = { projects, at: Date.now(), ver: SERVER_VER }; STATE_JSON = j; broadcast('state', STATE); }
  return STATE;
}

// ---------- SSE ----------
const clients = new Set();
function broadcast(ev, data) { const msg = `event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg); }

// ---------- theo dõi thay đổi ----------
let timer = null;
const IGN = /(^|[\/\\])(node_modules|\.git|_tmp|_dam-may|\.DS_Store)([\/\\]|$)/;
function schedule() { clearTimeout(timer); timer = setTimeout(() => buildState().catch(console.error), 700); }
for (const p of PROJECTS) {
  try { fs.watch(p.abs, { recursive: true }, (_e, f) => { if (!f || IGN.test(String(f))) return; schedule(); }); }
  catch (e) { console.warn('Không theo dõi được', p.abs, e.message); }
}
setInterval(() => buildState().catch(() => {}), 20000);


// ---------- duyệt lệnh: web ghi 1 dòng vào file control cố định, Claude đọc → thực thi → xoá dòng → ghi log ----------
const CTL_DIR = path.join(HERE, 'control');
const CTL_FILE = path.join(CTL_DIR, 'claude-control.txt');
const CTL_LOG = path.join(CTL_DIR, 'claude-log.txt');
const CTL_LOI = path.join(CTL_DIR, 'claude-loi.jsonl');   // lỗi tách riêng (dự án | video | bước | nội dung | hướng xử lý), 100 mục gần nhất
try { fs.mkdirSync(CTL_DIR, { recursive: true }); if (!fs.existsSync(CTL_FILE)) fs.writeFileSync(CTL_FILE, ''); } catch (e) { console.warn('Không tạo được thư mục control:', e.message); }
const clean = x => String(x ?? '').replace(/[|\r\n\t]+/g, '_').trim();
const tailLines = async (f, n) => { try { return (await fsp.readFile(f, 'utf8')).split(/\r?\n/).filter(Boolean).slice(-n); } catch { return []; } };
async function controlInfo() {
  const queue = (await tailLines(CTL_FILE, 200)).map(l => { const [at, cmd, project, item, gate, , , , ask] = l.split(' | '); return { at, cmd, project, item, gate, ask: ask || '', line: l }; });
  // log: <giờ> | OK/LOI | <dòng lệnh 7 hoặc 9 cột> | <ghi chú>
  const log = (await tailLines(CTL_LOG, 100)).reverse().map(l => {
    const c = l.split(' | '), nine = c.length >= 11;
    return { at: c[0], status: c[1], cmd: c[3], project: c[4], item: c[5], gate: c[6], ask: nine ? c[10] : '', note: c.slice(nine ? 11 : 9).join(' | '), line: l };
  });
  // gắn file log đầy đủ (control/runs/*.log) cho từng dòng nhật ký: cùng dự án + video, giờ ghi lệch ≤ 5 giây
  let runs = []; try { runs = (await fsp.readdir(path.join(CTL_DIR, 'runs'))).filter(f => f.endsWith('.log')).map(f => { const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d+)Z__/.exec(f); return m ? { f, t: Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) } : null; }).filter(Boolean); } catch {}
  const safeN = s => String(s || '').replace(/[^\w.-]+/g, '_');
  for (const l of log) { const t = Date.parse(l.at), tail = `__${safeN(l.project)}__${safeN(l.item)}.log`; const r = runs.find(x => x.f.endsWith(tail) && Math.abs(x.t - t) <= 5000); l.logFile = r ? r.f : ''; }
  const errors = (await tailLines(CTL_LOI, 100)).reverse().map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  return { queue, log, errors };
}
async function approve(b) {
  const pp = PROJ[b.p];
  const it = pp && (STATE.projects.find(x => x.id === pp.id)?.items || []).find(x => x.id === b.item);
  if (!it) throw new Error('không thấy video');
  const tiep = b.cmd === 'tiep';                    // chạy bước kế tiếp của video (không phải cổng duyệt)
  let gate = b.gate;
  if (b.cmd === 'lenh') {                           // lệnh tuỳ ý gõ từ bảng web (ô "Gửi lệnh cho Claude")
    const text = String(b.text || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
    if (text.length < 3) throw new Error('lệnh quá ngắn');
    if (text.length > 1500) throw new Error('lệnh quá dài (tối đa 1500 ký tự)');
    const step = clean(b.step || '');
    const skill = pp.skill || '';
    // lệnh gõ ngay dưới log của một lượt chạy (bảng lỗi / sơ đồ bước): kèm đoạn cuối câu trả lời của lượt đó, vì mỗi lần gọi CLI là một phiên mới không nhớ gì
    let ctx = '';
    const lf = String(b.log || '');
    if (/^[\w.-]+\.log$/.test(lf) && !lf.includes('..')) {
      try {
        const t = await fsp.readFile(path.join(CTL_DIR, 'runs', lf), 'utf8');
        const i = t.indexOf('Claude trả lời');
        const ans = (i >= 0 ? t.slice(t.indexOf('\n', i) + 1) : t).replace(/\|/g, '¦').replace(/\s*\n+\s*/g, ' / ').replace(/\s+/g, ' ').trim();
        if (ans) ctx = ` NGỮ CẢNH: đây là phản hồi của người dùng cho lượt chạy trước của chính video này (log ${lf}). Lượt đó kết thúc bằng câu trả lời sau, đọc để hiểu người dùng đang trả lời điều gì: «${ans.length > 2500 ? '… ' + ans.slice(-2500) : ans}».`;
      } catch {}
    }
    const ask = (it.tp ? `Tiểu phẩm ${it.id} của kênh Đọc sách với con (thư mục ${it.folder}). KHÔNG dùng skill điều phối video thường; đọc tieu-pham/README.md và scripts/tieu_pham.py khi cần.`
      : `Dùng skill ${skill}: video ${it.id} (thư mục ${it.folder || '?'}${step ? `, liên quan bước ${step}` : ''}, bước kế tiếp theo trạng thái: ${it.next || '?'}).`)
      + ` Yêu cầu người dùng gõ trên bảng web: ${text}. Làm đúng yêu cầu này rồi dừng ở điểm dừng kế tiếp${it.tp ? '' : ' theo skill'}.` + ctx;
    const info = await controlInfo();
    if (info.queue.some(q => q.project === pp.id && q.item === it.id && q.cmd === 'lenh' && q.ask === clean(ask))) throw new Error('lệnh này đã có trong hàng chờ');
    const line = [new Date().toISOString(), 'lenh', clean(pp.id), clean(it.id), step || 'tuy-y', clean(it.group), clean(it.folder), clean(skill), clean(ask)].join(' | ');
    await fsp.mkdir(CTL_DIR, { recursive: true });
    await fsp.appendFile(CTL_FILE, line + '\n');
    return { ok: true, line };
  }
  if (tiep) {
    if (it.done || it.running || (it.gates || []).length || !it.next) throw new Error('video này không có bước kế để chạy');
    gate = it.next;
  } else if (!(it.gates || []).includes(b.gate)) throw new Error(`“${b.gate}” không ở trạng thái chờ duyệt`);
  const cmd = tiep ? 'tiep' : 'duyet';
  const info = await controlInfo();
  if (info.queue.some(q => q.project === pp.id && q.item === it.id && q.cmd === cmd && q.gate === gate)) throw new Error('đã gửi lệnh này, đang chờ Claude xử lý');
  const skill = pp.skill || '';
  const ask = tiep && it.tp ? tpAsk(it, gate)
    : tiep
    ? `Dùng skill ${skill}: tiếp tục video ${it.id} (thư mục ${it.folder || '?'}, bước kế tiếp: ${gate}). Chạy liền tới điểm dừng kế tiếp theo skill.`
    : gate === 'kieu_hinh'
    ? `Dùng skill ${skill}: người dùng vừa bấm DUYỆT KIỂU HÌNH trên bảng web cho hoạt cảnh K4h đợt 1 của video ${it.id} (thư mục ${it.folder || '?'}): mọi clip đợt 1 đều “đạt”. Không chạy lại lượt chon và không dựng lại các cảnh đã có clip; cảnh nào CHƯA có clip mà đang locked: true trong hoat-canh.json thì bỏ khoá trước (khoá nhầm); gọi lượt dung cho các cảnh còn lại (clip ghi vào out/<playlist>/<video>/hoat-canh/), rồi lượt soat, rồi dừng ở điểm duyệt hoat_canh theo skill.`
    : gate === 'hoat_canh'
    ? `Dùng skill ${skill}: người dùng vừa bấm DUYỆT trên bảng web cổng “hoat_canh” của video ${it.id} (thư mục ${it.folder || '?'}): mọi hoạt cảnh đều “đạt”. Làm đủ theo bước 2d của skill, đúng thứ tự: (1) gọi lượt dung với KHOÁ cho mọi cảnh để đặt locked: true trong hoat-canh.json và đăng ký thành phần mới vào registry/schema; (2) kiểm lại hoat-canh.json không còn cảnh nào locked: false; (3) rồi mới ghi duyệt hoat_canh approved. Sau đó chạy tiếp tới điểm dừng kế tiếp.`
    : `Dùng skill ${skill}: người dùng vừa bấm DUYỆT trên bảng web cổng “${gate}” của video ${it.id} (thư mục ${it.folder || '?'}). Coi như đồng ý, dùng đề xuất mặc định cho mọi biến, ghi duyệt rồi chạy tiếp tới điểm dừng kế tiếp.`;
  const line = [new Date().toISOString(), cmd, clean(pp.id), clean(it.id), clean(gate), clean(it.group), clean(it.folder), clean(skill), clean(ask)].join(' | ');
  await fsp.mkdir(CTL_DIR, { recursive: true });
  await fsp.appendFile(CTL_FILE, line + '\n');
  return { ok: true, line };
}
try { fs.watch(CTL_DIR, () => { clearTimeout(ctlT); ctlT = setTimeout(async () => broadcast('control', await controlInfo()), 300); }); } catch {}
let ctlT = null;

// số lời (voice_NN.txt) và số voice đã có của một video → it.voice (null = video chưa có lời, không hiện nút tạo voice)
async function voiceInfo(p, it) {
  if (it.tp) return it.tpVoice || null;   // tiểu phẩm: mỗi dòng thoại một file voice/<mã dòng>.wav
  if (!it.folder) return null;
  if (p.adapter === 'dsvc' && !/^(inputs|hoan-thanh)\//.test(it.folder)) return null;
  const dir = path.join(p.abs, it.folder, ...(p.adapter === 'dsvc' ? [] : ['data']));
  const v = await audioCount(dir);
  if (!v.need) return null;
  const s = p.adapter === 'ea' ? await audioCount(path.join(dir, 'shorts')) : { need: 0, have: 0 };
  return { need: v.need, have: v.have, shorts: s };
}

// ---------- lệnh theo từng video (config.projects[].actions) ----------
function whenOk(w, it) {
  if (!w || w === 'always') return true;
  const neg = w.startsWith('!'), k = neg ? w.slice(1) : w;
  const v = k === 'shorts' ? !!(it.shorts && it.shorts.list.length) : k === 'images' ? !!(it.images && it.images.need) : k === 'done' ? !!it.done : !!it[k];
  return neg ? !v : v;
}
const SAFE_ARG = /^[A-Za-z0-9_.\-\/]+$/;
function runAction(p, it, a, picks) {
  const vars = { id: it.id, video: it.video || it.id, folder: it.folder || '', group: it.group || '', name: (it.folder || '').split('/').filter(Boolean).pop() || it.id };
  for (const v of Object.values(vars)) if (v && (!SAFE_ARG.test(v) || v.includes('..'))) throw new Error('tên video không hợp lệ');
  vars.voiceArg = it.voiceArg || vars.name;   // tên truyền cho voice_job.py; tiểu phẩm: tp:<thư-mục>
  if (!/^(tp:)?[A-Za-z0-9_.\-]+$/.test(vars.voiceArg)) throw new Error('tên video không hợp lệ');
  const args = a.cmd.slice(1).flatMap(x => x === '{picks}' ? picks : [x.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '')]);
  return startJob(p, { name: `${a.name} · ${it.id}`, file: a.id, bin: a.cmd[0], args, cwd: p.abs });
}

// ---------- chạy lệnh ----------
const jobs = new Map(); let jobSeq = 0;
function runJob(p, file) {
  const abs = safe(p, file); if (!abs || !abs.endsWith('.command')) throw new Error('lệnh không hợp lệ');
  return startJob(p, { name: path.basename(file, '.command'), file, bin: '/bin/bash', args: [abs], cwd: path.dirname(abs) });
}
function startJob(p, { name, file, bin, args, cwd }) {
  const id = String(++jobSeq);
  const env = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`, TERM: 'dumb', PYTHONUNBUFFERED: '1' };
  const ch = spawn(bin, args, { cwd, env });
  const job = { id, project: p.id, file, name, start: Date.now(), end: 0, code: null, log: `$ ${[bin, ...args].map(x => /\s/.test(x) ? JSON.stringify(x.length > 80 ? x.slice(0, 77) + '…' : x) : x).join(' ')}\n`, subs: new Set(), ch };
  const push = s => { job.log = (job.log + s).slice(-300000); for (const r of job.subs) r.write(`event: log\ndata: ${JSON.stringify(s)}\n\n`); };
  ch.stdout.on('data', b => push(b.toString()));
  ch.stderr.on('data', b => push(b.toString()));
  ch.on('close', code => { job.end = Date.now(); job.code = code; push(`\n— kết thúc (mã ${code}) —\n`); for (const r of job.subs) r.write(`event: end\ndata: ${code}\n\n`); broadcast('jobs', jobList()); });
  ch.on('error', e => push('\nLỗi: ' + e.message + '\n'));
  jobs.set(id, job);
  if (jobs.size > 30) jobs.delete(jobs.keys().next().value);
  broadcast('jobs', jobList());
  return job;
}
const jobList = () => [...jobs.values()].reverse().map(j => ({ id: j.id, project: j.project, file: j.file, name: j.name, start: j.start, end: j.end, code: j.code }));

// ---------- an toàn đường dẫn ----------
function safe(p, f) {
  if (!p || typeof f !== 'string') return null;
  const abs = path.resolve(p.abs, f);
  if (abs !== p.abs && !abs.startsWith(p.abs + path.sep)) return null;
  if (/(^|[\\/])(\.git|\.ssh|\.env)([\\/]|$)/.test(rel(p.abs, abs))) return null;
  return abs;
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
  '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.srt': 'text/plain; charset=utf-8' };
const isLocal = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const send = (res, code, body, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
async function body(req) { let s = ''; for await (const c of req) { s += c; if (s.length > 60e6) throw new Error('quá lớn'); } return s ? JSON.parse(s) : {}; }

async function serveFile(req, res, abs, extraHeaders = {}) {
  let st; try { st = await fsp.stat(abs); } catch { return send(res, 404, { error: 'không thấy file' }); }
  if (!st.isFile()) return send(res, 400, { error: 'không phải file' });
  const type = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range); let a = m && m[1] ? +m[1] : 0, b = m && m[2] ? +m[2] : st.size - 1;
    if (m && !m[1] && m[2]) { a = st.size - +m[2]; b = st.size - 1; }
    b = Math.min(b, st.size - 1);
    res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${st.size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...extraHeaders });
    return fs.createReadStream(abs, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'accept-ranges': 'bytes', ...extraHeaders });
  fs.createReadStream(abs).pipe(res);
}

const PUB = path.join(HERE, 'public');
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const P = decodeURIComponent(u.pathname);
    // trang tĩnh
    if (!P.startsWith('/api/') && P !== '/media') {
      const f = path.resolve(PUB, '.' + (P === '/' ? '/index.html' : P));
      if (f !== PUB && !f.startsWith(PUB + path.sep)) return send(res, 403, 'cấm');
      return serveFile(req, res, f, { 'cache-control': 'no-cache' });
    }
    const k = u.searchParams.get('k') || req.headers['x-k'];
    if (!isLocal(req) && k !== TOKEN) return send(res, 401, { error: 'Cần mã truy cập (?k=...)' });
    const p = PROJ[u.searchParams.get('p')];

    if (P === '/api/state') return send(res, 200, STATE.at ? STATE : await buildState());
    if (P === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`event: state\ndata: ${JSON.stringify(STATE)}\n\n`);
      res.write(`event: jobs\ndata: ${JSON.stringify(jobList())}\n\n`);
      res.write(`event: control\ndata: ${JSON.stringify(await controlInfo())}\n\n`);
      clients.add(res); const ka = setInterval(() => res.write(': ka\n\n'), 25000);
      req.on('close', () => { clients.delete(res); clearInterval(ka); });
      return;
    }
    if (P === '/media') { const abs = safe(p, u.searchParams.get('f')); if (!abs) return send(res, 403, { error: 'cấm' }); return serveFile(req, res, abs, { 'cache-control': 'max-age=60', ...(u.searchParams.get('dl') ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(abs))}` } : {}) }); }
    if (P === '/api/file') {
      const abs = safe(p, u.searchParams.get('f')); if (!abs) return send(res, 403, { error: 'cấm' });
      const st = await fsp.stat(abs); if (st.size > 1.5e6) return send(res, 413, { error: 'file quá lớn để xem' });
      return send(res, 200, await fsp.readFile(abs, 'utf8'), 'text/plain; charset=utf-8');
    }
    if (P === '/api/ls') {
      const abs = safe(p, u.searchParams.get('f') || ''); if (!abs) return send(res, 403, { error: 'cấm' });
      const ents = await fsp.readdir(abs, { withFileTypes: true });
      const list = [];
      for (const e of ents) { if (e.name.startsWith('.')) continue; const s = await fsp.stat(path.join(abs, e.name)).catch(() => null); list.push({ name: e.name, dir: !!s?.isDirectory(), size: s?.size || 0, mtime: s?.mtimeMs || 0 }); }
      list.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
      return send(res, 200, list);
    }
    if (P === '/api/open' && req.method === 'POST') {
      const b = await body(req); const pp = PROJ[b.p]; const abs = safe(pp, b.f || '');
      if (!abs) return send(res, 403, { error: 'cấm' });
      execFile('open', b.reveal ? ['-R', abs] : [abs], () => {});
      return send(res, 200, { ok: true });
    }
    if (P === '/api/run' && req.method === 'POST') {
      const b = await body(req); const pp = PROJ[b.p];
      const cmds = pp ? await commandsOf(pp) : [];
      if (!cmds.some(c => c.file === b.cmd)) return send(res, 403, { error: 'lệnh không có trong danh sách cho phép' });
      if (b.mode === 'terminal') { execFile('open', ['-a', 'Terminal', safe(pp, b.cmd)], () => {}); return send(res, 200, { ok: true, terminal: true }); }
      const j = runJob(pp, b.cmd); return send(res, 200, { id: j.id });
    }
    if (P === '/api/libs') {
      if (!p) return send(res, 400, { error: 'thiếu dự án' });
      const c = IMG_CFG[p.adapter] || {};
      return send(res, 200, { list: [], need: 0, have: 0, libs: c.libs || (c.lib ? [c.lib()] : []) });
    }
    if (P === '/api/images') {
      const it = p && (STATE.projects.find(x => x.id === p.id)?.items || []).find(x => x.id === u.searchParams.get('item'));
      if (!it) return send(res, 404, { error: 'không thấy video' });
      const c = IMG_CFG[p.adapter] || {};
      return send(res, 200, { ...(await imageList(p, it) || { list: [], need: 0, have: 0 }), libs: c.libs || (c.lib ? [c.lib()] : []) });
    }
    if (P === '/api/upload' && req.method === 'POST') {
      if (!p) return send(res, 400, { error: 'thiếu dự án' });
      const buf = await rawBody(req);
      let src = req.headers['x-name'] || ''; try { src = decodeURIComponent(src); } catch {} if (/[\u0080-\u00ff]/.test(src)) src = Buffer.from(src, 'latin1').toString('utf8');
      const want = u.searchParams.get('file');        // tên ảnh cần (theo file prompt)
      let lib, name, prompt = '';
      if (want) {
        const it = (STATE.projects.find(x => x.id === p.id)?.items || []).find(x => x.id === u.searchParams.get('item'));
        const im = it && await imageList(p, it);
        const row = im && im.list.find(x => x.file === want);
        if (!row) return send(res, 404, { error: 'ảnh này không có trong danh sách ảnh cần của video' });
        lib = row.lib; name = row.file; prompt = row.prompt;
      } else {                                         // ảnh tự do: giữ tên gốc, đưa vào thư viện được chọn
        const c = IMG_CFG[p.adapter] || {}; const libs = c.libs || (c.lib ? [c.lib()] : []);
        lib = u.searchParams.get('lib') || libs[0];
        if (!libs.includes(lib)) return send(res, 403, { error: 'thư viện không hợp lệ' });
        name = (u.searchParams.get('name') || src).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
          .replace(/[^\w.\-]+/g, '_').replace(/^_+/, '');
        if (!/\.(png|jpe?g|webp)$/i.test(name)) name += '.jpg';
      }
      const r = await saveImage(p, lib, name, buf, src, prompt);
      schedule();
      return send(res, 200, { ok: true, ...r });
    }
    if (P === '/api/action' && req.method === 'POST') {
      const b = await body(req); const pp = PROJ[b.p];
      const a = pp && (pp.actions || []).find(x => x.id === b.action);
      const it = pp && (STATE.projects.find(x => x.id === pp.id)?.items || []).find(x => x.id === b.item);
      if (!a || !it || !whenOk(a.when, it)) return send(res, 403, { error: 'lệnh không áp dụng cho video này' });
      let picks = [];
      if (a.pick === 'shorts' && Array.isArray(b.picks)) {
        const ok = new Set((it.shorts?.list || []).map(x => x.id));
        picks = b.picks.filter(x => ok.has(x));
      }
      const j = runAction(pp, it, a, picks); return send(res, 200, { id: j.id });
    }
    const jm = /^\/api\/jobs\/(\d+)\/(stream|input|stop)$/.exec(P);
    if (jm) {
      const j = jobs.get(jm[1]); if (!j) return send(res, 404, { error: 'không thấy job' });
      if (jm[2] === 'stream') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        res.write(`event: log\ndata: ${JSON.stringify(j.log)}\n\n`);
        if (j.end) res.write(`event: end\ndata: ${j.code}\n\n`); else { j.subs.add(res); req.on('close', () => j.subs.delete(res)); }
        return;
      }
      if (req.method !== 'POST') return send(res, 405, {});
      if (jm[2] === 'input') { const b = await body(req); if (!j.end) j.ch.stdin.write((b.text ?? '') + '\n'); return send(res, 200, { ok: true }); }
      if (jm[2] === 'stop') { if (!j.end) j.ch.kill('SIGTERM'); return send(res, 200, { ok: true }); }
    }
    if (P === '/api/steps') {
      const it = p && (STATE.projects.find(x => x.id === p.id)?.items || []).find(x => x.id === u.searchParams.get('item'));
      if (!it) return send(res, 404, { error: 'không thấy video' });
      try { return send(res, 200, { ...(await stepsOf(p, it)), item: it.id, project: p.id, at: Date.now() }); } catch (e) { return send(res, 500, { error: e.message }); }
    }
    if (P === '/api/meta') {
      const its = (p && STATE.projects.find(x => x.id === p.id)?.items) || [], it = its.find(x => x.id === u.searchParams.get('item'));
      if (!it) return send(res, 404, { error: 'không thấy video' });
      try { return send(res, 200, await metaOf(p, it, its)); } catch (e) { return send(res, 500, { error: e.message }); }
    }
    if (P === '/api/lich') return send(res, 200, (await readJSON(path.join(HERE, 'lich-dang.json'))) || { days: [] });   // lịch đăng trong tuần: sửa lich-dang.json
    if (P === '/api/links' && req.method === 'POST') {
      const b = await body(req); const pp = PROJ[b.p];
      const it = pp && (STATE.projects.find(x => x.id === pp.id)?.items || []).find(x => x.id === b.item);
      if (!it) return send(res, 404, { error: 'không thấy video' });
      try { await setLinks(pp, it, b, STATE.projects.find(x => x.id === pp.id)?.items || []); } catch (e) { return send(res, 400, { error: e.message }); }
      await buildState();
      return send(res, 200, { ok: true });
    }
    if (P === '/api/control') return send(res, 200, await controlInfo());
    if (P === '/api/runlog') {                       // log đầy đủ của một lượt chạy (control/runs/*.log, do ctl.mjs ghi)
      const f = String(u.searchParams.get('f') || '');
      if (!/^[\w.-]+\.log$/.test(f) || f.includes('..')) return send(res, 400, { error: 'tên log không hợp lệ' });
      try { const t = await fsp.readFile(path.join(CTL_DIR, 'runs', f), 'utf8'); return send(res, 200, { name: f, text: t.length > 600000 ? '… (đã cắt phần đầu, chỉ hiện 600 000 ký tự cuối)\n' + t.slice(-600000) : t }); }
      catch { return send(res, 404, { error: 'log này không còn (bảng chỉ giữ 80 lượt chạy gần nhất)' }); }
    }
    if (P === '/api/loi/dismiss' && req.method === 'POST') {
      const b = await body(req);
      const keep = b.all ? [] : (await tailLines(CTL_LOI, 100)).filter(l => { try { return JSON.parse(l).id !== b.id; } catch { return true; } });
      await fsp.writeFile(CTL_LOI + '.tmp', keep.length ? keep.join('\n') + '\n' : ''); await fsp.rename(CTL_LOI + '.tmp', CTL_LOI);
      return send(res, 200, { ok: true });
    }
    if (P === '/api/approve' && req.method === 'POST') {
      try { return send(res, 200, await approve(await body(req))); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (P === '/api/jobs') return send(res, 200, jobList());
    if (P === '/api/board') {
      if (!BOARD_FILE) return send(res, req.method === 'PUT' ? 507 : 200, req.method === 'PUT' ? { error: 'không có chỗ lưu bảng' } : {});
      if (req.method === 'PUT') {
        const b = await body(req);
        if (fs.existsSync(BOARD_FILE)) await fsp.copyFile(BOARD_FILE, BOARD_FILE + '.bak').catch(() => {});
        await fsp.writeFile(BOARD_FILE + '.tmp', JSON.stringify(b)); await fsp.rename(BOARD_FILE + '.tmp', BOARD_FILE);
        return send(res, 200, { ok: true });
      }
      return send(res, 200, (await readJSON(BOARD_FILE)) || {});
    }
    return send(res, 404, { error: 'không có' });
  } catch (e) { console.error(e); try { send(res, 500, { error: String(e.message || e) }); } catch {} }
});

await buildState();
server.listen(PORT, HOST, () => {
  const lan = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log('\n🖤 Bảng điều khiển video đang chạy');
  console.log(`   Trên máy này : http://localhost:${PORT}`);
  if (HOST === '0.0.0.0') for (const ip of lan) console.log(`   Trong mạng LAN: http://${ip}:${PORT}/?k=${TOKEN}`);
  console.log('   (Giữ cửa sổ này mở. Ctrl+C để tắt.)\n');
});
