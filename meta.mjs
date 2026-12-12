// Metadata để đăng của từng video (video dài + từng Short), đã thay chỗ giữ link bằng link thật trên bảng.
// EA:   out/<playlist>/<video>/metadata/metadata.json + mo-ta.txt + metadata/shorts/S0N.json   — chỗ giữ: [LINK:<id>], [LINK:playlist]
// CCYT: out/<playlist>/<id>/metadata.json + mo-ta.txt + shorts/shorts-metadata.json          — chỗ giữ: [VIDEO_LINK], [PLAYLIST_LINK]
// DSVC: youtube/videos/<thư mục>/metadata.md (tách theo đề mục ##)
import fsp from 'node:fs/promises';
import path from 'node:path';

const readJSON = async f => { try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch { return null; } };
const readText = async f => { try { return (await fsp.readFile(f, 'utf8')).replace(/\r\n/g, '\n'); } catch { return ''; } };
const isFile = async f => { try { return (await fsp.stat(f)).isFile(); } catch { return false; } };
const isDir = async f => { try { return (await fsp.stat(f)).isDirectory(); } catch { return false; } };
const ls = async (d, re) => { try { return (await fsp.readdir(d)).filter(f => re.test(f)).sort(); } catch { return []; } };
const str = v => v == null ? '' : typeof v === 'string' ? v : Array.isArray(v) ? v.map(str).join('\n') : typeof v === 'object' ? (v.text ? String(v.text) : JSON.stringify(v, null, 1)) : String(v);
const list = (v, sep) => Array.isArray(v) ? v.filter(Boolean).join(sep) : str(v);

