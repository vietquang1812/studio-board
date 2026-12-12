// Ảnh chụp trạng thái của một video trước khi giao cho Claude, để trả về như cũ khi lệnh lỗi.
// EA  : <thư mục video>/trang-thai.json            (cả file)
// CC  : kenh/trang-thai.json → episodes[id], playlists[id]  (chỉ mục của video đó; file dùng chung nhiều tập)
// DS  : sessions/<id>/state.json                   (cả file)
// Ảnh chụp lưu ở control/snap/*.json; còn sót lại (watcher bị tắt giữa chừng, máy ngủ…) thì lần chạy sau tự trả về.
import fs from 'node:fs';
import path from 'node:path';

const rd = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const wr = (f, d) => { fs.writeFileSync(f + '.tmp-snap', JSON.stringify(d, null, 1)); fs.renameSync(f + '.tmp-snap', f); };
const safeName = s => s.replace(/[^\w.-]+/g, '_');

function target(proj, root, item, folder) {
  const a = proj.adapter || proj.id;
  if (a === 'ea') return { file: path.join(root, folder || '', 'trang-thai.json'), whole: true };
  if (a === 'ccyt') return { file: path.join(root, 'kenh', 'trang-thai.json'), keys: [['episodes', item], ['playlists', item]] };
  if (a === 'dsvc') return { file: path.join(root, 'sessions', item, 'state.json'), whole: true };
  return null;
}

export function take(D, proj, root, item, folder, line) {
  const t = target(proj, root, item, folder); if (!t || !fs.existsSync(t.file)) return null;
  const cur = rd(t.file); if (!cur) return null;
  const snap = { at: new Date().toISOString(), project: proj.id, item, file: t.file, line };
  if (t.whole) snap.whole = cur;
  else snap.keys = t.keys.map(([g, k]) => [g, k, cur[g] && k in cur[g] ? cur[g][k] : undefined]);
  const dir = path.join(D, 'snap'); fs.mkdirSync(dir, { recursive: true });
  snap.path = path.join(dir, safeName(`${proj.id}__${item}`) + '.json');
  if (fs.existsSync(snap.path)) return { ...rd(snap.path), path: snap.path };   // còn ảnh cũ chưa trả: giữ ảnh gốc nhất
  fs.writeFileSync(snap.path, JSON.stringify(snap));
  return snap;
}

// còn bước nào "đang chạy" sau khi phiên Claude đã thoát?
export function stillRunning(snap) {
  const cur = rd(snap.file); if (!cur) return [];
  const pick = snap.whole ? [cur] : snap.keys.map(([g, k]) => cur[g] && cur[g][k]).filter(Boolean);
  const out = [];
  for (const o of pick) {
    for (const [b, v] of Object.entries(o.blocks || {})) if (v && v.status === 'running') out.push(b);
    if (o.active) out.push(o.stepId || 'active');                       // Đọc sách: state.active = bước đang chạy
  }
  return out;
}

// bước nào chuyển sang "failed" trong lượt chạy này (trước đó chưa failed)?
export function newlyFailed(snap) {
  const cur = rd(snap.file); if (!cur) return [];
  const pairs = snap.whole ? [[cur, snap.whole]] : (snap.keys || []).map(([g, k, v]) => [cur[g] && cur[g][k], v]);
  const out = [];
  for (const [o, old] of pairs) for (const [b, v] of Object.entries((o && o.blocks) || {}))
    if (v && v.status === 'failed' && !(old && old.blocks && old.blocks[b] && old.blocks[b].status === 'failed')) out.push(b);
  return out;
}

export function restore(snap) {
  if (!snap) return false;
  if (snap.whole) wr(snap.file, snap.whole);
  else {
    const cur = rd(snap.file) || {};
    for (const [g, k, v] of snap.keys) {
      if (v === undefined) { if (cur[g]) delete cur[g][k]; }
      else { cur[g] = cur[g] || {}; cur[g][k] = v; }
    }
    wr(snap.file, cur);
  }
  return true;
}
// Chỉ trả các bước còn ghi "đang chạy" về như trước lượt chạy; bước đã xong và điểm duyệt đã ghi trong lượt này giữ nguyên.
// Trả true khi làm được kiểu này; trạng thái không có "blocks" (Đọc sách) thì trả cả file như cũ và trả false.
export function restoreRunning(snap) {
  if (!snap) return false;
  const cur = rd(snap.file);
  const pairs = !cur ? [] : snap.whole ? [[cur, snap.whole]] : (snap.keys || []).map(([g, k, v]) => [cur[g] && cur[g][k], v]);
  const ok = pairs.filter(([o]) => o && o.blocks);
  if (!ok.length) { restore(snap); return false; }
  for (const [o, old] of ok) for (const [b, v] of Object.entries(o.blocks)) if (v && v.status === 'running') {
    const was = old && old.blocks && old.blocks[b];
    o.blocks[b] = was && was.status !== 'running' ? was : { status: 'pending' };
  }
  wr(snap.file, cur);
  return true;
}
export const drop = snap => { try { if (snap && snap.path) fs.rmSync(snap.path, { force: true }); } catch {} };

// ảnh chụp còn sót lại từ lượt chạy bị ngắt → trả về như cũ
export function recoverLeftovers(D, log) {
  const dir = path.join(D, 'snap'); let n = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter(x => x.endsWith('.json')) : []) {
    const s = rd(path.join(dir, f)); if (!s) continue; s.path = path.join(dir, f);
    try { restoreRunning(s); n++; log && log(s); } catch {}
    drop(s);
  }
  return n;
}
