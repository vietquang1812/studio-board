(() => {
if (!window.React || !window.ExcalidrawLib || !window.htm) {
  document.getElementById('root').innerHTML = '<div class="loading">Không tải được thư viện (cần Internet để tải Excalidraw từ unpkg.com)</div>';
  return;
}
const { useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect } = React;
const html = htm.bind(React.createElement);
const { Excalidraw } = ExcalidrawLib;

// ---------- mã truy cập (cho máy khác trong mạng LAN) ----------
const qs = new URLSearchParams(location.search);
let K = qs.get('k') || '';
try { if (K) localStorage.setItem('sb_k', K); else K = localStorage.getItem('sb_k') || ''; } catch {}
const withK = u => K ? u + (u.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(K) : u;
async function api(u, o = {}) {
  const r = await fetch(withK(u), { ...o, headers: { 'content-type': 'application/json', ...(o.headers || {}) } });
  const t = r.headers.get('content-type') || '';
  const d = t.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error((d && d.error) || r.statusText);
  return d;
}
const media = (p, f) => withK(`/media?p=${p}&f=${encodeURIComponent(f)}`);
const base = f => f.split('/').pop();
// Chép vào bộ nhớ tạm. navigator.clipboard chỉ có trên https/localhost, nên khi mở bảng
// qua địa chỉ LAN (http://192.168…) phải dùng cách cũ: textarea ẩn + execCommand('copy').
async function copyText(t) {
  t = String(t == null ? '' : t);
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(t); return true; } } catch {}
  const ta = document.createElement('textarea');
  ta.value = t; ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
  document.body.appendChild(ta);
  const prev = document.activeElement;
  ta.focus(); ta.select(); ta.setSelectionRange(0, t.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch {}
  ta.remove(); try { prev && prev.focus && prev.focus(); } catch {}
  return ok;
}
const TEXT = /\.(md|json|txt|srt|py|mjs|js|ts|tsx|csv|html|command|yml|yaml)$/i, IMG = /\.(png|jpe?g|webp|gif)$/i, VID = /\.(mp4|mov|webm)$/i, AUD = /\.(wav|mp3|m4a)$/i;
const fmtSize = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n > 1e3 ? Math.round(n / 1e3) + ' KB' : n + ' B';
const fmtTime = t => t ? new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
const stripAnsi = s => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r(?!\n)/g, '\n');
const STATUS_VI = { done: 'xong', pending: 'chưa', running: 'đang chạy', current: 'bước kế tiếp', approved: 'đã duyệt', waiting: 'đang chờ bạn', failed: 'lỗi', skipped: 'bỏ qua', rejected: 'yêu cầu sửa' };
const KIND_ICON = { run: '⏳', err: '⚠', wait: '✋', todo: '✏️', ready: '▶', done: '✓' };
const StatusPill = ({ s, big }) => html`<span class=${'spill k-' + s.kind + (big ? ' big' : '')} title=${(s.block ? s.block + ' · ' : '') + s.text + (s.note ? '\n' + s.note : '')}>
  <span class="ic">${KIND_ICON[s.kind] || '•'}</span>${s.block ? html`<b>${s.block}</b>` : null}<span class="tx">${s.text}</span></span>`;

const vidName = it => it ? ((it.folder || '').split('/').filter(Boolean).pop() || it.id) : '';
const StepMap = window.SBMap ? window.SBMap({ React, html, api, media, base, fmtTime, fmtSize, StatusPill, STATUS_VI, vidName, TEXT, IMG, VID, AUD }) : null;

// ---------- bố cục ----------
const ZW = 1460, CW = 440, CH = 330, GX = 22, GY = 26, COLS = 3, CHIP = 46, PADX = 24, ZGAP = 240;
const rank = it => (it.waiting.length ? 0 : it.running ? 1 : it.planned ? 3 : 2);
function computeZones(projects, layout) {
  const zones = []; let dx = 0;
  for (const p of projects) {
    const zo = layout.zones[p.id];
    const zx = zo ? zo.x : dx, zy = zo ? zo.y : 0; dx += ZW + ZGAP;
    const active = p.items.filter(i => !i.done).sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt);
    const done = p.items.filter(i => i.done).sort((a, b) => b.updatedAt - a.updatedAt);
    const top = 56;
    // thẻ đã kéo tay giữ vị trí; thẻ còn lại xếp vào ô lưới trống, bỏ qua ô bị thẻ kéo tay đè lên
    const manual = [], cards = [];
    for (const it of active) { const key = p.id + '/' + it.id, o = layout.cards[key]; if (o) manual.push({ it, key, x: o.x, y: o.y }); }
    const hit = (x, y) => manual.some(m => x < m.x + CW && x + CW > m.x && y < m.y + CH && y + CH > m.y);
    let slot = 0, rows = 0;
    for (const it of active) {
      const key = p.id + '/' + it.id;
      if (layout.cards[key]) continue;
      let x, y;
      do { x = PADX + (slot % COLS) * (CW + GX); y = top + Math.floor(slot / COLS) * (CH + GY); slot++; } while (hit(x, y) && slot < 500);
      rows = Math.max(rows, Math.ceil(slot / COLS));
      cards.push({ it, key, x, y });
    }
    cards.push(...manual);
    // mục "đã xong" luôn nằm dưới đáy mọi thẻ đang làm, kể cả thẻ kéo tay xuống thấp
    const yAuto = top + rows * (CH + GY) + (active.length ? 10 : 0);
    const yManual = manual.reduce((m, c) => Math.max(m, c.y + CH + GY), 0);
    const ySec = Math.max(yAuto, yManual);
    const open = !layout.collapsed[p.id];
    // video đã xong: có playlist thì gom theo playlist (mỗi nhóm một tiêu đề), không có thì xếp chung ở cuối
    const PLH = 34, chips = [], heads = [];
    let yy = ySec + 46;
    if (open && done.length) {
      const byPl = new Map();
      for (const it of done) { const k = it.playlist || ''; if (!byPl.has(k)) byPl.set(k, { id: k, name: it.playlistName || k, at: it.playlistAt || 0, items: [] }); byPl.get(k).items.push(it); }
      const groups = [...byPl.values()].sort((a, b) => (a.id === '') - (b.id === '') || b.at - a.at || b.id.localeCompare(a.id));   // playlist tạo mới nhất ở trên
      const useHeads = groups.some(g => g.id);
      for (const g of groups) {
        if (useHeads) { heads.push({ y: yy, label: g.id ? g.name : 'Chưa gắn playlist', n: g.items.length, url: g.id ? ((g.items.find(i => i.links && i.links.playlist) || {}).links || {}).playlist || '' : '' }); yy += PLH; }
        g.items.forEach((it, i) => chips.push({ it, key: p.id + '/' + it.id, x: PADX + (i % COLS) * (CW + GX), y: yy + Math.floor(i / COLS) * (CHIP + 12) }));
        yy += Math.ceil(g.items.length / COLS) * (CHIP + 12) + (useHeads ? 10 : 0);
      }
    }
    let h = ySec + (done.length ? 46 + (open ? yy - (ySec + 46) : 0) : 0) + 24;
    for (const c of cards) h = Math.max(h, c.y + CH + 30);
    zones.push({ p, x: zx, y: zy, w: ZW, h, cards, chips, heads, ySec, nDone: done.length, nActive: active.length, open,
      nWait: active.filter(i => i.waiting.length).length });
  }
  return zones;
}

// ---------- thẻ ----------
const DlBtn = ({ p, f, label }) => html`<a class="btn dl" href=${media(p, f) + '&dl=1'} download=${base(f)} title=${'Tải về máy: ' + base(f)} onClick=${e => e.stopPropagation()}>⬇${label ? ' ' + label : ''}</a>`;
// tải nhiều file một lượt (video + ảnh bìa): bấm lần lượt từng link tải, cách nhau một nhịp để trình duyệt không bỏ sót
const dlMany = async (p, files, e) => {
  if (e) { e.preventDefault(); e.stopPropagation(); }
  files = [...new Set(files.filter(Boolean))];
  sayCopied(`Đang tải ${files.length} file… (nếu trình duyệt hỏi “tải nhiều tệp”, chọn Cho phép)`);
  for (const f of files) { const a = document.createElement('a'); a.href = media(p, f) + '&dl=1'; a.download = base(f); a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); await new Promise(r => setTimeout(r, 800)); }
};
const DlAll = ({ p, files, label, title }) => html`<button type="button" class="btn dl" title=${(title || 'Tải về máy') + ':\n' + files.map(base).join('\n')} onClick=${e => dlMany(p, files, e)}>⬇${label ? ' ' + label : ''}</button>`;
let sayCopied = () => {};   // App gán hàm toast vào đây
const copyLink = async (u, e) => { if (e) { e.preventDefault(); e.stopPropagation(); } sayCopied((await copyText(u)) ? 'Đã chép link' : 'Không chép được — hãy chép tay'); };
const CopyBtn = ({ u, cls }) => html`<button type="button" class=${cls || 'btn ghost cp'} title=${'Chép link\n' + u} onClick=${e => copyLink(u, e)}>⧉</button>`;
const LinkChip = ({ u, label }) => html`<span class="lkc"><a href=${u} target="_blank" rel="noopener" title=${u}>${label} ↗</a><${CopyBtn} u=${u} cls="cp" /></span>`;
const nLinks = it => { const l = it && it.links; return l ? (l.video ? 1 : 0) + Object.keys(l.shorts || {}).length + (l.playlist ? 1 : 0) : 0; };
function Card({ c, p, selected, onDown, onOpen }) {
  const it = c.it, many = it.stages.length > 8;
  const slug = it.video || (it.playlist ? it.playlist + '/' + it.id : it.id);   // slug đầy đủ <playlist>/<video> để thấy thứ tự làm
  const cls = ['card', selected && 'sel', it.waiting.length && 'waiting', it.running && 'running'].filter(Boolean).join(' ');
  return html`<div class=${cls} style=${{ left: c.x, top: c.y, '--c': p.color, zIndex: selected ? 5 : undefined }} onPointerDown=${e => onDown(e, { kind: 'card', key: c.key, x: c.x, y: c.y, pid: p.id, id: it.id })}>
    <div class="card-h">
      <div class="grp slug" title=${slug}>${slug}</div>
      <div class="t" title=${it.title}>${it.title}</div>
      ${it.subtitle ? html`<div class="st" title=${it.subtitle}>${it.subtitle}</div>` : null}
    </div>
    <div class="stages">${it.stages.map(s => html`<div key=${s.id} class=${'stg ' + s.status + (many ? ' thin' : '')} title=${s.label + ' — ' + (STATUS_VI[s.status] || s.status)}>${s.label}</div>`)}</div>
    ${it.warn ? html`<div class="warn" title=${it.warn}>⚠ ${it.warn}</div>` : null}
    <div class="thumbs">${it.thumbs.length
      ? it.thumbs.slice(0, 3).map(t => html`<img key=${t} draggable="false" loading="lazy" src=${media(p.id, t)} />`)
      : html`<div class="empty">${it.planned ? 'chưa bắt đầu' : it.videos.length ? '🎬 đã có video' : 'chưa có ảnh'}</div>`}</div>
    <div class="foot">
      ${it.status ? html`<${StatusPill} s=${it.status} />`
        : it.waiting.length ? it.waiting.slice(0, 2).map(w => html`<span key=${w} class="badge w" title=${w}>${w}</span>`)
        : html`<span class=${'badge' + (it.running ? ' r' : '')}>${it.running ? 'Đang chạy · ' : ''}Tiếp: ${it.next || '—'}</span>`}
      <span class="sp"></span>
      ${it.images && it.images.have < it.images.need ? html`<button class="btn img-miss" title="Ảnh đã có / cần — bấm để tải ảnh lên" onClick=${() => onOpen(p.id, it.id, 'anh')}>🖼 ${it.images.have}/${it.images.need}</button>` : null}
      ${it.shorts ? html`<button class="btn" title="Shorts: đã dựng / tổng" onClick=${() => onOpen(p.id, it.id, 'shorts')}>📱 ${it.shorts.built}/${it.shorts.list.length}</button>` : null}
      <button class=${'btn' + (nLinks(it) ? '' : ' ghost')} title="Link đã đăng: video dài, Shorts, playlist" onClick=${() => onOpen(p.id, it.id, 'link')}>🔗${nLinks(it) ? ' ' + nLinks(it) : ''}</button>
      <button class="btn pri" title="Sơ đồ các bước: nội dung, file, duyệt, gửi lệnh" onClick=${() => onOpen(p.id, it.id, 'map')}>🗺 Chi tiết</button>
    </div>
  </div>`;
}
function Chip({ c, p, onDown }) {
  const it = c.it;
  return html`<div class="chip" style=${{ left: c.x, top: c.y }} title=${it.title} onPointerDown=${e => onDown(e, { kind: 'chip', key: c.key, pid: p.id, id: it.id })}>
    ${it.thumbs[0] ? html`<img draggable="false" loading="lazy" src=${media(p.id, it.thumbs[0])} />` : html`<span class="ok">✓</span>`}
    <span class="t">${it.title}</span>
    ${it.videos.length ? html`<span title="có video">🎬</span>` : null}
    ${it.links && it.links.video ? html`<a class="lk" href=${it.links.video} target="_blank" rel="noopener" title=${'Mở video đã đăng: ' + it.links.video}>↗</a><${CopyBtn} u=${it.links.video} cls="lk cpb" />` : null}
  </div>`;
}