// tách file .md thành các ô chép: mỗi đề mục "## " là một ô; đề mục có khối ``` thì mỗi khối là một ô
function mdFields(md) {
  const out = []; let title = '';
  const m1 = /^#\s+(.+)$/m.exec(md); if (m1) title = m1[1].trim();
  const parts = md.split(/^##\s+/m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf('\n'), head = (nl < 0 ? part : part.slice(0, nl)).trim(), body = nl < 0 ? '' : part.slice(nl + 1);
    const blocks = [...body.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map(x => x[1].replace(/\n+$/, ''));
    if (blocks.length) blocks.forEach((b, i) => out.push({ label: head + (blocks.length > 1 ? ` (${i + 1})` : ''), text: b }));
    else if (body.trim()) out.push({ label: head, text: body.trim() });
  }
  return { title, fields: out };
}

export async function metaOf(p, it, items) {
  const root = p.abs, L = it.links || { video: '', shorts: {}, playlist: '' };
  const byId = new Map(items.map(i => [i.id, i]));
  const missing = new Set();
  const withT = (u, t) => t ? u + (u.includes('?') ? '&' : '?') + 't=' + t : u;
  // thay chỗ giữ link bằng link thật; cái nào chưa có link thì giữ nguyên và ghi vào "missing"
  const fill = (text) => String(text || '')
    .replace(/\[LINK:playlist\]/g, m => L.playlist || (missing.add('playlist'), m))
    .replace(/\[LINK:([^\]\s]+)\](?:&t=(\d+))?/g, (m, key, t) => {
      let u = '';
      const o = byId.get(key);
      if (o) u = (o.links && o.links.video) || '';
      else { const sm = /^(.*)-([A-Za-z]\w*)$/.exec(key), so = sm && byId.get(sm[1]); if (so) u = ((so.links && so.links.shorts) || {})[sm[2]] || ''; }
      if (!u) { missing.add(key); return m; }
      return withT(u, t);
    })
    .replace(/\[VIDEO_LINK\]/g, m => L.video || (missing.add(it.id), m))
    .replace(/\[PLAYLIST_LINK\]/g, m => L.playlist || (missing.add('playlist'), m));
  const F = (label, text) => { const t = fill(str(text)).trim(); return t ? { label, text: t } : null; };
  const relOf = async (dir, f) => {
    if (!f) return '';
    const cs = [path.join(root, f), path.join(dir, f), path.join(dir, 'render', f)];
    // đường dẫn tuyệt đối ghi từ máy khác (vd. /Users/.../empirical-ascetic/out/...): thử lần lượt phần đuôi tính từ gốc dự án
    if (path.isAbsolute(String(f))) { const seg = String(f).split(/[\\/]+/).filter(Boolean); for (let i = 1; i < seg.length; i++) cs.push(path.join(root, ...seg.slice(i))); }
    for (const c of cs) { const r = path.relative(root, c); if (!r.startsWith('..') && !path.isAbsolute(r) && await isFile(c)) return r.split(path.sep).join('/'); }
    return '';
  };

  const base = (it.folder || '').split('/').filter(Boolean).pop() || it.id;
  const cands = [it.video && path.join(root, 'out', it.video), it.playlist && path.join(root, 'out', it.playlist, it.id), path.join(root, 'out', it.id), path.join(root, 'youtube', 'videos', base)].filter(Boolean);
  let dir = ''; for (const c of cands) if (await isDir(c)) { dir = c; break; }
  const sections = [], sources = [];
  if (!dir) return { sections, missing: [], sources };
  const src = f => sources.push(path.relative(root, f).split(path.sep).join('/'));

  // ----- video dài
  let mj = null, mjFile = '';
  for (const f of [path.join(dir, 'metadata', 'metadata.json'), path.join(dir, 'metadata.json')]) { mj = await readJSON(f); if (mj) { mjFile = f; break; } }
  let moTa = '';
  for (const f of [path.join(dir, 'mo-ta.txt'), path.join(dir, 'metadata', 'mo-ta.txt')]) { moTa = await readText(f); if (moTa.trim()) { src(f); break; } }
  const mp4 = (await ls(dir, /\.(mp4|mov|webm)$/i)).filter(f => !/xem-nhanh|preview/i.test(f));
  const relAll = async arr => { const o = []; for (const f of (Array.isArray(arr) ? arr : [arr])) { const r = typeof f === 'string' ? await relOf(dir, f) : ''; if (r && !o.includes(r)) o.push(r); } return o; };
  const IMGRE = /\.(jpe?g|png|webp)$/i;
  const long = { id: 'long', label: 'Video dài', title: '', url: L.video || '', file: mp4[0] ? await relOf(dir, mp4[0]) : '', thumbs: [], fields: [] };
  if (mj && typeof mj === 'object') {
    src(mjFile);
    const tt = Array.isArray(mj.titles) ? mj.titles.map(t => typeof t === 'string' ? t : (t && (t.en || t.vi || t.title)) || '').filter(Boolean) : [str(mj.title)].filter(Boolean);
    long.title = tt[0] || it.title;
    const ch = Array.isArray(mj.chapters) ? mj.chapters.map(c => `${c.t || c.start || ''} ${c.name || c.title || ''}`.trim()).join('\n') : '';
    const rel = Array.isArray(mj.related) ? mj.related.map(r => { const o = byId.get(r.video); return `${r.title || r.label || ''} ${r.url || (o && o.links && o.links.video) || (r.video ? `[LINK:${r.video}]` : '')}`.trim(); }).join('\n') : str(mj.related);
    long.fields = [
      F('Tiêu đề', tt[0]), tt.length > 1 ? F('Tiêu đề dự phòng', tt.slice(1).join('\n')) : null,
      F('Mô tả', moTa || mj.description),
      F('Thẻ (tags)', list(mj.tags, ', ')), F('Hashtag', list(mj.hashtags, ' ')),
      moTa && ch ? null : F('Mốc chương', ch),
      F('Bình luận ghim', mj.pinnedComment && (mj.pinnedComment.text || mj.pinnedComment)),
      F('Bài cộng đồng', mj.communityPost), F('Video liên quan', rel), F('Playlist', mj.playlist && /https?:|\[/.test(str(mj.playlist)) ? mj.playlist : L.playlist),
      F('Màn hình kết', mj.endScreen), F('Công bố AI (disclosure)', mj.disclosure),
    ].filter(Boolean);
  } else {
    let md = '', mdFile = '';
    for (const f of [path.join(dir, 'metadata.md'), path.join(dir, 'metadata', 'metadata.md')]) { md = await readText(f); if (md.trim()) { mdFile = f; break; } }
    if (md) { src(mdFile); const r = mdFields(md); long.title = r.title || it.title; long.fields = [F('Tiêu đề', r.title), ...r.fields.map(x => F(x.label, x.text))].filter(Boolean); }
    else if (moTa) { long.title = it.title; long.fields = [F('Mô tả', moTa)].filter(Boolean); }
  }
  long.thumbs = await relAll((mj && mj.thumbnails) || []);
  if (!long.thumbs.length) long.thumbs = await relAll([...(await ls(dir, IMGRE)).filter(f => /thumb|bia|cover/i.test(f)), ...(await ls(path.join(dir, 'thumbnails'), IMGRE)).map(f => 'thumbnails/' + f)].slice(0, 6));
  // phụ đề: theo metadata.json (srt), không có thì lấy mọi .srt/.vtt cạnh video (và trong render/)
  const SUBRE = /\.(srt|vtt)$/i;
  long.subs = await relAll((mj && mj.srt) || []);
  if (!long.subs.length) long.subs = await relAll([...(await ls(dir, SUBRE)), ...(await ls(path.join(dir, 'render'), SUBRE)).map(f => 'render/' + f)].slice(0, 6));
  if (long.fields.length) sections.push(long);

  // ----- Shorts
  const shDir = path.join(dir, 'metadata', 'shorts');
  for (const f of await ls(shDir, /\.json$/i)) {           // EA: mỗi Short một file
    const s = await readJSON(path.join(shDir, f)); if (!s || typeof s !== 'object') continue;
    const id = str(s.sid) || (/-(S\d+)$/i.exec(str(s.id)) || [])[1] || str(s.id) || f.replace(/\.json$/i, '');
    // file/ảnh bìa: lấy theo metadata; thiếu hoặc sai đường dẫn thì tìm trong out/<video>/shorts theo mã Short
    let sFile = await relOf(dir, s.file), sThumbs = await relAll(s.thumbnail || s.cover || []);
    const shOut = path.join(dir, 'shorts');
    if (!sFile) { const m = (await ls(shOut, /\.(mp4|mov|webm)$/i)).find(x => new RegExp('-' + id + '\\.[^.]+$', 'i').test(x)); if (m) sFile = await relOf(dir, 'shorts/' + m); }
    if (!sThumbs.length) sThumbs = await relAll((await ls(shOut, IMGRE)).filter(x => new RegExp('-' + id + '[_-](thumb|bia|cover)', 'i').test(x)).map(x => 'shorts/' + x));
    sections.push({ id, label: 'Short ' + id, title: str(s.title), url: (L.shorts || {})[id] || '', file: sFile, thumbs: sThumbs, fields: [
      F('Tiêu đề', s.title), F('Tiêu đề dự phòng', s.altTitle), F('Mô tả', s.description), F('Thẻ (tags)', list(s.tags, ', ')), F('Hashtag', list(s.hashtags, ' ')),
      F('Bình luận ghim', s.pinnedComment && (s.pinnedComment.text || s.pinnedComment)), F('Video liên quan', s.relatedVideo && byId.get(s.relatedVideo) ? `[LINK:${s.relatedVideo}]` : s.relatedVideo),
    ].filter(Boolean) });
    if (f === (await ls(shDir, /\.json$/i))[0]) src(shDir);
  }
  if (!sections.some(x => x.id !== 'long')) {              // Cosmic Chortle: một file cho mọi Short
    const sf = path.join(dir, 'shorts', 'shorts-metadata.json'), sj = await readJSON(sf);
    const arr = (sj && Array.isArray(sj.shorts) && sj.shorts) || (mj && Array.isArray(mj.shorts) && mj.shorts) || [];
    if (sj && arr.length) src(sf);
    arr.forEach((s, i) => {
      if (!s || typeof s !== 'object') return;
      const id = str(s.kind || s.id) || 'S' + String(i + 1).padStart(2, '0');
      sections.push({ id, label: 'Short ' + id, title: str(s.title), url: (L.shorts || {})[id] || '', _file: s.file, _thumb: s.cover || s.thumbnail || '', fields: [
        F('Tiêu đề', s.title), F('Mô tả', s.description), F('Thẻ (tags)', list(s.tags, ', ')), F('Hashtag', list(s.hashtags, ' ')),
        F('Bình luận ghim', s.pinnedComment && (s.pinnedComment.text || s.pinnedComment)), F('Video liên quan', L.video),
      ].filter(Boolean) });
    });
    for (const s of sections) if ('_file' in s) { s.file = await relOf(dir, s._file); s.thumbs = await relAll(s._thumb || []); delete s._file; delete s._thumb; }
  }
  for (const x of sections) if (!x.subs) {                // Short: phụ đề trùng tên file video, nếu có
    x.subs = [];
    if (x.file) { const d = path.dirname(path.join(root, x.file)), stem = path.basename(x.file).replace(/\.[^.]+$/, ''); x.subs = (await ls(d, /\.(srt|vtt)$/i)).filter(f => f.startsWith(stem + '.')).map(f => path.relative(root, path.join(d, f)).split(path.sep).join('/')); }
  }
  return { sections, missing: [...missing], sources };
}