// ---------- ngăn chi tiết ----------
// ---------- tab ảnh: tải ảnh đã tạo (Flow/AI) vào thư viện của dự án ----------
const CLIENT_VER = 19;
const normStem = f => f.toLowerCase().replace(/\.[a-z0-9]+$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
async function uploadImg(pid, q, file) {
  const r = await fetch(withK(`/api/upload?p=${pid}&${q}`), { method: 'POST', body: file, headers: { 'x-name': encodeURIComponent(file.name || 'paste.png'), 'content-type': file.type || 'application/octet-stream' } });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || r.statusText); return d;
}
function ImagesTab({ project, item, onAction, toast, setLight }) {
  const [data, setData] = useState(null), [busy, setBusy] = useState({}), [loose, setLoose] = useState([]), [open, setOpen] = useState(null), [onlyMiss, setOnlyMiss] = useState(false);
  const [hot, setHot] = useState(null);   // ô đang trỏ: dán ảnh (⌘V) vào ô này
  const [lib, setLib] = useState('');
  const load = useCallback(() => api(item ? `/api/images?p=${project.id}&item=${encodeURIComponent(item.id)}` : `/api/libs?p=${project.id}`)
    .then(d => { setData(d); setLib(l => l || (d.libs || [])[0] || ''); })
    .catch(e => setData({ error: /không có|404|Not Found/i.test(e.message) ? 'Máy chủ bảng đang chạy bản cũ — khởi động lại bảng (Ctrl+C rồi bấm đúp Mo Bang Video.command).' : e.message, list: [], libs: [] })), [project.id, item && item.id]);
  useEffect(() => { setData(null); setLoose([]); load(); }, [load]);
  useEffect(() => { if (item && data && !data.error && item.images && item.images.have !== data.have) load(); }, [item && item.images && item.images.have]);
  const put = async (row, file) => {
    setBusy(b => ({ ...b, [row.file]: true }));
    try { const r = await uploadImg(project.id, `item=${encodeURIComponent(item.id)}&file=${encodeURIComponent(row.file)}`, file); toast(`Đã lưu ${row.file}${r.converted ? ' (đã đổi định dạng)' : ''}`); await load(); }
    catch (e) { toast('Lỗi: ' + e.message); }
    setBusy(b => ({ ...b, [row.file]: false }));
  };
  const putFree = async (file, lib) => {
    try { const r = await uploadImg(project.id, `lib=${encodeURIComponent(lib)}`, file); toast('Đã lưu vào thư viện: ' + r.path); setLoose(l => l.filter(x => x.file !== file)); }
    catch (e) { toast('Lỗi: ' + e.message); }
  };
  // thả nhiều ảnh: khớp theo tên (bỏ dấu, ký tự lạ); không khớp → danh sách chờ gán
  const dropMany = async files => {
    if (!item) { for (const f of files) if (/^image\//.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)) await putFree(f, lib); return; }
    const list = data && data.list || [], rest = [];
    for (const f of files) {
      if (!/^image\//.test(f.type) && !/\.(png|jpe?g|webp)$/i.test(f.name)) continue;
      const st = normStem(f.name), row = list.find(x => normStem(x.file) === st) || (st.length > 6 && list.find(x => normStem(x.file).includes(st) || st.includes(normStem(x.file))));
      if (row) await put(row, f); else rest.push({ file: f, url: URL.createObjectURL(f), target: '' });
    }
    if (rest.length) setLoose(l => [...l, ...rest]);
  };
  const fillInOrder = async () => {
    const miss = (data.list || []).filter(x => !x.have);
    const pairs = loose.slice(0, miss.length).map((l, i) => [miss[i], l]);
    for (const [row, l] of pairs) { await put(row, l.file); }
    setLoose(ls => ls.filter(l => !pairs.some(p => p[1] === l)));
  };
  useEffect(() => {
    const onPaste = e => {
      const f = [...(e.clipboardData && e.clipboardData.files || [])].find(x => /^image\//.test(x.type)); if (!f) return;
      const row = hot && data && data.list.find(x => x.file === hot);
      e.preventDefault();
      if (row) put(row, f); else dropMany([f]);
    };
    addEventListener('paste', onPaste); return () => removeEventListener('paste', onPaste);
  }, [hot, data]);
  const dz = (handler) => ({
    onDragOver: e => { e.preventDefault(); e.currentTarget.classList.add('over'); },
    onDragLeave: e => e.currentTarget.classList.remove('over'),
    onDrop: e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove('over'); handler([...e.dataTransfer.files]); },
  });
  const pick = (cb, multi) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = !!multi; i.onchange = () => cb([...i.files]); i.click(); };
  const copy = async (t, what = 'prompt') => { toast(await copyText(t) ? 'Đã chép ' + what : '⚠ Không chép được — hãy bôi đen rồi ⌘C'); };
  const D = data || { list: [], libs: [] };
  const acts = ((item && item.actions) || []).filter(a => a.group === 'images');
  const uploadBox = html`<div class="drop big" ...${dz(dropMany)}>
      <button class="btn pri up" onClick=${() => pick(dropMany, true)}>⬆ Chọn ảnh từ máy này</button>
      <div style=${{ marginTop: 8 }}><b>hoặc kéo thả ảnh vào khung này</b> · dán bằng ⌘V / Ctrl+V</div>
      <small>${item ? 'Ảnh trùng tên cần tự vào đúng ô; ảnh tên khác (vd. image (3).jpg) nằm chờ gán bên dưới.' : `Ảnh giữ tên gốc (bỏ dấu), lưu vào ${lib || 'thư viện'}/.`} Dùng được từ máy khác trong mạng LAN.</small>
    </div>`;
  if (!item) return html`<div class="imgs">
    <p class="ctx" style=${{ borderColor: project.color }}>Tải ảnh vào thư viện của <b style=${{ color: project.color }}>${project.name}</b>. Muốn ảnh đúng tên theo prompt của một video → mở thẻ video đó, tab 🖼 Ảnh.</p>
    ${data && data.error ? html`<p style=${{ color: 'var(--bad)' }}>⚠ ${data.error}</p>` : null}
    ${(D.libs || []).length > 1 ? html`<p>Lưu vào: <select class="libsel" value=${lib} onChange=${e => setLib(e.target.value)}>${D.libs.map(l => html`<option value=${l}>${l}/</option>`)}</select></p>` : null}
    ${uploadBox}
  </div>`;
  if (!data) return html`<div class="imgs">${uploadBox}<p>Đang tải danh sách ảnh…</p></div>`;
  if (data.error) return html`<div class="imgs"><p style=${{ color: 'var(--bad)' }}>⚠ ${data.error}</p></div>`;
  const rows = (data.list || []).filter(x => !onlyMiss || !x.have);
  return html`<div class="imgs">
    ${data.list && data.list.length ? html`<p class="ctx" style=${{ borderColor: project.color }}>
        <b>${data.have}/${data.need}</b> ảnh đã có · lưu vào <code>${data.lib}</code><br/>
        <small>Prompt lấy từ <code>${data.promptFile}</code>. Ảnh tải lên được đổi tên đúng như cột phải của file prompt${project.id === 'ccyt' ? ', kèm file .txt chứa prompt' : ''}; ảnh cũ trùng tên được cất vào <code>_cu/</code>.${data.canva ? html`<br/><b>${data.canva}</b> ảnh Canva (nhãn <span class="badge">Canva</span>, lấy từ <code>hinh.json</code>): bấm <b>Mở Canva</b>, tải ảnh gốc về rồi thả vào đúng dòng.` : null}</small></p>`
      : html`<p class="ctx" style=${{ borderColor: project.color }}>Video này chưa có file prompt ảnh. Vẫn có thể thả ảnh vào thư viện bên dưới (giữ tên gốc).</p>`}
    ${uploadBox}
    ${loose.length ? html`<div class="loose">
      <div style=${{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}><b>Chờ gán (${loose.length})</b><span style=${{ flex: 1 }}></span>
        ${(data.list || []).some(x => !x.have) ? html`<button class="btn pri" onClick=${fillInOrder}>Gán lần lượt vào ô còn thiếu</button>` : null}
        <button class="btn ghost" onClick=${() => setLoose([])}>Bỏ hết</button></div>
      ${loose.map((l, i) => html`<div class="lrow" key=${i}>
        <img src=${l.url} onClick=${() => setLight(l.url)} />
        <span class="nm">${l.file.name}</span>
        <select value=${l.target} onChange=${e => { const v = e.target.value; setLoose(ls => ls.map((x, j) => j === i ? { ...x, target: v } : x)); }}>
          <option value="">— chọn ô —</option>
          ${(data.list || []).map(x => html`<option value=${x.file}>${x.have ? '✓ ' : ''}${x.file}</option>`)}
          ${(data.libs || []).map(lb => html`<option value=${'@lib:' + lb}>Lưu vào thư viện ${lb}/ (giữ tên gốc)</option>`)}
        </select>
        <button class="btn" disabled=${!l.target} onClick=${async () => {
          if (l.target.startsWith('@lib:')) await putFree(l.file, l.target.slice(5));
          else { await put(data.list.find(x => x.file === l.target), l.file); setLoose(ls => ls.filter(x => x !== l)); }
        }}>Lưu</button>
      </div>`)}
    </div>` : null}
    ${acts.length ? html`<div class="row" style=${{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>${acts.map(a => html`<button key=${a.id} class=${'btn' + (a.primary ? ' pri' : '')} title=${a.desc} onClick=${() => onAction(project, item, a, [])}>▶ ${a.name}</button>`)}</div>` : null}
    ${data.list && data.list.length ? html`<div style=${{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px 0 6px' }}>
      <h4 style=${{ margin: 0 }}>Ảnh cần</h4><span style=${{ flex: 1 }}></span>
      <label style=${{ fontSize: 12, color: 'var(--dim)' }}><input type="checkbox" checked=${onlyMiss} onChange=${e => setOnlyMiss(e.target.checked)} /> chỉ ảnh còn thiếu</label></div>` : null}
    ${rows.map(x => html`<div key=${x.file} class=${'irow' + (x.have ? ' have' : '') + (hot === x.file ? ' hot' : '')} ...${dz(fs => fs[0] && put(x, fs[0]))}
        onMouseEnter=${() => setHot(x.file)} onMouseLeave=${() => setHot(h => h === x.file ? null : h)}>
      <div class="th" onClick=${() => x.have ? setLight(media(project.id, x.path) + '&t=' + x.mtime) : pick(fs => fs[0] && put(x, fs[0]))}>
        ${busy[x.file] ? html`<span>⏳</span>` : x.have ? html`<img loading="lazy" src=${media(project.id, x.path) + '&t=' + x.mtime} />` : html`<span>＋</span>`}
      </div>
      <div class="bd">
        <div class="fn">${x.have ? html`<span class="ok">✓</span>` : html`<span class="no">●</span>`} <code>${x.file}</code>${x.src === 'canva' ? html` <span class="badge">Canva</span>` : null}${x.lib !== data.lib.split(', ')[0] ? html` <small>(${x.lib})</small>` : null}</div>
        <div class=${'pr' + (open === x.file ? ' open' : '')} onClick=${() => setOpen(o => o === x.file ? null : x.file)}>${x.prompt}</div>
        <div class="ac">
          <button class="btn" onClick=${() => copy(x.prompt)}>Chép prompt</button>
          <button class="btn" onClick=${() => copy(x.file, 'tên ' + x.file)}>Chép tên</button>
          ${x.src === 'canva' ? (x.url ? html`<a class="btn" style=${{ textDecoration: 'none' }} href=${x.url} target="_blank" rel="noopener">Mở Canva ↗</a>` : html`<span class="sz">Canva chưa vẽ</span>`) : null}
          <button class=${'btn' + (x.have ? '' : ' pri')} onClick=${() => pick(fs => fs[0] && put(x, fs[0]))}>${x.have ? 'Thay ảnh' : 'Tải ảnh lên'}</button>
        </div>
      </div>
    </div>`)}
  </div>`;
}

function ShortsTab({ project, item, onAction, setView }) {
  const [picks, setPicks] = useState([]);
  useEffect(() => setPicks([]), [item.id]);
  const list = item.shorts ? item.shorts.list : [];
  const tog = id => setPicks(ps => ps.includes(id) ? ps.filter(x => x !== id) : [...ps, id]);
  const acts = (item.actions || []).filter(a => a.group !== 'images' && a.group !== 'voice');
  const hint = `tách short ${item.video || item.id}`;
  return html`<div>
    ${list.length ? html`<h4 style=${{ marginTop: 0 }}>Shorts trong shorts.json</h4>
      <ul class="flist">${list.map(x => html`<li key=${x.id} onClick=${() => tog(x.id)}>
        <input type="checkbox" checked=${picks.includes(x.id)} onChange=${() => tog(x.id)} onClick=${e => e.stopPropagation()} />
        <b>${x.id}</b><span style=${{ flex: 1 }}>${x.title}</span>
        <span class="badge">${x.voice === 'khac' ? 'voice khác' : 'voice chính'}</span>
        ${x.built ? html`<button class="btn" onClick=${e => { e.stopPropagation(); setView({ f: x.built, media: true }); }}>▶ xem</button><${DlAll} p=${project.id} files=${[x.built, x.thumb]} title=${x.thumb ? 'Tải video + ảnh bìa' : 'Tải video'} />` : html`<span class="sz">chưa dựng</span>`}
      </li>`)}</ul>
      <p style=${{ color: 'var(--faint)' }}>${picks.length ? `Sẽ dựng: ${picks.join(', ')}` : 'Không chọn = dựng tất cả các short.'}</p>`
    : html`<p>Video này chưa có <code>shorts.json</code>. Tách Shorts (K3b) là việc của skill <b>ea-shorts</b>: nói với Claude <code>${hint}</code>, rồi quay lại đây để dựng.</p>
      <button class="btn" onClick=${() => copyText(hint)}>Chép câu lệnh</button>`}
    ${acts.length ? html`<h4>Lệnh</h4>${acts.map(a => html`<div class="cmd" key=${a.id}>
      <div class="n">${a.name}</div>${a.desc ? html`<div class="ds">${a.desc}</div>` : null}
      <div class="row"><button class=${'btn' + (a.primary ? ' pri' : '')} onClick=${() => onAction(project, item, a, a.pick === 'shorts' ? picks : [])}>▶ Chạy${a.pick === 'shorts' && picks.length ? ` (${picks.join(', ')})` : ''}</button></div>
    </div>`)}` : null}
  </div>`;
}

// ---------- tab link: dán link đã đăng của video dài, từng Short và playlist ----------
function LinksTab({ project, item, toast }) {
  const L = item.links || { video: '', shorts: {}, playlist: '' };
  const known = item.shorts ? item.shorts.list : [];
  const mk = () => ({ video: L.video || '', playlist: L.playlist || '',
    shorts: [...known.map(x => ({ id: x.id, title: x.title, url: (L.shorts || {})[x.id] || '', fixed: true })),
      ...Object.entries(L.shorts || {}).filter(([k]) => !known.some(x => x.id === k)).map(([k, v]) => ({ id: k, title: '', url: v }))] });
  const sig = JSON.stringify(L) + '|' + known.map(x => x.id).join(',');
  const [f, setF] = useState(mk), [busy, setBusy] = useState(false);
  useEffect(() => setF(mk()), [project.id, item.id, sig]);
  const setS = (i, k, v) => setF(o => ({ ...o, shorts: o.shorts.map((x, j) => j === i ? { ...x, [k]: v } : x) }));
  const add = () => setF(o => { let n = o.shorts.length + 1, id; do { id = 'S' + String(n++).padStart(2, '0'); } while (o.shorts.some(x => x.id === id)); return { ...o, shorts: [...o.shorts, { id, title: '', url: '' }] }; });
  const out = () => { const sh = {}; for (const x of f.shorts) { const id = x.id.trim(), u = x.url.trim(); if (id && u) sh[id] = u; } return { video: f.video.trim(), shorts: sh, playlist: f.playlist.trim() }; };
  const dirty = JSON.stringify(out()) !== JSON.stringify({ video: L.video || '', shorts: L.shorts || {}, playlist: L.playlist || '' });
  const save = async e => {
    if (e) e.preventDefault();
    const ids = f.shorts.filter(x => x.url.trim()).map(x => x.id.trim());
    if (ids.some(x => !x)) return toast('Short có link nhưng chưa có tên');
    if (new Set(ids).size !== ids.length) return toast('Hai Short trùng tên');
    setBusy(true);
    try { await api('/api/links', { method: 'POST', body: JSON.stringify({ p: project.id, item: item.id, ...out() }) }); toast('Đã lưu link'); } catch (er) { toast(er.message); }
    setBusy(false);
  };
  const go = u => { u = u.trim(); return u ? html`<a class="btn" style=${{ textDecoration: 'none' }} href=${/^https?:\/\//i.test(u) ? u : 'https://' + u} target="_blank" rel="noopener">Mở ↗</a><${CopyBtn} u=${/^https?:\/\//i.test(u) ? u : 'https://' + u} />` : null; };
  const plName = item.playlist ? (item.playlistName || item.playlist) : '';
  return html`<form class="links" onSubmit=${save}>
    ${L.src ? html`<p class="ctx" style=${{ borderColor: project.color }}>Link tự lấy từ <code>${L.src}</code> của dự án. Sửa ở đây chỉ ghi đè riêng trên bảng; xoá ô đã sửa rồi Lưu là quay về link của dự án.</p>` : null}
    <h4 style=${{ marginTop: 0 }}>Video dài</h4>
    <div class="lrow"><input type="text" inputMode="url" placeholder="https://youtu.be/…" value=${f.video} onInput=${e => setF(o => ({ ...o, video: e.target.value }))} />${go(f.video)}</div>
    <h4>Shorts</h4>
    ${f.shorts.length ? f.shorts.map((x, i) => html`<div class="lrow" key=${i}>
      ${x.fixed ? html`<b class="sid" title=${x.title}>${x.id}</b>` : html`<input class="sid" placeholder="tên" value=${x.id} onInput=${e => setS(i, 'id', e.target.value)} />`}
      <input type="text" inputMode="url" placeholder=${x.title || 'https://youtube.com/shorts/…'} title=${x.title} value=${x.url} onInput=${e => setS(i, 'url', e.target.value)} />
      ${go(x.url)}
      ${x.fixed ? null : html`<button type="button" class="btn ghost" title="Bỏ dòng này" onClick=${() => setF(o => ({ ...o, shorts: o.shorts.filter((_, j) => j !== i) }))}>✕</button>`}
    </div>`) : html`<p style=${{ color: 'var(--faint)', margin: '0 0 8px' }}>Chưa có Short nào.</p>`}
    <button type="button" class="btn" onClick=${add}>＋ Thêm Short</button>
    <h4>Playlist${plName ? html` <small style=${{ font: '12px var(--ui)', color: 'var(--faint)' }}>${plName}</small>` : null}</h4>
    <div class="lrow"><input type="text" inputMode="url" placeholder="https://youtube.com/playlist?list=…" value=${f.playlist} onInput=${e => setF(o => ({ ...o, playlist: e.target.value }))} />${go(f.playlist)}</div>
    <p style=${{ color: 'var(--faint)', margin: '4px 0 0' }}>${item.playlist ? 'Link playlist dùng chung cho mọi video trong playlist này.' : `Video này chưa gắn playlist: link này dùng chung cho các video chưa gắn playlist của ${project.name}.`}</p>
    <div style=${{ marginTop: 16, display: 'flex', gap: 8, alignItems: 'center' }}>
      <button type="submit" class="btn pri" disabled=${busy || !dirty}>${busy ? 'Đang lưu…' : '💾 Lưu link'}</button>
      ${dirty ? html`<button type="button" class="btn ghost" onClick=${() => setF(mk())}>Hoàn lại</button>` : html`<small style=${{ color: 'var(--faint)' }}>Để trống rồi Lưu là xoá link dán tay.</small>`}
    </div>
  </form>`;
}

// ---------- tab metadata: nội dung để đăng (video dài + từng Short), link đã thay bằng link thật; mỗi ô có nút chép ----------
// ô dán / sửa link đã đăng ngay trong một mục của tab Metadata (video dài hoặc một Short)
function SecUrl({ project, item, sec }) {
  const [v, setV] = useState(sec.url || ''), [busy, setBusy] = useState(false);
  useEffect(() => setV(sec.url || ''), [project.id, item.id, sec.id, sec.url]);
  const dirty = v.trim() !== (sec.url || '');
  const save = async e => {
    e.preventDefault(); if (!dirty || busy) return;
    const L = item.links || {}, body = { p: project.id, item: item.id };
    if (sec.id === 'long') body.video = v.trim(); else { body.shorts = { ...(L.shorts || {}) }; if (v.trim()) body.shorts[sec.id] = v.trim(); else delete body.shorts[sec.id]; }
    setBusy(true);
    try { await api('/api/links', { method: 'POST', body: JSON.stringify(body) }); sayCopied('Đã lưu link · metadata đang cập nhật'); } catch (er) { sayCopied(er.message); }
    setBusy(false);
  };
  return html`<form class="links msurl" onSubmit=${save}><div class="lrow">
    <input type="text" inputMode="url" placeholder=${sec.id === 'long' ? 'Dán link video dài đã đăng (https://youtu.be/…)' : `Dán link Short ${sec.id} đã đăng (https://youtube.com/shorts/…)`} value=${v} onInput=${e => setV(e.target.value)} />
    ${dirty ? html`<button type="submit" class="btn pri" disabled=${busy}>${busy ? '…' : '💾 Lưu'}</button><button type="button" class="btn ghost" title="Hoàn lại" onClick=${() => setV(sec.url || '')}>↩</button>`
      : sec.url ? html`<a class="btn" style=${{ textDecoration: 'none' }} href=${sec.url} target="_blank" rel="noopener">Mở ↗</a><${CopyBtn} u=${sec.url} />` : null}
  </div></form>`;
}
function MetaTab({ project, item, setView }) {
  const [d, setD] = useState(null);
  const sig = JSON.stringify(item.links || {}) + '|' + item.updatedAt;
  const key = project.id + '/' + item.id, keyRef = useRef('');
  useEffect(() => { let on = true; if (keyRef.current !== key) { keyRef.current = key; setD(null); }   // đổi video mới xoá màn hình; lưu link thì tải lại êm, giữ chỗ đang cuộn
    api(`/api/meta?p=${project.id}&item=${encodeURIComponent(item.id)}`).then(r => on && setD(r)).catch(e => on && setD({ error: e.message })); return () => { on = false; }; }, [project.id, item.id, sig]);
  if (!d) return html`<p>Đang tải metadata…</p>`;
  if (d.error) return html`<p style=${{ color: 'var(--bad)' }}>⚠ ${d.error}</p>`;
  if (!d.sections.length) return html`<p>Video này chưa có metadata để đăng (chưa tới bước làm metadata, hoặc dự án chưa xuất file).</p>`;
  const all = s => [s.label + (s.title ? ' · ' + s.title : ''), ...s.fields.map(f => `【${f.label}】\n${f.text}`)].join('\n\n');
  return html`<div class="meta">
    ${d.missing.length ? html`<p class="ctx" style=${{ borderColor: 'var(--wait)' }}>⚠ Còn chỗ giữ link chưa thay được vì chưa có link thật: ${d.missing.map(m => html`<code key=${m} style=${{ marginRight: 6 }}>${m === 'playlist' ? 'playlist' : m}</code>`)}. Dán link ở tab 🔗 Link của video đó rồi mở lại.</p>`
      : html`<p style=${{ color: 'var(--faint)', margin: '0 0 10px' }}>Link trong metadata đã thay bằng link thật trên bảng.</p>`}
    ${d.sections.length > 1 ? html`<div class="mnav">${d.sections.map(s => html`<a key=${s.id} class="btn" href="#" onClick=${e => { e.preventDefault(); const el = document.getElementById('meta-' + s.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>${s.id === 'long' ? '🎬 Video dài' : '📱 ' + s.id}</a>`)}</div>` : null}
    ${d.sections.map(s => html`<section key=${s.id} id=${'meta-' + s.id} class="msec">
      <div class="msec-h"><b>${s.id === 'long' ? '🎬' : '📱'} ${s.label}</b><span class="sp"></span>
        ${s.url ? html`<small style=${{ color: 'var(--done)' }}>✓ đã có link</small>` : html`<small class="none">chưa có link</small>`}
        ${s.file ? html`<button type="button" class="btn" title="Xem video" onClick=${() => setView({ f: s.file, media: true })}>▶</button>` : null}
        ${s.file || (s.thumbs || []).length || (s.subs || []).length ? html`<${DlAll} p=${project.id} files=${[s.file, ...(s.thumbs || []), ...(s.subs || [])]} label=${'Tải ' + [s.file && 'video', (s.thumbs || []).length && (s.thumbs.length > 1 ? s.thumbs.length + ' ' : '') + 'ảnh bìa', (s.subs || []).length && (s.subs.length > 1 ? s.subs.length + ' ' : '') + 'phụ đề'].filter(Boolean).join(' + ')} />` : null}
        <button type="button" class="btn cp" title="Chép toàn bộ mục này" onClick=${e => copyLink(all(s), e)}>⧉ tất cả</button></div>
      <${SecUrl} project=${project} item=${item} sec=${s} />
      ${s.fields.map((f, i) => html`<div key=${i} class="mfield">
        <div class="mf-h"><span>${f.label}</span><small>${f.text.length} ký tự</small><button type="button" class="btn cp" title=${'Chép ' + f.label} onClick=${e => copyLink(f.text, e)}>⧉ Chép</button></div>
        <pre class="mf">${f.text}</pre></div>`)}
      ${(s.thumbs || []).length ? html`<div class="mfield"><div class="mf-h"><span>Ảnh bìa</span><small>bấm ảnh để tải riêng</small></div>
        <div class="mthumbs">${s.thumbs.map(t => html`<a key=${t} href=${media(project.id, t) + '&dl=1'} download=${base(t)} title=${'Tải ' + base(t)}><img loading="lazy" src=${media(project.id, t)} /><span>⬇ ${base(t)}</span></a>`)}</div></div>` : null}
      ${(s.subs || []).length ? html`<div class="mfield"><div class="mf-h"><span>Phụ đề</span><small>bấm để tải riêng</small></div>
        <div class="msubs">${s.subs.map(t => html`<${DlBtn} key=${t} p=${project.id} f=${t} label=${base(t)} />`)}</div></div>` : null}
    </section>`)}
    ${d.sources.length ? html`<p style=${{ color: 'var(--faint)', marginTop: 14 }}>Nguồn: ${d.sources.join(' · ')}</p>` : null}
  </div>`;
}

function Panel({ project, item, tab, setTab, onClose, onRun, onAction, toast, setLight, control, onMap }) {
  const [cwd, setCwd] = useState(item ? item.folder : '');
  const [list, setList] = useState(null);
  const [view, setView] = useState(null);
  const [sending, setSending] = useState('');
  const queued = g => item && ((control && control.queue) || []).some(q => q.project === project.id && q.item === item.id && q.cmd === 'duyet' && q.gate === g);
  const queuedTiep = () => item && ((control && control.queue) || []).some(q => q.project === project.id && q.item === item.id && q.cmd === 'tiep');
  const canTiep = item && !item.done && !item.running && !(item.gates || []).length && item.next && (item.next !== 'xong' || item.tp) && item.next !== 'chưa bắt đầu';
  const approve = async (g, cmd) => {
    if (!confirm(cmd === 'tiep' ? `Chạy bước “${item.next}” cho ${item.id}?` : `Duyệt “${g}” cho ${item.id}?`)) return;
    setSending(g || cmd);
    try { await api('/api/approve', { method: 'POST', body: JSON.stringify({ p: project.id, item: item.id, gate: g, cmd }) }); toast('Đã gửi lệnh cho Claude'); }
    catch (e) { toast(e.message); }
    setSending('');
  };
  useEffect(() => { setCwd(item ? item.folder : ''); setView(null); }, [item && item.id, project.id]);
  useEffect(() => {
    if (tab !== 'tep') return;
    setList(null);
    api(`/api/ls?p=${project.id}&f=${encodeURIComponent(cwd)}`).then(setList).catch(e => setList({ error: e.message }));
  }, [tab, cwd, project.id]);
  const openOnMac = (f, reveal) => api('/api/open', { method: 'POST', body: JSON.stringify({ p: project.id, f, reveal }) }).then(() => toast('Đã mở trên Mac')).catch(e => toast(e.message));
  const openFile = f => {
    if (TEXT.test(f)) { setView({ f, text: null }); api(`/api/file?p=${project.id}&f=${encodeURIComponent(f)}`).then(t => setView({ f, text: typeof t === 'string' ? t : JSON.stringify(t, null, 2) })).catch(e => setView({ f, text: '⚠ ' + e.message })); }
    else if (IMG.test(f)) setLight(media(project.id, f));
    else if (VID.test(f) || AUD.test(f)) setView({ f, media: true });
    else openOnMac(f, true);
  };
  const join = (a, b) => a ? a + '/' + b : b;
  const up = () => setCwd(cwd.split('/').slice(0, -1).join('/'));
  const go = t => { setView(null); setTab(t); };

  const body = () => {
    if (view) return html`<div>
      <button class="btn" onClick=${() => setView(null)}>← Quay lại</button>
      <span style=${{ marginLeft: 8, color: 'var(--dim)', wordBreak: 'break-all' }}>${view.f}</span>
      <div style=${{ marginTop: 10 }}>${view.media
        ? (AUD.test(view.f) ? html`<audio controls style=${{ width: '100%' }} src=${media(project.id, view.f)} />` : html`<video controls preload="metadata" src=${media(project.id, view.f)} />`)
        : html`<pre class="view">${view.text == null ? 'Đang tải…' : view.text}</pre>`}</div>
    </div>`;
    if (tab === 'anh') return html`<${ImagesTab} project=${project} item=${item} onAction=${onAction} toast=${toast} setLight=${setLight} />`;
    if (tab === 'meta' && item) return html`<${MetaTab} project=${project} item=${item} setView=${setView} />`;
    if (tab === 'link' && item) return html`<${LinksTab} project=${project} item=${item} toast=${toast} />`;
    if (tab === 'shorts' && item) return html`<${ShortsTab} project=${project} item=${item} onAction=${onAction} setView=${setView} />`;
    if (tab === 'lenh') return html`<div>
      <p class="ctx" style=${{ borderColor: project.color }}>Lệnh của <b style=${{ color: project.color }}>${project.name}</b>${item ? html` · video <code>${vidName(item)}</code>` : null}</p>
      <p style=${{ color: 'var(--dim)', marginTop: 0 }}>“Chạy ở đây” hiện log ngay trên web, có ô gõ trả lời khi lệnh hỏi${item ? html` (có nút gửi nhanh tên video <code>${vidName(item)}</code>)` : null}. “Mở Terminal” chạy như khi bấm đúp trong Finder.</p>
      ${project.commands.length ? project.commands.map(c => html`<div class="cmd" key=${c.file}>
        <div class="n">${c.name}</div>
        ${c.desc ? html`<div class="ds">${c.desc}</div>` : null}
        <div class="row"><button class="btn pri" onClick=${() => onRun(project, c, null, item)}>▶ Chạy ở đây</button>
        <button class="btn" onClick=${() => onRun(project, c, 'terminal', item)}>Mở Terminal</button></div>
      </div>`) : html`<p>Dự án chưa có file .command nào.</p>`}
    </div>`;
    if (tab === 'tep') return html`<div>
      <div style=${{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
        <button class="btn" disabled=${!cwd} onClick=${up}>↑</button>
        <code style=${{ flex: 1, color: 'var(--dim)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>/${cwd}</code>
        <button class="btn" onClick=${() => openOnMac(cwd)}>Mở trong Finder</button>
      </div>
      ${!list ? 'Đang tải…' : list.error ? '⚠ ' + list.error : html`<ul class="flist">${list.map(e => html`<li key=${e.name} onClick=${() => e.dir ? setCwd(join(cwd, e.name)) : openFile(join(cwd, e.name))}>
        <span>${e.dir ? '📁' : IMG.test(e.name) ? '🖼' : VID.test(e.name) ? '🎬' : AUD.test(e.name) ? '🔊' : '📄'}</span><span>${e.name}</span>
        <span class="sz">${e.dir ? '' : fmtSize(e.size)}</span></li>`)}</ul>`}
    </div>`;
    if (!item) return null;
    return html`<div>
      ${item.status ? html`<p style=${{ margin: '0 0 12px' }}><${StatusPill} s=${item.status} big=${true} />${item.status.note ? html`<br/><small style=${{ color: 'var(--dim)' }}>${item.status.note}</small>` : null}</p>`
        : item.waiting.length ? html`<p>${item.waiting.map(w => html`<span key=${w} class="badge w" style=${{ marginRight: 6 }}>${w}</span>`)}</p>` : null}
      ${item.warn ? html`<p style=${{ color: 'var(--bad)' }}>⚠ ${item.warn}</p>` : null}
      <div style=${{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        ${onMap && StepMap ? html`<button class="btn pri" onClick=${() => onMap()}>🗺 Sơ đồ bước</button>` : null}
        ${item.folder ? html`<button class="btn" onClick=${() => openOnMac(item.folder)}>📂 Mở thư mục trong Finder</button>` : null}
        <button class="btn" onClick=${() => go('tep')}>Duyệt tệp</button>
        <button class="btn" onClick=${() => go('lenh')}>Lệnh</button>
        <button class="btn" onClick=${() => go('link')}>🔗 Link đã đăng</button>
        <button class="btn" onClick=${() => go('meta')}>📝 Metadata để đăng</button>
      </div>
      ${(item.actions || []).some(a => a.group === 'voice') ? html`<h4>🎙 Voice${item.voice && (!item.done || item.voice.have) ? html` <small style=${{ color: item.voice.have >= item.voice.need ? 'var(--done)' : 'var(--dim)', fontWeight: 400 }}>${item.voice.have}/${item.voice.need}${item.voice.shorts && item.voice.shorts.need ? ` · Shorts ${item.voice.shorts.have}/${item.voice.shorts.need}` : ''}</small>` : null}</h4>
      <div style=${{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>${item.actions.filter(a => a.group === 'voice').map(a => html`<button key=${a.id} class=${'btn' + (a.primary ? ' pri' : '')} title=${a.desc} onClick=${() => onAction(project, item, a, [])}>${a.primary ? '▶ ' : ''}${a.name}</button>`)}</div>
      <small style=${{ color: 'var(--faint)', display: 'block', marginTop: 4 }}>Tạo trên Colab GPU (không cần gắn Drive trên Colab) rồi tự chép về thư mục của video. Log hiện ở ô lệnh; ■ Dừng sẽ trả máy Colab.</small>` : null}
      ${nLinks(item) ? html`<div class="lopen">
        ${item.links.video ? html`<${LinkChip} u=${item.links.video} label="▶ Video dài" />` : null}
        ${Object.entries(item.links.shorts).map(([k, v]) => html`<${LinkChip} key=${k} u=${v} label=${'📱 ' + k} />`)}
        ${item.links.playlist ? html`<${LinkChip} u=${item.links.playlist} label="🎞 Playlist" />` : null}
      </div>` : null}
      ${item.videos.length ? html`<h4>Video</h4>${item.videos.map(v => html`<div key=${v}><div class="vrow"><small style=${{ color: 'var(--faint)' }}>${base(v)}</small><${DlBtn} p=${project.id} f=${v} label="Tải" /></div><video controls preload="metadata" src=${media(project.id, v)} /></div>`)}` : null}
      ${item.thumbs.length ? html`<h4>Ảnh bìa <${DlAll} p=${project.id} files=${item.thumbs} label="Tải ảnh bìa" title="Tải tất cả ảnh bìa" /></h4><div class="gal">${item.thumbs.map(t => html`<img key=${t} loading="lazy" src=${media(project.id, t)} onClick=${() => setLight(media(project.id, t))} />`)}</div>` : null}
      ${item.stages.length ? html`<h4>Tiến độ</h4>
      <ul class="tl">${item.stages.map(s => html`<li key=${s.id} class=${s.status}><span class="d"></span><span class="lbl">${s.label}${s.type && s.type !== 'skill' ? html` <small>(${s.type})</small>` : null}</span><small>${STATUS_VI[s.status] || s.status}${s.note ? ' · ' + s.note : ''}</small></li>`)}</ul>` : null}
      ${canTiep ? html`<h4>Bước kế tiếp</h4><div><button class="btn pri" disabled=${sending === 'tiep' || queuedTiep()} onClick=${() => approve('', 'tiep')}>${queuedTiep() ? '⏳ ' + item.next + ' · chờ Claude' : '▶ Chạy bước ' + ((item.stages.find(s => s.id === item.next) || {}).label || item.next)}</button></div>` : null}
      ${(item.gates || []).length ? html`<h4>Chờ duyệt</h4><div style=${{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>${item.gates.map(g => html`<button key=${g} class="btn pri" disabled=${sending === g || queued(g)} onClick=${() => approve(g)}>${queued(g) ? '⏳ ' + g + ' · chờ Claude' : '✔ Duyệt ' + g}</button>`)}</div>` : null}
      ${Object.keys(item.approvals || {}).length ? html`<h4>Duyệt</h4><ul class="tl">${Object.entries(item.approvals).map(([k, v]) => html`<li key=${k} class=${v === 'approved' || (v && typeof v === 'object' && v.at) ? 'done' : ''}><span class="d"></span><span class="lbl">${k}</span><small>${typeof v === 'string' ? (STATUS_VI[v] || v) : fmtTime(v && v.at)}</small></li>`)}</ul>` : null}
      ${item.docs.length ? html`<h4>Tài liệu</h4><ul class="flist">${item.docs.map(d => html`<li key=${d} onClick=${() => openFile(d)}><span>📄</span><span>${base(d)}</span><span class="sz">${d.split('/').slice(-2, -1)[0]}</span></li>`)}</ul>` : null}
      <p style=${{ color: 'var(--faint)', marginTop: 20 }}>Cập nhật ${fmtTime(item.updatedAt)} · ${item.folder}</p>
    </div>`;
  };
  return html`<aside class="panel">
    <div class="panel-h">
      <div class="grp" style=${{ color: project.color }}>${project.name}${item && item.group ? ' · ' + item.group : ''}</div>
      <h3>${item ? item.title : project.name}</h3>
      ${item && item.subtitle ? html`<div class="sub">${item.subtitle}</div>` : null}
      <button class="btn ghost x" onClick=${onClose}>✕</button>
    </div>
    <div class="tabs">
      ${item ? html`<button class=${tab === 'tong' ? 'on' : ''} onClick=${() => go('tong')}>Tổng quan</button>` : null}
      <button class=${tab === 'anh' ? 'on' : ''} onClick=${() => go('anh')}>🖼 Ảnh${item && item.images ? ` ${item.images.have}/${item.images.need}` : ''}</button>
      ${item && (item.shorts || project.id === 'ea') ? html`<button class=${tab === 'shorts' ? 'on' : ''} onClick=${() => go('shorts')}>📱 Shorts${item.shorts ? ` ${item.shorts.built}/${item.shorts.list.length}` : ''}</button>` : null}
      ${item ? html`<button class=${tab === 'link' ? 'on' : ''} onClick=${() => go('link')}>🔗 Link${nLinks(item) ? ' ' + nLinks(item) : ''}</button>` : null}
      ${item ? html`<button class=${tab === 'meta' ? 'on' : ''} onClick=${() => go('meta')}>📝 Metadata</button>` : null}
      <button class=${tab === 'tep' ? 'on' : ''} onClick=${() => go('tep')}>Tệp</button>
      <button class=${tab === 'lenh' ? 'on' : ''} onClick=${() => go('lenh')}>Lệnh</button>
    </div>
    <div class="panel-b">${body()}</div>
  </aside>`;
}

// ---------- cửa sổ lệnh ----------
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const jobState = j => !j ? 'idle' : !j.end ? 'run' : j.code === 0 ? 'ok' : 'err';
const JOB_ICON = { idle: '•', run: '⏳', ok: '✓', err: '✕' };
const JOB_TXT = { idle: 'không chạy', run: 'đang chạy', ok: 'xong', err: 'lỗi' };
function Jobs({ jobs: allJobs, meta, active, setActive, onClose, projects }) {
  // lệnh đã xong có thể đóng (ẩn khỏi cửa sổ, nhớ trong trình duyệt); lệnh đang chạy không đóng được
  const [hidden, setHidden] = useState(() => lsGet('sb_jobs_hidden', []));
  // id lệnh đếm lại từ 1 mỗi lần khởi động máy chủ → khoá ẩn phải kèm giờ bắt đầu, nếu không lệnh mới trùng id sẽ bị ẩn nhầm
  const hk = j => j.id + ':' + j.start;
  const jobs = allJobs.filter(j => !hidden.includes(hk(j)));
  const closeJob = id => {
    const j0 = allJobs.find(j => j.id === id); if (!j0) return;
    const h = hidden.concat(hk(j0)).slice(-300); setHidden(h); lsSet('sb_jobs_hidden', h);
    if (active === id) setActive(null);
    if (!allJobs.some(j => j.id !== id && !h.includes(hk(j)))) onClose();
  };
  const [log, setLog] = useState(''); const [inp, setInp] = useState('');
  const [mini, setMini] = useState(() => lsGet('sb_jobs_mini', false));
  const [pos, setPos] = useState(() => lsGet('sb_jobs_pos', null));        // vị trí khi mở to
  const [mpos, setMpos] = useState(() => lsGet('sb_jobs_mpos', null));      // vị trí khi thu nhỏ
  const pre = useRef(null), box = useRef(null), dragged = useRef(false);
  const cur = active || (jobs[0] && jobs[0].id) || null;
  const job = jobs.find(j => j.id === cur);
  const st = jobState(job), ended = !!(job && job.end);
  useEffect(() => { lsSet('sb_jobs_mini', mini); }, [mini]);
  useEffect(() => {
    if (!cur) return;
    setLog('');
    const es = new EventSource(withK(`/api/jobs/${cur}/stream`));
    es.addEventListener('log', e => setLog(l => l + JSON.parse(e.data)));
    es.addEventListener('end', () => es.close());
    return () => es.close();
  }, [cur]);
  useLayoutEffect(() => { if (pre.current) pre.current.scrollTop = pre.current.scrollHeight; }, [log, mini]);
  const proj = id => projects.find(p => p.id === id) || { name: id, color: '#888' };
  const pname = id => proj(id).name;
  const vid = job && meta[job.id] && meta[job.id].video;
  const send = e => { e.preventDefault(); api(`/api/jobs/${cur}/input`, { method: 'POST', body: JSON.stringify({ text: inp }) }); setLog(l => l + '› ' + inp + '\n'); setInp(''); };
  const stop = () => api(`/api/jobs/${cur}/stop`, { method: 'POST', body: '{}' });
  // kéo cửa sổ: kéo được từ bất kỳ chỗ nào trên thanh tiêu đề (cả trên tab); bấm không kéo = chọn tab
  const startDrag = (e, mini) => {
    if (e.button !== 0 || e.target.closest('button,input')) return;
    const el = e.currentTarget.closest('.jobs,.jobs-mini');
    const r = el.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top, x0 = e.clientX, y0 = e.clientY;
    dragged.current = false; let last = null;
    const mv = ev => {
      if (!dragged.current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      dragged.current = true; ev.preventDefault();
      last = { x: Math.min(Math.max(0, ev.clientX - ox), innerWidth - 140), y: Math.min(Math.max(0, ev.clientY - oy), innerHeight - 44) };
      (mini ? setMpos : setPos)(last);
    };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      if (last) lsSet(mini ? 'sb_jobs_mpos' : 'sb_jobs_pos', last);
      setTimeout(() => { dragged.current = false; }, 0);
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  const noClickAfterDrag = e => { if (dragged.current) { e.stopPropagation(); e.preventDefault(); } };
  const ctrls = html`<div class="jobs-ctl">
    ${job && !ended ? html`<button class="btn stop" title="Dừng lệnh" onClick=${stop}>■ Dừng</button>` : null}
    ${job && ended ? html`<button class="btn" title="Đóng lệnh đã xong này" onClick=${() => closeJob(job.id)}>Đóng lệnh</button>` : null}
    <button class="btn ghost" title=${mini ? 'Phóng to' : 'Thu nhỏ'} onClick=${() => setMini(m => !m)}>${mini ? '⤢' : '▁'}</button>
    <button class="btn ghost" title="Đóng" onClick=${onClose}>✕</button>
  </div>`;
  if (mini) return html`<div class=${'jobs-mini s-' + st} style=${mpos ? { left: mpos.x, top: mpos.y, bottom: 'auto' } : {}}
      title=${job ? `${job.name} — ${pname(job.project)} — ${JOB_TXT[st]} (kéo để di chuyển)` : 'Chưa có lệnh'}
      onPointerDown=${e => startDrag(e, true)} onClickCapture=${noClickAfterDrag}>
    <span class="ic">${JOB_ICON[st]}</span>
    <span class="nm" onClick=${() => setMini(false)}>${job ? job.name : 'Chưa có lệnh nào'}</span>
    ${vid ? html`<span class="vd">${vid}</span>` : null}
    <span class="pj">${job ? pname(job.project) : ''}</span>
    ${jobs.filter(j => !j.end).length > 1 ? html`<span class="more">+${jobs.filter(j => !j.end).length - 1} đang chạy</span>` : null}
    ${ctrls}
  </div>`;
  const style = pos ? { left: pos.x, top: pos.y, bottom: 'auto' } : {};
  return html`<div class=${'jobs s-' + st} ref=${box} style=${style}>
    <div class="jobs-h" onPointerDown=${e => startDrag(e, false)} onClickCapture=${noClickAfterDrag} title="Kéo để di chuyển">
      <span class="grip">⠿</span>
      <div class="jobs-tabs">${jobs.length ? jobs.map(j => html`<span key=${j.id} class=${'j js-' + jobState(j) + (j.id === cur ? ' on' : '')} onClick=${() => setActive(j.id)} title=${pname(j.project) + ' — ' + JOB_TXT[jobState(j)]}><i class="pd" style=${{ background: proj(j.project).color }}></i>${JOB_ICON[jobState(j)]} ${j.name}${meta[j.id] && meta[j.id].video ? html` <small>· ${meta[j.id].video}</small>` : null}${j.end ? html`<b class="jx" title="Đóng lệnh này" onClick=${e => { e.stopPropagation(); closeJob(j.id); }}>✕</b>` : null}</span>`) : html`<span class="j">Chưa có lệnh nào chạy</span>`}</div>
      ${ctrls}
    </div>
    ${job ? html`<div class="jobs-info"><i class="pd" style=${{ background: proj(job.project).color }}></i><b>${pname(job.project)}</b><span>${job.file}</span>${vid ? html`<span>· video <code>${vid}</code></span>` : null}<span class="sp"></span><span class=${'st st-' + st}>${JOB_TXT[st]}${job.end && job.code ? ' (mã ' + job.code + ')' : ''}</span></div>` : null}
    <pre ref=${pre}>${cur ? stripAnsi(log) : 'Chọn một lệnh ở nút “⚙ Lệnh” của dự án để chạy.'}</pre>
    ${job && !ended ? html`<form onSubmit=${send}><input value=${inp} onInput=${e => setInp(e.target.value)} placeholder="Gõ trả lời cho lệnh rồi Enter (để trống = nhấn Enter)" />
      ${vid ? html`<button type="button" class="btn" title="Gửi tên video đang mở làm câu trả lời" onClick=${() => { api(`/api/jobs/${cur}/input`, { method: 'POST', body: JSON.stringify({ text: vid }) }); setLog(l => l + '› ' + vid + '\n'); }}>↵ ${vid}</button>` : null}
      <button class="btn pri">Gửi</button></form>` : null}
  </div>`;
}

// ---------- bảng lỗi: dự án | video | bước | nội dung lỗi | hướng xử lý ----------
const plain = t => String(t || '').replace(/[*`]/g, '').replace(/^\s*-\s+/, '').replace(/\s+/g, ' ').trim();
function ErrorsPanel({ errors, runs = [], tab0 = 'loi', projects, onClose, toast }) {
  const [tab, setTab] = useState(tab0);            // 'loi' = lỗi cần xử lý · 'chay' = mọi lượt chạy gần đây (kể cả lượt OK mà Claude hỏi lại)
  const pj = id => projects.find(p => p.id === id) || { name: id, color: '#888' };
  const dismiss = body => api('/api/loi/dismiss', { method: 'POST', body: JSON.stringify(body) }).catch(e => toast(e.message));
  const [log, setLog] = useState(null);            // { name, text, e } — log đầy đủ của lượt chạy đang xem (+ mục lỗi để gửi lệnh trả lời)
  const [txt, setTxt] = useState(''), [busy, setBusy] = useState(false), ta = useRef(null);
  const openLog = e => {
    setTxt('');
    if (!e.log) return setLog({ name: '(lượt này không có file log)', text: e.error, e });
    setLog({ name: e.log, text: 'Đang tải…', e }); api('/api/runlog?f=' + encodeURIComponent(e.log)).then(r => setLog({ ...r, e })).catch(x => setLog({ name: e.log, text: '⚠ ' + x.message + '\n\n' + e.error, e }));
  };
  // gửi lệnh / câu trả lời cho Claude CLI ngay từ log: ghi 1 dòng "lenh" vào control, kèm đoạn cuối của log này làm ngữ cảnh
  const sendCmd = async () => {
    const e = log.e, t = txt.trim(); if (!e || t.length < 3 || busy) return;
    setBusy(true);
    try { await api('/api/approve', { method: 'POST', body: JSON.stringify({ p: e.project, item: e.video, cmd: 'lenh', text: t, step: e.step || '', log: e.log || '' }) }); toast('Đã ghi lệnh vào control — chờ Claude'); setTxt(''); }
    catch (x) { toast(x.message); }
    setBusy(false);
  };
  if (log) return html`<div class="errp" onPointerDown=${e => e.stopPropagation()}>
    <div class="errp-h"><b>📄 Log lượt chạy</b><small style=${{ color: 'var(--dim)', marginLeft: 8 }}>${log.name}</small><span class="sp"></span>
      <button class="btn" title="Chép toàn bộ log" onClick=${e => copyLink(log.text, e)}>⧉ Chép</button>
      <button class="btn ghost" onClick=${() => setLog(null)}>← Danh sách</button>
      <button class="btn ghost" title="Đóng" onClick=${onClose}>✕</button></div>
    <pre class="runlog">${log.text}</pre>
    ${log.e ? html`<div class="logcmd">
      <div class="lc-h"><b>✎ Trả lời / gửi lệnh cho Claude</b> <span style=${{ color: pj(log.e.project).color }}>${pj(log.e.project).name} · <code>${log.e.video}</code>${log.e.step ? ' · bước ' + log.e.step : ''}</span></div>
      <div class="lc-q">${[
        'Có, làm theo đề xuất ở cuối log.',
        log.e.step && `Chạy lại bước ${log.e.step} từ đầu.`,
        'Bỏ qua chỗ này và làm tiếp bước kế.',
        'Sửa theo góp ý sau: ',
      ].filter(Boolean).map(q => html`<button key=${q} class="btn ghost" onClick=${() => { setTxt(q); ta.current && ta.current.focus(); }}>${q}</button>`)}</div>
      <textarea ref=${ta} rows="3" placeholder="Gõ câu trả lời hoặc yêu cầu sửa bằng lời thường. Claude nhận kèm đoạn cuối của log này nên không cần chép lại câu hỏi." value=${txt}
        onInput=${ev => setTxt(ev.target.value)} onKeyDown=${ev => { ev.stopPropagation(); if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') sendCmd(); }} />
      <div class="lc-r"><small>Ghi 1 dòng vào <code>control/claude-control.txt</code>; mỗi lần gọi là một phiên CLI mới. ⌘/Ctrl+Enter để gửi.</small><span class="sp"></span>
        <button class="btn pri" disabled=${busy || txt.trim().length < 3} onClick=${sendCmd}>Gửi cho Claude</button></div>
    </div>` : null}</div>`;
  return html`<div class="errp" onPointerDown=${e => e.stopPropagation()}>
    <div class="errp-h"><button class=${'btn' + (tab === 'loi' ? ' pri' : ' ghost')} onClick=${() => setTab('loi')}>⚠ Lỗi cần xử lý (${errors.length})</button>
      <button class=${'btn' + (tab === 'chay' ? ' pri' : ' ghost')} onClick=${() => setTab('chay')}>📄 Lượt chạy gần đây (${runs.length})</button><span class="sp"></span>
      ${tab === 'loi' && errors.length ? html`<button class="btn ghost" onClick=${() => { if (confirm('Xoá hết danh sách lỗi? (log chi tiết vẫn giữ)')) dismiss({ all: true }); }}>Xoá hết</button>` : null}
      <button class="btn ghost" title="Đóng" onClick=${onClose}>✕</button></div>
    ${tab === 'chay' ? (runs.length ? html`<div class="errp-b"><table><thead><tr><th>Dự án</th><th>Video</th><th>Lệnh · bước</th><th>Kết quả</th><th></th></tr></thead><tbody>
      ${runs.map(l => html`<tr key=${l.line}>
        <td><i class="pd" style=${{ background: pj(l.project).color }}></i>${pj(l.project).name}</td>
        <td><code>${l.item}</code><small>${fmtTime(Date.parse(l.at))}</small></td>
        <td>${l.cmd} · ${l.gate || '—'}</td>
        <td class=${l.status === 'OK' ? '' : 'er'}><b>${l.status}</b> ${plain(l.note).slice(0, 320)}${plain(l.note).length > 320 ? '…' : ''}</td>
        <td><button class="btn" title="Xem toàn bộ câu trả lời của lượt chạy này và gõ lệnh trả lời cho Claude" onClick=${() => openLog({ project: l.project, video: l.item, step: l.gate, log: l.logFile, error: l.note || '(không có ghi chú)' })}>${l.logFile ? '📄 Xem log · ✎ gửi lệnh' : '✎ Gửi lệnh'}</button></td></tr>`)}
    </tbody></table></div>` : html`<p class="ctx" style=${{ margin: 16 }}>Chưa có lượt chạy nào.</p>`)
    : errors.length ? html`<div class="errp-b"><table><thead><tr><th>Dự án</th><th>Video</th><th>Bước</th><th>Nội dung lỗi</th><th>Hướng xử lý</th><th></th></tr></thead><tbody>
      ${errors.map(e => html`<tr key=${e.id} title=${fmtTime(Date.parse(e.at))}>
        <td><i class="pd" style=${{ background: pj(e.project).color }}></i>${pj(e.project).name}</td>
        <td><code>${e.video}</code><small>${fmtTime(Date.parse(e.at))}</small></td>
        <td>${e.step || '—'}</td>
        <td class="er">${plain(e.error)}</td>
        <td class="fx">${e.fix}<div><button class="btn" style=${{ marginTop: 6 }} title="Xem toàn bộ câu trả lời / lỗi của lượt chạy này và gõ lệnh trả lời cho Claude" onClick=${() => openLog(e)}>${e.log ? '📄 Xem log · ✎ gửi lệnh' : '✎ Gửi lệnh'}</button></div></td>
        <td><button class="btn ghost" title="Đã xử lý — bỏ khỏi danh sách" onClick=${() => dismiss({ id: e.id })}>✓</button></td></tr>`)}
    </tbody></table></div>` : html`<p class="ctx" style=${{ margin: 16 }}>Không có lỗi nào. 🎉</p>`}
  </div>`;
}

// ---------- bảng theo dõi video đã đăng: mọi video có link, gom theo dự án + playlist ----------
function PublishedPanel({ projects, onClose, onOpen }) {
  const [miss, setMiss] = useState(false), [q, setQ] = useState('');
  const has = it => !!(it.links && (it.links.video || Object.keys(it.links.shorts || {}).length));
  const kw = q.trim().toLowerCase();
  const groups = [];
  let nHas = 0, nMiss = 0, nShort = 0;
  for (const p of projects) {
    const byPl = new Map();
    for (const it of p.items) {
      const h = has(it); if (h) { nHas++; nShort += Object.keys(it.links.shorts || {}).length; } else if (it.done) nMiss++;
      if (!(h || (miss && it.done))) continue;
      if (kw && !(it.title + ' ' + it.id).toLowerCase().includes(kw)) continue;
      const k = it.playlist || '';
      if (!byPl.has(k)) byPl.set(k, { id: k, name: it.playlist ? (it.playlistName || it.playlist) : '', url: (it.links && it.links.playlist) || '', at: it.playlistAt || 0, items: [] });
      byPl.get(k).items.push(it);
    }
    for (const g of [...byPl.values()].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))) { g.items.sort((a, b) => b.id.localeCompare(a.id)); groups.push({ p, g }); }   // trong playlist: video đăng sau xếp trước
  }
  const textOf = ({ p, g }) => [`${p.name}${g.name ? ' · ' + g.name : ''}${g.url ? '\nPlaylist: ' + g.url : ''}`,
    ...g.items.filter(has).map(it => [`${it.title}${it.links.video ? '\n' + it.links.video : ''}`, ...Object.entries(it.links.shorts || {}).map(([k, v]) => `  ${k}: ${v}`)].join('\n'))].join('\n\n');
  return html`<div class="errp pubp" onPointerDown=${e => e.stopPropagation()}>
    <div class="errp-h"><b>🔗 Video đã đăng</b><small style=${{ color: 'var(--dim)' }}>${nHas} video có link · ${nShort} Short${nMiss ? ` · ${nMiss} video xong chưa có link` : ''}</small><span class="sp"></span>
      <input class="pubq" placeholder="Tìm video…" value=${q} onInput=${e => setQ(e.target.value)} />
      ${nMiss ? html`<label style=${{ display: 'flex', gap: 5, alignItems: 'center', color: 'var(--dim)', cursor: 'pointer' }}><input type="checkbox" checked=${miss} onChange=${e => setMiss(e.target.checked)} />Hiện video chưa có link</label>` : null}
      ${groups.length ? html`<button class="btn" title="Chép toàn bộ danh sách đang hiện (tên + link)" onClick=${e => copyLink(groups.map(textOf).join('\n\n———\n\n'), e)}>⧉ Chép tất cả</button>` : null}
      <button class="btn ghost" title="Đóng" onClick=${onClose}>✕</button></div>
    ${groups.length ? html`<div class="errp-b"><table><tbody>
      ${groups.map(({ p, g }) => html`<${React.Fragment} key=${p.id + '/' + g.id}>
        <tr class="grp"><td colspan="3"><i class="pd" style=${{ background: p.color }}></i><b style=${{ color: p.color }}>${p.name}</b>${g.name ? ' · ' + g.name : ''} <small style=${{ display: 'inline' }}>${g.items.length} video</small>
          ${g.url ? html` <${LinkChip} u=${g.url} label="🎞 Playlist" />` : null}
          <button class="btn ghost cp" style=${{ float: 'right' }} title="Chép tên + link của nhóm này" onClick=${e => copyLink(textOf({ p, g }), e)}>⧉ nhóm</button></td></tr>
        ${g.items.map(it => html`<tr key=${it.id} class=${has(it) ? '' : 'nolink'}>
          <td class="vt"><a href="#" onClick=${e => { e.preventDefault(); onOpen(p.id, it.id); }} title="Mở ô sửa link">${it.title}</a><small>${it.id} · <a href="#" style=${{ color: 'var(--done)' }} onClick=${e => { e.preventDefault(); onOpen(p.id, it.id, 'meta'); }}>📝 metadata</a></small></td>
          <td class="vl">${it.links && it.links.video ? html`<${LinkChip} u=${it.links.video} label="▶ Video dài" />` : html`<span class="none">chưa có link video dài</span>`}</td>
          <td class="vs">${Object.entries((it.links && it.links.shorts) || {}).map(([k, v]) => html`<${LinkChip} key=${k} u=${v} label=${'📱 ' + k} />`)}</td>
        </tr>`)}
      <//>`)}
    </tbody></table></div>` : html`<p class="ctx" style=${{ margin: 16 }}>${kw ? 'Không có video nào khớp.' : 'Chưa có video nào có link.'}</p>`}
  </div>`;
}

// ---------- lịch đăng cả tuần (lich-dang.json): nút trên thanh mở bảng Thứ 2 → Chủ nhật, hôm nay được tô nổi ----------
const DOW_VI = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const pad2 = n => String(n).padStart(2, '0');
const dayLabel = d => `${DOW_VI[d.getDay()]} ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
const lichDay = (lich, dow) => ((lich && lich.days) || []).find(x => x.dow === dow) || { dow, name: DOW_VI[dow], posts: [] };
const isLong = x => /video\s*dài/i.test(x.format || '');
function SchedulePanel({ lich, onClose }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  const dow = now.getDay(), hm = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
  const order = [1, 2, 3, 4, 5, 6, 0];
  const dateOf = d => { const x = new Date(now); x.setDate(now.getDate() + (order.indexOf(d) - order.indexOf(dow))); return x; };   // ngày trong tuần này (Thứ 2 → Chủ nhật)
  const fmt = x => html`<b class=${isLong(x) ? 'fl' : ''}>${isLong(x) ? '🎬' : '📱'} ${x.format}</b>${x.cluster ? html`<small>(${x.cluster})</small>` : null}`;
  const textDay = (d, date) => [`${d.name}${date ? ' ' + pad2(date.getDate()) + '/' + pad2(date.getMonth() + 1) : ''}`, ...d.posts.map(x => `${x.time} · ${x.format}${x.cluster ? ' (' + x.cluster + ')' : ''}\n  ${x.role}\n  → ${x.goal}`)].join('\n');
  return html`<div class="errp pubp lichp" onPointerDown=${e => e.stopPropagation()}>
    <div class="errp-h"><b>📅 Lịch đăng cả tuần</b><small style=${{ color: 'var(--dim)' }}>${dayLabel(now)}/${now.getFullYear()} · ${hm}</small><span class="sp"></span>
      <button class="btn" title="Chép lịch cả tuần" onClick=${e => copyLink(order.map(d => textDay(lichDay(lich, d), dateOf(d))).join('\n\n'), e)}>⧉ Chép</button>
      <button class="btn ghost" title="Đóng" onClick=${onClose}>✕</button></div>
    ${!lich ? html`<p class="ctx" style=${{ margin: 16 }}>Đang tải lịch…</p>` : html`<div class="errp-b"><table>
      <thead><tr><th>Thứ</th><th>Khung giờ</th><th>Định dạng</th><th>Vai trò & Liên kết nội dung</th><th>Mục tiêu thuật toán</th></tr></thead><tbody>
      ${order.map(d => { const day = lichDay(lich, d), dt = dateOf(d); return (day.posts.length ? day.posts : [null]).map((x, i) => html`<tr key=${d + '-' + i} class=${(d === dow ? 'today ' : '') + (i === 0 ? 'first' : '')}>
        <td class="dw">${i === 0 ? html`<b>${day.name}</b><small>${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}${d === dow ? ' · hôm nay' : ''}</small>` : null}</td>
        ${x ? html`<td class="tm">${x.time}</td><td class="fm">${fmt(x)}</td><td>${x.role}</td><td class="gl">${x.goal}</td>` : html`<td colspan="4" class="none">không có bài</td>`}</tr>`); })}
      </tbody></table></div>`}
    <div class="lich-f">${(lich && lich.title) || ''} · sửa trong <code>lich-dang.json</code></div>
  </div>`;
}

// ---------- ứng dụng ----------
function App() {
  const [state, setState] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [control, setControl] = useState({ queue: [], log: [] });
  const [online, setOnline] = useState(true);
  const [board, setBoard] = useState(null);
  const [layout, setLayout] = useState({ zones: {}, cards: {}, collapsed: {} });
  const [sel, setSel] = useState(null);          // { pid, id, tab }
  const [map, setMap] = useState(null);          // { pid, id } — sơ đồ bước đang mở
  const [jobsOpen, setJobsOpen] = useState(false);
  const [errOpen, setErrOpen] = useState(false), [pubOpen, setPubOpen] = useState(false), [lichOpen, setLichOpen] = useState(false), [lich, setLich] = useState(null);
  useEffect(() => { api('/api/lich').then(setLich).catch(() => setLich({ days: [] })); }, [lichOpen]);
  const [activeJob, setActiveJob] = useState(null);
  const [jobMeta, setJobMeta] = useState({});   // jobId -> { video }
  const [light, setLight] = useState(null);
  const [msg, setMsg] = useState('');
  const [host, setHost] = useState(null);
  const apiRef = useRef(null), worldRef = useRef(null), view = useRef({ sx: 0, sy: 0, z: 1 });
  const sceneRef = useRef(null), layoutRef = useRef(layout), saveT = useRef(0), lastVer = useRef(-1), drag = useRef(null), fitted = useRef(false), toastT = useRef(0);
  layoutRef.current = layout;

  const toast = useCallback(t => { setMsg(t); clearTimeout(toastT.current); toastT.current = setTimeout(() => setMsg(''), 2600); }, []);
  sayCopied = toast;

  useEffect(() => {
    api('/api/board').then(b => {
      b = b || {};
      sceneRef.current = b.scene || null;
      if (b.layout) setLayout({ zones: {}, cards: {}, collapsed: {}, ...b.layout });
      fitted.current = !!(b.scene && b.scene.appState);
      setBoard(b);
    }).catch(() => setBoard({}));
    const es = new EventSource(withK('/api/events'));
    es.addEventListener('state', e => { const s = JSON.parse(e.data); if (s.at) setState(s); setOnline(true); });
    es.addEventListener('jobs', e => setJobs(JSON.parse(e.data)));
    es.addEventListener('control', e => setControl(JSON.parse(e.data)));
    es.onerror = () => setOnline(false);
    es.onopen = () => setOnline(true);
    return () => es.close();
  }, []);

  const save = useCallback(() => {
    clearTimeout(saveT.current);
    saveT.current = setTimeout(() => {
      api('/api/board', { method: 'PUT', body: JSON.stringify({ scene: sceneRef.current, layout: layoutRef.current }) }).catch(() => toast('Không lưu được bảng'));
    }, 1200);
  }, []);
  const layoutLoaded = useRef(false);
  useEffect(() => { if (!board) return; if (!layoutLoaded.current) { layoutLoaded.current = true; return; } save(); }, [layout]);

  const applyView = () => { const w = worldRef.current; if (!w) return; const { sx, sy, z } = view.current; w.style.transform = `scale(${z}) translate(${sx}px, ${sy}px)`; };
  useLayoutEffect(applyView);

  const setView = (sx, sy, z) => {
    view.current = { sx, sy, z }; applyView();
    apiRef.current && apiRef.current.updateScene({ appState: { scrollX: sx, scrollY: sy, zoom: { value: z } } });
  };

  const onChange = useCallback((els, app, files) => {
    view.current = { sx: app.scrollX, sy: app.scrollY, z: app.zoom.value }; applyView();
    let ver = els.length; for (const e of els) ver += e.version;
    ver += Object.keys(files || {}).length * 7919;
    const prev = sceneRef.current && sceneRef.current.appState;
    sceneRef.current = { elements: els.filter(e => !e.isDeleted), files, appState: { scrollX: app.scrollX, scrollY: app.scrollY, zoom: app.zoom } };
    const moved = !prev || prev.scrollX !== app.scrollX || prev.scrollY !== app.scrollY || (prev.zoom && prev.zoom.value) !== app.zoom.value;
    if (ver !== lastVer.current) { if (lastVer.current !== -1) save(); lastVer.current = ver; }
    else if (moved) save();
  }, []);

  // gắn lớp thẻ vào trong Excalidraw (trên canvas, dưới thanh công cụ)
  useEffect(() => {
    if (!board) return;
    let tries = 0;
    const t = setInterval(() => {
      const cv = document.querySelector('.excalidraw canvas.interactive') || document.querySelector('.excalidraw canvas');
      if (cv || ++tries > 60) {
        clearInterval(t);
        const d = document.createElement('div'); d.className = 'ov';
        if (cv) cv.after(d); else (document.querySelector('.excalidraw') || document.body).appendChild(d);
        setHost(d);
      }
    }, 100);
    return () => clearInterval(t);
  }, [board]);

  // cuộn / phóng to khi con trỏ nằm trên thẻ
  useEffect(() => {
    if (!host) return;
    const onWheel = e => {
      if (!e.target.closest('.card,.chip,.zone-h,.sec-h')) return;
      e.preventDefault();
      const { sx, sy, z } = view.current, r = host.getBoundingClientRect();
      const cx = e.clientX - r.left, cy = e.clientY - r.top;
      if (e.ctrlKey || e.metaKey) {
        const nz = Math.min(30, Math.max(0.1, z * Math.exp(-e.deltaY * 0.0025)));
        setView(sx + cx / nz - cx / z, sy + cy / nz - cy / z, nz);
      } else if (e.shiftKey) setView(sx - e.deltaY / z, sy, z);
      else setView(sx - e.deltaX / z, sy - e.deltaY / z, z);
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, [host]);

  const zones = useMemo(() => state ? computeZones(state.projects, layout) : [], [state, layout]);

  const fit = useCallback(() => {
    if (!zones.length) return;
    const minX = Math.min(...zones.map(z => z.x)) - 60, minY = Math.min(...zones.map(z => z.y)) - 90;
    const maxX = Math.max(...zones.map(z => z.x + z.w)) + 60, maxY = Math.max(...zones.map(z => z.y + Math.min(z.h, 1400))) + 60;
    const W = innerWidth, H = innerHeight - 150;
    const z = Math.min(1, W / (maxX - minX), H / (maxY - minY));
    setView(-minX + (W / z - (maxX - minX)) / 2, -minY + 70 / z, z);
  }, [zones]);
  useEffect(() => { if (host && zones.length && !fitted.current) { fitted.current = true; setTimeout(fit, 80); } }, [host, zones.length]);

  // kéo thẻ / vùng
  const onDown = (e, t) => {
    if (e.button !== 0 || e.target.closest('button,a,video,input')) return;
    e.stopPropagation(); e.preventDefault();
    drag.current = { ...t, x0: e.clientX, y0: e.clientY, moved: false };
    const mv = ev => {
      const d = drag.current; if (!d) return;
      if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 4) return;
      d.moved = true;
      const dx = (ev.clientX - d.x0) / view.current.z, dy = (ev.clientY - d.y0) / view.current.z;
      if (d.kind === 'card') setLayout(L => ({ ...L, cards: { ...L.cards, [d.key]: { x: Math.round(d.x + dx), y: Math.round(d.y + dy) } } }));
      if (d.kind === 'zone') setLayout(L => ({ ...L, zones: { ...L.zones, [d.key]: { x: Math.round(d.x + dx), y: Math.round(d.y + dy) } } }));
    };
    const upf = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', upf);
      const d = drag.current; drag.current = null;
      if (d && !d.moved && (d.kind === 'card' || d.kind === 'chip')) setSel({ pid: d.pid, id: d.id, tab: 'tong' });
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', upf);
  };

  const runAction = async (project, item, a, picks) => {
    if (!confirm(`Chạy “${a.name}” cho ${item.id}${picks.length ? ' (' + picks.join(', ') + ')' : ''}?`)) return;
    try {
      const r = await api('/api/action', { method: 'POST', body: JSON.stringify({ p: project.id, item: item.id, action: a.id, picks }) });
      setJobMeta(m => ({ ...m, [r.id]: { video: '' } }));
      setActiveJob(r.id); setJobsOpen(true);
    } catch (e) { toast(e.message); }
  };
  const run = async (project, c, mode, item) => {
    const vn = vidName(item);
    if (!confirm(`${mode === 'terminal' ? 'Mở trong Terminal' : 'Chạy'} “${c.name}”\nDự án: ${project.name}${vn ? '\nVideo đang mở: ' + vn : ''}`)) return;
    try {
      const r = await api('/api/run', { method: 'POST', body: JSON.stringify({ p: project.id, cmd: c.file, mode }) });
      if (r.terminal) toast('Đã mở Terminal trên Mac'); else { setJobMeta(m => ({ ...m, [r.id]: { video: vn } })); setActiveJob(r.id); setJobsOpen(true); }
    } catch (e) { toast(e.message); }
  };

  const resetLayout = () => { if (confirm('Xếp lại vị trí mọi thẻ và vùng về mặc định? (hình vẽ tay giữ nguyên)')) { setLayout(L => ({ zones: {}, cards: {}, collapsed: L.collapsed })); setTimeout(fit, 60); } };

  const initialData = useMemo(() => board && ({
    elements: (board.scene && board.scene.elements) || [],
    files: (board.scene && board.scene.files) || {},
    appState: { viewBackgroundColor: '#eef4f0', currentItemStrokeColor: '#1e1e1e', currentItemFontFamily: 1, currentItemRoughness: 1,
      ...(board.scene && board.scene.appState ? board.scene.appState : {}) },
    scrollToContent: false,
  }), [board]);

  if (!board || !state) return html`<div class="loading">${online ? 'Đang mở bảng…' : 'Không kết nối được máy chủ'}</div>`;

  const selP = sel && state.projects.find(p => p.id === sel.pid);
  const selI = selP && sel.id ? selP.items.find(i => i.id === sel.id) : null;
  const mapP = map && state.projects.find(p => p.id === map.pid);
  const mapI = mapP ? mapP.items.find(i => i.id === map.id) : null;
  const all = state.projects.flatMap(p => p.items);
  const running = jobs.filter(j => !j.end).length;

  const world = html`<div class="world" ref=${worldRef}>
    ${zones.map(z => html`<div key=${z.p.id} class="zone" style=${{ left: z.x, top: z.y, width: z.w, height: z.h, borderColor: z.p.color + '50' }}>
      <div class="zone-h" onPointerDown=${e => onDown(e, { kind: 'zone', key: z.p.id, x: z.x, y: z.y })}>
        <h2 style=${{ color: z.p.color }}>${z.p.name}</h2>
        <span class="cnt">${z.nActive} đang làm · ${z.nWait} chờ bạn · ${z.nDone} xong</span>
        ${z.p.error ? html`<span class="badge w" title=${z.p.error}>lỗi đọc</span>` : null}
        <button class="btn" onClick=${() => setSel({ pid: z.p.id, id: null, tab: 'lenh' })}>⚙ Lệnh</button>
        <button class="btn ghost" title="Duyệt tệp" onClick=${() => setSel({ pid: z.p.id, id: null, tab: 'tep' })}>📁</button>
        <button class="btn ghost" title="Tải ảnh vào thư viện" onClick=${() => setSel({ pid: z.p.id, id: null, tab: 'anh' })}>🖼</button>
      </div>
      ${z.cards.map(c => html`<${Card} key=${c.key} c=${c} p=${z.p} selected=${!!(sel && sel.pid === z.p.id && sel.id === c.it.id)} onDown=${onDown} onOpen=${(pid, id, tab) => tab === 'map' && StepMap ? (setSel(null), setMap({ pid, id })) : setSel({ pid, id, tab: tab || 'tong' })} />`)}
      ${z.nDone ? html`<div class="sec-h" style=${{ top: z.ySec }}>Đã xong (${z.nDone})
        <button class="btn ghost" onClick=${() => setLayout(L => ({ ...L, collapsed: { ...L.collapsed, [z.p.id]: !L.collapsed[z.p.id] } }))}>${z.open ? 'Thu gọn' : 'Hiện'}</button></div>` : null}
      ${z.heads.map(hd => html`<div key=${'h' + hd.label} class="pl-h" style=${{ top: hd.y }}>🎞 ${hd.label} <small>${hd.n} video</small>${hd.url ? html` <a class="lk" href=${hd.url} target="_blank" rel="noopener" title=${'Mở playlist: ' + hd.url}>↗ playlist</a><${CopyBtn} u=${hd.url} cls="lk cpb" />` : null}</div>`)}
      ${z.chips.map(c => html`<${Chip} key=${c.key} c=${c} p=${z.p} onDown=${onDown} />`)}
    </div>`)}
  </div>`;

  return html`<div style=${{ position: 'fixed', inset: 0 }}>
    <${Excalidraw}
      excalidrawAPI=${a => { apiRef.current = a; }}
      theme="dark" langCode="vi-VN"
      initialData=${initialData}
      onChange=${onChange}
      UIOptions=${{ canvasActions: { loadScene: false, export: false, saveToActiveFile: false, toggleTheme: false } }}
    />
    ${host ? ReactDOM.createPortal(world, host) : null}
    <div class="bar">
      <span class=${'dot' + (online ? '' : ' off')} title=${online ? 'Đang kết nối' : 'Mất kết nối'}></span>
      <span>${all.filter(i => !i.done).length} đang làm · <b style=${{ color: 'var(--wait)' }}>${all.filter(i => i.waiting.length).length} chờ bạn</b></span>
      <span style=${{ color: 'var(--faint)' }}>${fmtTime(state.at)}</span>
      <button class="btn" onClick=${fit}>⤢ Toàn cảnh</button>
      ${control.queue.length ? html`<span class="badge w" title=${control.queue.map(q => `${q.project}/${q.item} · ${q.gate}`).join('\n')}>⏳ ${control.queue.length} lệnh chờ Claude</span>` : null}
      ${(control.errors || []).length ? html`<button class="btn errbtn" title="Xem lỗi và hướng xử lý" onClick=${() => setErrOpen(o => o === 'loi' ? false : 'loi')}>⚠ ${control.errors.length} lỗi</button>` : null}
      <button class="btn" title="Các lượt Claude đã chạy gần đây: xem log, gõ lệnh trả lời hoặc yêu cầu sửa" onClick=${() => setErrOpen(o => o === 'chay' ? false : 'chay')}>📄 Log lệnh</button>
      <button class="btn" title="Lịch đăng cả tuần (hôm nay được tô nổi)" onClick=${() => setLichOpen(o => !o)}>📅 Lịch đăng tuần</button>
      <button class="btn" title="Theo dõi video đã đăng: link video dài, Shorts, playlist" onClick=${() => setPubOpen(o => !o)}>🔗 Đã đăng ${all.filter(i => i.links && (i.links.video || Object.keys(i.links.shorts || {}).length)).length}</button>
      <button class="btn" onClick=${() => setJobsOpen(o => !o)}>▶ Lệnh${running ? ` (${running} đang chạy)` : ''}</button>
      <button class="btn ghost" title="Xếp lại thẻ về mặc định" onClick=${resetLayout}>↺</button>
    </div>
    ${mapP && mapI ? html`<${StepMap} project=${mapP} item=${mapI} control=${control} onClose=${() => setMap(null)} onOpenPanel=${t => setSel({ pid: mapP.id, id: mapI.id, tab: t })} toast=${toast} setLight=${setLight} />` : null}
    ${selP ? html`<${Panel} project=${selP} item=${selI} tab=${sel.tab} setTab=${t => setSel(s => ({ ...s, tab: t }))} onClose=${() => setSel(null)} onRun=${run} onAction=${runAction} toast=${toast} setLight=${setLight} control=${control} onMap=${selI && StepMap ? () => { setMap({ pid: selP.id, id: selI.id }); setSel(null); } : null} />` : null}
    ${lichOpen ? html`<${SchedulePanel} lich=${lich} onClose=${() => setLichOpen(false)} />` : null}
    ${pubOpen ? html`<${PublishedPanel} projects=${state.projects} onClose=${() => setPubOpen(false)} onOpen=${(pid, id, tab) => { setPubOpen(false); setSel({ pid, id, tab: tab || 'link' }); }} />` : null}
    ${errOpen ? html`<${ErrorsPanel} key=${errOpen} errors=${control.errors || []} runs=${control.log || []} tab0=${errOpen === 'chay' ? 'chay' : 'loi'} projects=${state.projects} onClose=${() => setErrOpen(false)} toast=${toast} />` : null}
    ${jobsOpen ? html`<${Jobs} jobs=${jobs} meta=${jobMeta} active=${activeJob} setActive=${setActiveJob} onClose=${() => setJobsOpen(false)} projects=${state.projects} />` : null}
    ${light ? html`<div class="lightbox" onClick=${() => setLight(null)}><img src=${light} /></div>` : null}
    ${msg ? html`<div class="toast">${msg}</div>` : null}
    ${state.ver !== CLIENT_VER ? html`<div class="toast warnbar">⚠ Máy chủ bảng đang chạy bản cũ — khởi động lại bảng (Ctrl+C trong cửa sổ Terminal rồi bấm đúp <b>Mo Bang Video.command</b>) để dùng tính năng mới.</div>` : null}
  </div>`;
}

ReactDOM.createRoot(document.getElementById('root')).render(html`<${App} />`);
})();
