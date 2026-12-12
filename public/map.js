// Sơ đồ bước của một video: canvas kéo/zoom, mỗi bước là một node nối bằng đường cong, xem nội dung từng bước,
// duyệt / chạy bước / gửi lệnh tuỳ ý cho Claude (ghi vào control/claude-control.txt). Nạp trước app.js, app.js gọi window.SBMap(...)
(() => {
window.SBMap = ({ React, html, api, media, base, fmtTime, fmtSize, StatusPill, STATUS_VI, vidName, TEXT, IMG, VID, AUD }) => {
const { useState, useEffect, useRef, useMemo, useCallback } = React;
const NW = 340, GAP = 90, HEADW = 300, X0 = 60, Y0 = 110, STAG = 64, ANCH = 30, COLS = 4, ROWH = 600;
const EDGE = { done: 'var(--done)', running: 'var(--run)', current: 'var(--run)', waiting: 'var(--wait)', failed: 'var(--bad)' };
const DOT = { done: '✓', running: '⏳', current: '▶', waiting: '✋', failed: '⚠', skipped: '—', pending: '·' };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const short = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;

// ---------- xem chi tiết dạng dễ đọc: kịch bản (.md), hoạt cảnh, storyboard, soát storyboard, shorts ----------
const inline = t => String(t).split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g).map((x, i) =>
  x.startsWith('**') && x.endsWith('**') && x.length > 4 ? html`<b key=${i}>${x.slice(2, -2)}</b>`
  : x.startsWith('`') && x.endsWith('`') && x.length > 2 ? html`<code key=${i}>${x.slice(1, -1)}</code>`
  : x.length > 2 && x[0] === '*' && x.endsWith('*') ? html`<i key=${i}>${x.slice(1, -1)}</i>` : x);
function Markdown({ text }) {
  const out = []; const L = String(text).split(/\r?\n/); let i = 0, k = 0;
  while (i < L.length) {
    const l = L[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { out.push(html`<div key=${k++} class=${'md-h h' + m[1].length}>${inline(m[2])}</div>`); i++; continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { out.push(html`<hr key=${k++} />`); i++; continue; }
    if (/^\s*>/.test(l)) { const b = []; while (i < L.length && /^\s*>/.test(L[i])) b.push(L[i++].replace(/^\s*>\s?/, '')); out.push(html`<blockquote key=${k++}>${inline(b.join(' '))}</blockquote>`); continue; }
    if (/^\s*\|/.test(l)) {
      const rows = []; while (i < L.length && /^\s*\|/.test(L[i])) rows.push(L[i++].trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
      const body = rows.filter(r => !r.every(c => /^:?-{2,}:?$/.test(c)));
      out.push(html`<table key=${k++} class="md-t"><tbody>${body.map((r, ri) => html`<tr key=${ri}>${r.map((c, ci) => ri === 0 ? html`<th key=${ci}>${inline(c)}</th>` : html`<td key=${ci}>${inline(c)}</td>`)}</tr>`)}</tbody></table>`); continue;
    }
    if (/^\s*([-*]|\d+[.)])\s+/.test(l)) {
      const b = []; while (i < L.length && /^\s*([-*]|\d+[.)])\s+/.test(L[i])) b.push(L[i++].replace(/^\s*([-*]|\d+[.)])\s+/, ''));
      out.push(html`<ul key=${k++}>${b.map((x, j) => html`<li key=${j}>${inline(x)}</li>`)}</ul>`); continue;
    }
    const p = []; while (i < L.length && L[i].trim() && !/^(#{1,4}\s|\s*>|\s*\||\s*([-*]|\d+[.)])\s+)/.test(L[i])) p.push(L[i++]);
    out.push(html`<p key=${k++}>${inline(p.join(' '))}</p>`);
  }
  return html`<div class="md">${out}</div>`;
}
const SKIPK = /^(src|focus|grade|move|at|joinAt|highlightAt|subAt|tone|glyph|initials|bg|kind|id)$/;
const flat = (v, n = 6, out = []) => { if (out.length >= n || v == null) return out; if (typeof v === 'string') { if (v.trim()) out.push(v.trim()); } else if (typeof v === 'number') out.push(String(v)); else if (Array.isArray(v)) for (const x of v) flat(x, n, out); else if (typeof v === 'object') for (const [kk, x] of Object.entries(v)) if (!SKIPK.test(kk)) flat(x, n, out); return out; };
const sec = s => { const m = Math.floor(s / 60), r = Math.round(s % 60); return `${m}:${String(r).padStart(2, '0')}`; };

function HoatCanhView({ d, project, item }) {
  const sc = d.scenes || [], base = `out/${item.group}/${item.id}/hoat-canh/`;
  if (!sc.length) return html`<p class="ctx">Video này không có cảnh hoạt cảnh nào (scenes rỗng).</p>`;
  return html`<div>
    <div class="rv-sum">${sc.length} cảnh · ${sc.filter(s => s.locked).length} đã khoá${d.tong ? ` · ${d.tong.giay || 0}s (${d.tong.phanTram || 0}% video)` : ''}</div>
    ${sc.map(s => html`<div key=${s.sid} class=${'rv-card' + (s.locked ? ' ok' : '')}>
      <div class="rv-h"><b>${s.sid}</b> <span>${s.name}</span> <small>${s.kind || ''}${s.sec ? ` · ${s.sec}s` : ''}${s.scene != null ? ` · cảnh ${s.scene}` : ''}</small><span class="sp"></span>${s.locked ? html`<span class="rv-tag ok">đã khoá</span>` : html`<span class="rv-tag">chưa khoá</span>`}</div>
      ${s.cau ? html`<div class="rv-q">“${s.cau}”</div>` : null}
      ${s.luanDiem ? html`<div class="rv-row"><b>Luận điểm:</b> ${s.luanDiem}</div>` : null}
      ${s.diemGay ? html`<div class="rv-row"><b>Điểm gãy:</b> ${s.diemGay}</div>` : null}
      ${(s.steps || []).length ? html`<div class="rv-steps">${s.steps.map((st, i) => html`<span key=${i} class="rv-chip">${st.step}${st.cue ? ` · “${st.cue}”` : ''}</span>`)}</div>` : null}
      <video controls preload="none" class="rv-vid" src=${media(project.id, `${base}${s.sid}-${s.name}.mp4`)} onError=${e => { e.currentTarget.style.display = 'none'; }}></video>
    </div>`)}
  </div>`;
}

function StoryboardView({ d, project }) {
  const shots = d.shots || [], ch = d.chapters || [];
  const chOf = sc => { let c = null; for (const x of ch) if (x.scene <= sc) c = x; return c; };
  let last = null;
  return html`<div>
    <div class="rv-sum">${d.title || d.id} · ${shots.length} khung · ${d.width}×${d.height} ${d.fps ? d.fps + 'fps' : ''}${ch.length ? ` · ${ch.length} chương` : ''}</div>
    ${shots.map((s, i) => {
      const c = chOf(s.scene), head = c && c !== last ? (last = c, html`<div class="rv-ch">${c.numeral || ''} ${c.title} <small>${c.label || ''} · ${sec(c.from)}–${sec(c.to)}</small></div>`) : null;
      const t = flat(s.props, 5);
      return html`<${React.Fragment} key=${i}>${head}<div class="rv-shot">
        ${s.props && s.props.src ? html`<img loading="lazy" draggable="false" src=${media(project.id, 'public/' + s.props.src)} onError=${e => { e.currentTarget.style.display = 'none'; }} />` : html`<span class="rv-ph">${s.template}</span>`}
        <div class="rv-st"><b>${sec(s.from)}</b>–${sec(s.to)} <span class="rv-tag">${s.template}</span>${s.scene != null ? html` <small>cảnh ${s.scene}</small>` : null}
          <div>${t.join(' · ')}</div></div>
      </div><//>`;
    })}
  </div>`;
}

function ReviewSbView({ d }) {
  const loi = d.loi || [], by = m => loi.filter(x => x.muc === m), LB = { chan: 'Lỗi chặn', 'nen-sua': 'Nên sửa', 'ghi-chu': 'Ghi chú' };
  return html`<div>
    <div class=${'rv-sum ' + (d.pass ? 'okc' : 'badc')}>${d.pass ? '✓ Đạt' : '⚠ Chưa đạt'} · vòng ${d.vong || 1}${d.model ? ' · ' + d.model : ''} · ${loi.length} mục${d.may ? ` · máy soát: ${d.may.errors ?? 0} lỗi, ${d.may.warnings ?? 0} cảnh báo` : ''}</div>
    ${['chan', 'nen-sua', 'ghi-chu'].map(m => by(m).length ? html`<div key=${m}><div class="rv-ch">${LB[m]} (${by(m).length})</div>
      ${by(m).map((x, i) => html`<div key=${i} class=${'rv-card ' + m}><div class="rv-h"><b>${x.ma || ''}</b><small>${x.scene != null ? 'cảnh ' + x.scene : ''}${x.from != null ? ` · ${sec(x.from)}` : ''}</small></div>
        ${x.thay ? html`<div class="rv-row"><b>Vấn đề:</b> ${typeof x.thay === 'string' ? x.thay : JSON.stringify(x.thay)}</div>` : null}
        ${x.sua ? html`<div class="rv-row"><b>Sửa:</b> ${x.sua}</div>` : null}</div>`)}</div>` : null)}
    ${(d.thayThe || []).length ? html`<div class="rv-ch">Ảnh thay thế (${d.thayThe.length})</div>${d.thayThe.map((x, i) => html`<div key=${i} class="rv-card"><div class="rv-h"><code>${x.image}</code></div>${x.lyDo ? html`<div class="rv-row">${x.lyDo}</div>` : null}${x.promptMoi ? html`<div class="rv-row"><b>Prompt mới:</b> ${x.promptMoi}</div>` : null}</div>`)}` : null}
    ${(d.viecCuaNguoi || []).length ? html`<div class="rv-ch">Việc của bạn</div><ul>${d.viecCuaNguoi.map((x, i) => html`<li key=${i}>${typeof x === 'string' ? x : JSON.stringify(x)}</li>`)}</ul>` : null}
  </div>`;
}

function ShortsView({ d }) {
  const sh = d.shorts || [];
  return html`<div><div class="rv-sum">${sh.length} Shorts</div>${sh.map(s => html`<div key=${s.id} class="rv-card">
    <div class="rv-h"><b>${s.id}</b> <span>${s.tieuDe || ''}</span> <small>${s.voice || ''}${s.dang ? ' · ' + s.dang : ''}</small><span class="sp"></span><span class="rv-tag">${s.trangThai || ''}</span></div>
    ${s.loi ? html`<div class="rv-q">${s.loi}</div>` : null}
    ${s.cat ? html`<div class="rv-row"><b>Cắt từ video chính:</b> ${typeof s.cat === 'string' ? s.cat : JSON.stringify(s.cat)}</div>` : null}
    ${s.thuPhap ? html`<div class="rv-row"><b>Thủ pháp:</b> ${s.thuPhap}</div>` : null}</div>`)}</div>`;
}

function RichView({ view, project, item }) {
  const [raw, setRaw] = useState(false);
  useEffect(() => { setRaw(false); }, [view.f]);
  if (view.text == null) return html`<pre class="view">Đang tải…</pre>`;
  const name = view.f.split('/').pop(); let d = null, node = null;
  if (/\.md$/i.test(name)) node = html`<${Markdown} text=${view.text} />`;
  else if (/\.json$/i.test(name)) {
    try { d = JSON.parse(view.text); } catch {}
    if (d) {
      if (/^hoat-canh\.json$/i.test(name) && Array.isArray(d.scenes)) node = html`<${HoatCanhView} d=${d} project=${project} item=${item} />`;
      else if (Array.isArray(d.shots)) node = html`<${StoryboardView} d=${d} project=${project} />`;
      else if (/^review-storyboard\.json$/i.test(name) && Array.isArray(d.loi)) node = html`<${ReviewSbView} d=${d} />`;
      else if (/^shorts\.json$/i.test(name) && Array.isArray(d.shorts)) node = html`<${ShortsView} d=${d} />`;
    }
  }
  if (!node) return html`<pre class="view">${view.text}</pre>`;
  return html`<div><div class="rv-bar"><button class=${'btn ghost' + (!raw ? ' on' : '')} onClick=${() => setRaw(false)}>Dễ đọc</button><button class=${'btn ghost' + (raw ? ' on' : '')} onClick=${() => setRaw(true)}>Nguyên văn</button></div>
    ${raw ? html`<pre class="view">${view.text}</pre>` : node}</div>`;
}

// ---------- một bước ----------
function Node({ s, x, y, project, item, queue, onFile, onImg, onApprove, onTiep, onLenh, busy }) {
  const [more, setMore] = useState(false);
  const imgs = s.files.filter(f => f.kind === 'img'), vids = s.files.filter(f => f.kind === 'vid');
  const docs = s.files.filter(f => f.kind !== 'img' && f.kind !== 'vid');
  const sm = s.summary;
  const canApprove = s.gate && (item.gates || []).includes(s.gate);
  const canTiep = item.next === s.id && !item.done && !item.running && !(item.gates || []).length;
  const q = queue.filter(x => x.gate === s.id || (s.gate && x.gate === s.gate));
  const cls = ['node', s.status, canApprove && 'gate-wait'].filter(Boolean).join(' ');
  const checks = sm ? sm.checks : [], showChecks = more ? checks : checks.slice(0, 3);
  const showDocs = more ? docs : docs.slice(0, 6);
  const hidden = (checks.length - showChecks.length) + (docs.length - showDocs.length) + (sm ? (more ? 0 : (sm.decisions.length + sm.unsure.length)) : 0);
  return html`<div class=${cls} style=${{ left: x, top: y, width: NW, '--c': project.color }}>
    <div class="nh">
      <span class=${'ndot ' + s.status} title=${STATUS_VI[s.status] || s.status}>${DOT[s.status] || '·'}</span>
      <b class="nid">${s.id}</b>
      <span class="nlb" title=${s.label}>${s.label}</span>
      ${s.at ? html`<small class="nat">${fmtTime(s.at)}</small>` : null}
    </div>
    <div class="nb nscroll">
    ${s.type && s.type !== 'skill' ? html`<div class="ntype">${s.type === 'duyet' ? '✋ điểm duyệt' : s.type === 'cho' ? '⏸ chờ việc tay' : s.type === 'loop' ? '↻ vòng lặp' : s.type}${s.where ? ` · ${s.where}` : ''}${s.skills && s.skills.length ? ` · ${s.skills.join(', ')}` : ''}</div>` : null}
    ${s.ask ? html`<div class="nask">${s.ask}</div>` : null}
    ${s.gate ? html`<div class=${'ngate ' + s.approval}>${s.approval === 'approved' ? '✓ đã duyệt' : s.approval === 'rejected' ? '✏ yêu cầu sửa' : canApprove ? '✋ chờ bạn duyệt' : '○ chưa tới cổng duyệt'} <span>· ${s.gateVi}</span></div>` : null}
    ${s.note ? html`<div class="nnote">${s.note}</div>` : null}
    ${s.chips.length ? html`<div class="nchips">${s.chips.map((c, i) => html`<span key=${i} class=${'nchip' + (c.need != null && c.have < c.need ? ' miss' : c.need != null ? ' ok' : '')}>${c.label}${c.have != null ? ` ${c.have}${c.need != null ? '/' + c.need : ''}` : ''}</span>`)}</div>` : null}
    ${q.length ? html`<div class="nq">⏳ ${q.map(x => x.cmd === 'lenh' ? 'lệnh tuỳ ý' : x.cmd === 'tiep' ? 'chạy bước' : 'duyệt').join(', ')} · chờ Claude</div>` : null}
    ${s.status === 'running' ? html`<div class="nrun">⏳ Claude đang chạy bước này…</div>` : null}
    ${sm && (sm.status || sm.mode) ? html`<div class="nmeta">${[sm.mode, sm.status, sm.rounds && `vòng ${sm.rounds}`].filter(Boolean).join(' · ')}</div>` : null}
    ${showChecks.length ? html`<ul class="nchk">${showChecks.map((c, i) => html`<li key=${i} class=${/: ?(ok|true|đạt|pass)/i.test(c) ? 'ok' : /: ?(false|lỗi|loi|fail|thiếu)/i.test(c) ? 'bad' : ''}>${c}</li>`)}</ul>` : null}
    ${more && sm && sm.decisions.length ? html`<div class="nsec">Quyết định</div><ul class="nchk">${sm.decisions.map((c, i) => html`<li key=${i}>${c}</li>`)}</ul>` : null}
    ${more && sm && sm.unsure.length ? html`<div class="nsec">Chưa chắc</div><ul class="nchk">${sm.unsure.map((c, i) => html`<li key=${i} class="warn">${c}</li>`)}</ul>` : null}
    ${s.events && s.events.length ? html`<ul class="nev">${(more ? s.events : s.events.slice(-2)).map((e, i) => html`<li key=${i}><small>${fmtTime(e.at)}</small> ${e.text}</li>`)}</ul>` : null}
    ${vids.length ? html`<div class="nvid">${vids.slice(0, more ? 8 : 1).map(f => html`<video key=${f.f} controls preload="metadata" src=${media(project.id, f.f)} title=${f.f} />`)}${vids.length > 1 && !more ? html`<small>+${vids.length - 1} video</small>` : null}</div>` : null}
    ${imgs.length ? html`<div class="nimg">${imgs.slice(0, more ? 12 : 4).map(f => html`<img key=${f.f} loading="lazy" src=${media(project.id, f.f)} title=${f.f} onClick=${() => onImg(f)} />`)}</div>` : null}
    ${showDocs.length ? html`<ul class="nfiles">${showDocs.map((f, i) => html`<li key=${f.f} class="fp" onClick=${() => onFile(f)} title=${f.f}>
      <span>${f.kind === 'aud' ? '🔊' : '📄'}</span><span class="fn">${f.name}</span>${f.note ? html`<small class="fnote">${f.note}</small>` : null}<small>${fmtSize(f.size)}</small></li>
      ${f.preview && (more || f === showDocs.find(d => d.preview)) ? html`<pre class="fprev nscroll" key=${f.f + ':p'} onClick=${() => onFile(f)}>${f.preview}</pre>` : null}`)}</ul>` : null}
    ${!s.files.length && !s.chips.length && !checks.length && !(s.events && s.events.length) ? html`<div class="nempty">${s.status === 'pending' ? 'chưa chạy' : 'chưa có file'}</div>` : null}
    ${hidden > 0 || more ? html`<button class="btn ghost nmore" onClick=${() => setMore(m => !m)}>${more ? '− thu gọn' : `+ xem thêm (${hidden})`}</button>` : null}
    </div>
    <div class="nfoot">
      ${canApprove ? html`<button class="btn pri" disabled=${busy || q.some(x => x.cmd === 'duyet')} onClick=${() => onApprove(s.gate)}>✔ Duyệt ${s.gateVi}</button>` : null}
      ${canTiep ? html`<button class="btn pri" disabled=${busy || q.some(x => x.cmd === 'tiep')} onClick=${() => onTiep(s.id)}>▶ Chạy bước ${s.id}</button>` : null}
      <button class="btn" onClick=${() => onLenh(s.id)}>✎ Lệnh</button>
    </div>
  </div>`;
}

// ---------- ô gửi lệnh tuỳ ý ----------
function Composer({ project, item, step, setStep, steps, queue, log, onSend, onClose, busy }) {
  const [runLog, setRunLog] = useState(null);     // log đầy đủ của một lượt chạy đang xem
  const openRun = f => { setRunLog({ name: f, text: 'Đang tải…' }); api('/api/runlog?f=' + encodeURIComponent(f)).then(setRunLog).catch(e => setRunLog({ name: f, text: '⚠ ' + e.message })); };
  const [text, setText] = useState('');
  const ta = useRef(null);
  useEffect(() => { ta.current && ta.current.focus(); }, []);
  const quick = [
    step && `Chạy lại bước ${step} từ đầu.`,
    step && `Sửa kết quả bước ${step} theo góp ý sau: `,
    'Tóm tắt trạng thái video này và những gì còn thiếu.',
    'Kiểm tra lại toàn bộ file của video này, báo lỗi nếu có.',
  ].filter(Boolean);
  const send = async () => { if (await onSend(text, step, runLog && runLog.name)) setText(''); };   // đang mở log lượt chạy nào thì gửi kèm log đó làm ngữ cảnh
  return html`<div class="composer">
    <div class="ch">
      <b>✎ Gửi lệnh cho Claude</b>
      <span class="cctx" style=${{ color: project.color }}>${project.name} · <code>${vidName(item)}</code></span>
      <select class="libsel" value=${step} onChange=${e => setStep(e.target.value)}>
        <option value="">(không gắn bước)</option>
        ${steps.map(s => html`<option key=${s.id} value=${s.id}>${s.id} · ${s.label}</option>`)}
      </select>
      <button class="btn ghost" onClick=${onClose}>✕</button>
    </div>
    <div class="cquick">${quick.map(qk => html`<button key=${qk} class="btn ghost" onClick=${() => { setText(qk); ta.current && ta.current.focus(); }}>${short(qk, 44)}</button>`)}</div>
    <textarea ref=${ta} rows="3" placeholder="Gõ yêu cầu bằng lời thường, ví dụ: “Đổi tiêu đề chính sang phương án 2 rồi làm tiếp K6”. Claude sẽ dùng skill điều phối của dự án và dừng ở điểm dừng kế tiếp." value=${text}
      onInput=${e => setText(e.target.value)} onKeyDown=${e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') send(); }} />
    <div class="crow">
      <small>Ghi 1 dòng vào <code>control/claude-control.txt</code>; script theo dõi sẽ gọi Claude. ⌘/Ctrl+Enter để gửi.</small>
      <span class="sp"></span>
      <button class="btn pri" disabled=${busy || text.trim().length < 3} onClick=${send}>Gửi</button>
    </div>
    ${queue.length ? html`<div class="clist"><div class="nsec">Đang chờ Claude (${queue.length})</div>${queue.map(q => html`<div key=${q.line} class="cl q"><small>${fmtTime(q.at)}</small> <b>${q.cmd}</b> ${q.gate} ${q.ask ? html`<span class="cask" title=${q.ask}>${short(q.ask.replace(/^.*?Yêu cầu người dùng gõ trên bảng web: /, ''), 120)}</span>` : null}</div>`)}</div>` : null}
    ${log.length ? html`<div class="clist"><div class="nsec">Đã chạy gần đây</div>${log.slice(0, 6).map(l => html`<div key=${l.line} class=${'cl ' + (l.status === 'OK' ? 'ok' : 'bad')}><small>${fmtTime(l.at)}</small> <b>${l.status}</b> ${l.cmd} ${l.gate}${l.note ? html`<span class="cnote" title=${l.note}> — ${short(l.note, 160)}</span>` : null}${l.logFile ? html` <button type="button" class="btn" style=${{ padding: '0 6px' }} title="Xem log đầy đủ của lượt chạy này" onClick=${() => openRun(l.logFile)}>📄 log</button>` : null}</div>`)}</div>` : null}
    ${runLog ? html`<div class="clist"><div class="nsec">Log lượt chạy · ${runLog.name} <button type="button" class="btn" style=${{ padding: '0 6px', float: 'right' }} onClick=${() => setRunLog(null)}>✕</button></div><pre style=${{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '320px', overflow: 'auto', font: '12px/1.5 ui-monospace,Menlo,monospace', userSelect: 'text', margin: '6px 0 0' }}>${runLog.text}</pre></div>` : null}
  </div>`;
}

// ---------- sơ đồ ----------
function StepMap({ project, item, control, onClose, onOpenPanel, toast, setLight }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState(null);         // xem file: { f, text } | { f, media }
  const [cmp, setCmp] = useState(null);           // ô lệnh: { step }
  const [busy, setBusy] = useState(false);
  const el = useRef(null), world = useRef(null), vw = useRef({ x: 40, y: 80, z: 1 }), drag = useRef(null);
  const apply = () => { if (world.current) { const v = vw.current; world.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`; } };
  const set = (x, y, z) => { vw.current = { x, y, z }; apply(); };

  const load = useCallback(() => api(`/api/steps?p=${project.id}&item=${encodeURIComponent(item.id)}`).then(d => { setData(d); setErr(''); }).catch(e => setErr(e.message)), [project.id, item.id]);
  useEffect(() => { setData(null); load(); }, [project.id, item.id]);
  useEffect(() => { if (data) load(); }, [item.updatedAt]);

  const steps = data ? data.steps : [];
  // bố cục "rắn": mỗi hàng COLS node, hàng lẻ đi ngược để đường nối ngắn
  const pos = useMemo(() => steps.map((s, i) => {
    const row = Math.floor(i / COLS), c = i % COLS, col = row % 2 ? COLS - 1 - c : c;
    return { x: X0 + HEADW + GAP + col * (NW + GAP), y: Y0 + row * ROWH + (c % 2) * STAG, row, rev: !!(row % 2), last: c === COLS - 1 || i === steps.length - 1 };
  }), [steps.length]);
  const fit = useCallback(() => {
    const e = el.current; if (!e || !steps.length) return;
    const W = e.clientWidth, H = e.clientHeight;
    const w = Math.max(...pos.map(p => p.x)) + NW + X0, h = pos[pos.length - 1].row * ROWH + 640;
    const z = clamp(Math.min((W - 24) / w, (H - 100) / h), 0.5, 1);
    set(Math.max(12, (W - w * z) / 2), 76, z);
  }, [pos, steps.length]);
  const zoomBy = f => {
    const e = el.current; if (!e) return;
    const v = vw.current, cx = e.clientWidth / 2, cy = e.clientHeight / 2, nz = clamp(v.z * f, 0.12, 2.5), wx = (cx - v.x) / v.z, wy = (cy - v.y) / v.z;
    set(cx - wx * nz, cy - wy * nz, nz);
  };
  const fitted = useRef(false);
  useEffect(() => { if (steps.length && !fitted.current) { fitted.current = true; fit(); } }, [steps.length]);
  useEffect(() => { fitted.current = false; }, [item.id]);

  // cuộn / phóng / kéo nền
  useEffect(() => {
    const e = el.current; if (!e) return;
    const onWheel = ev => {
      const sc = ev.target.closest('.nscroll,.viewer,.composer');
      const pinch = ev.ctrlKey || ev.metaKey;
      if (!pinch && sc && (sc.scrollHeight > sc.clientHeight + 2 || !sc.classList.contains('nscroll'))) return;
      ev.preventDefault();
      const v = vw.current, r = e.getBoundingClientRect(), cx = ev.clientX - r.left, cy = ev.clientY - r.top;
      // con lăn chuột (một trục, bước lớn hoặc theo dòng) = phóng; hai ngón trên trackpad = di chuyển
      const wheelMouse = !pinch && !ev.shiftKey && ev.deltaX === 0 && (ev.deltaMode !== 0 || Math.abs(ev.deltaY) >= 50 && Number.isInteger(ev.deltaY));
      if (pinch || wheelMouse) {
        const nz = clamp(v.z * Math.exp(-ev.deltaY * 0.0025), 0.12, 2.5), wx = (cx - v.x) / v.z, wy = (cy - v.y) / v.z;
        set(cx - wx * nz, cy - wy * nz, nz);
      } else if (ev.shiftKey) set(v.x - ev.deltaY, v.y, v.z);
      else set(v.x - ev.deltaX, v.y - ev.deltaY, v.z);
    };
    e.addEventListener('wheel', onWheel, { passive: false });
    return () => e.removeEventListener('wheel', onWheel);
  }, [data]);
  const onDown = ev => {
    if (ev.button !== 0 || ev.target.closest('button,a,video,audio,textarea,input,select,img,.fp,.nscroll,.viewer,.composer,.mh')) return;
    ev.preventDefault();
    const v = vw.current; drag.current = { x0: ev.clientX, y0: ev.clientY, vx: v.x, vy: v.y };
    const mv = m => { const d = drag.current; if (d) set(d.vx + m.clientX - d.x0, d.vy + m.clientY - d.y0, vw.current.z); };
    const up = () => { drag.current = null; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  useEffect(() => {
    const k = ev => { if (ev.key === 'Escape') { if (view) setView(null); else if (cmp) setCmp(null); else onClose(); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [view, cmp, onClose]);

  const openOnMac = (f, reveal) => api('/api/open', { method: 'POST', body: JSON.stringify({ p: project.id, f, reveal }) }).then(() => toast('Đã mở trên Mac')).catch(e => toast(e.message));
  const onFile = f => {
    if (f.kind === 'txt') { setView({ f: f.f, text: null }); api(`/api/file?p=${project.id}&f=${encodeURIComponent(f.f)}`).then(t => setView({ f: f.f, text: typeof t === 'string' ? t : JSON.stringify(t, null, 2) })).catch(e => setView({ f: f.f, text: '⚠ ' + e.message })); }
    else if (f.kind === 'aud' || f.kind === 'vid') setView({ f: f.f, media: true });
    else openOnMac(f.f, true);
  };
  const onImg = f => setLight(media(project.id, f.f));

  const queue = (control.queue || []).filter(q => q.project === project.id && q.item === item.id);
  const log = (control.log || []).filter(l => l.project === project.id && l.item === item.id);
  const post = async (b, okMsg) => {
    setBusy(true);
    try { await api('/api/approve', { method: 'POST', body: JSON.stringify({ p: project.id, item: item.id, ...b }) }); toast(okMsg); setBusy(false); return true; }
    catch (e) { toast(e.message); setBusy(false); return false; }
  };
  const onApprove = g => { if (confirm(`Duyệt “${g}” cho ${item.id}?`)) post({ gate: g }, 'Đã gửi lệnh duyệt cho Claude'); };
  const onTiep = id => { if (confirm(`Chạy bước “${id}” cho ${item.id}?`)) post({ cmd: 'tiep' }, 'Đã gửi lệnh cho Claude'); };
  const onSend = (text, step, log) => post({ cmd: 'lenh', text, step, log: log || '' }, 'Đã ghi lệnh vào control — chờ Claude');

  const head = data ? data.head : {};
  const headY = Y0 + 10;
  return html`<div class="map" ref=${el} onPointerDown=${onDown}>
    <div class="mh">
      <button class="btn" onClick=${onClose}>← Bảng</button>
      <span class="mgrp" style=${{ color: project.color }}>${project.name}${item.group ? ' · ' + item.group : ''}</span>
      <h3 title=${item.title}>${item.title}</h3>
      ${item.status ? html`<${StatusPill} s=${item.status} />` : null}
      <span class="sp"></span>
      <button class="btn" onClick=${() => setCmp({ step: '' })}>✎ Gửi lệnh</button>
      <button class="btn ghost" onClick=${() => onOpenPanel('tong')}>Ngăn chi tiết</button>
      <button class="btn ghost" onClick=${() => onOpenPanel('tep')}>Tệp</button>
      <button class="btn ghost" onClick=${() => onOpenPanel('anh')}>🖼 Ảnh${item.images ? ` ${item.images.have}/${item.images.need}` : ''}</button>
      ${item.shorts || project.id === 'ea' ? html`<button class="btn ghost" onClick=${() => onOpenPanel('shorts')}>📱 Shorts${item.shorts ? ` ${item.shorts.built}/${item.shorts.list.length}` : ''}</button>` : null}
      ${item.voice ? html`<button class="btn ghost" title="Tạo voice trên Colab (mở ngăn chi tiết)" onClick=${() => onOpenPanel('tong')}>🎙 Voice ${item.voice.have}/${item.voice.need}</button>` : null}
      <button class="btn ghost" onClick=${() => onOpenPanel('lenh')}>Lệnh .command</button>
      <button class="btn ghost" title="Thu nhỏ" onClick=${() => zoomBy(1 / 1.25)}>−</button>
      <button class="btn ghost" title="Phóng to" onClick=${() => zoomBy(1.25)}>＋</button>
      <button class="btn ghost" title="Vừa màn hình" onClick=${fit}>⤢</button>
      <button class="btn ghost" title="Tải lại" onClick=${load}>↻</button>
    </div>
    ${!data ? html`<div class="mload">${err ? '⚠ ' + err : 'Đang đọc các bước…'}</div>` : null}
    <div class="mworld" ref=${world}>
      ${data ? html`<svg class="medges" width=${pos.length ? Math.max(...pos.map(p => p.x)) + NW + 200 : 2000} height=${pos.length ? pos[pos.length - 1].row * ROWH + 1400 : 1400}>
        ${steps.map((s, i) => {
          const col = EDGE[s.status] || 'rgba(232,236,230,.2)', dash = s.status === 'pending' || s.status === 'skipped';
          const P = pos[i], Q = i ? pos[i - 1] : null;
          let d, x2, y2;
          if (Q && Q.row !== P.row) {                       // xuống hàng: từ node trên thả xuống đỉnh node dưới
            const x1 = Q.x + NW / 2, y1 = Q.y + ANCH; x2 = P.x + NW / 2; y2 = P.y; const ym = (y1 + y2) / 2;
            d = `M${x1} ${y1} C${x1} ${ym}, ${x2} ${ym}, ${x2} ${y2}`;
          } else if (P.rev) {                               // hàng đi ngược: nối từ mép trái node trước sang mép phải node này
            const x1 = Q.x, y1 = Q.y + ANCH; x2 = P.x + NW; y2 = P.y + ANCH; const dx = Math.max(40, (x1 - x2) * 0.55);
            d = `M${x1} ${y1} C${x1 - dx} ${y1}, ${x2 + dx} ${y2}, ${x2} ${y2}`;
          } else {
            const x1 = Q ? Q.x + NW : X0 + HEADW, y1 = Q ? Q.y + ANCH : headY + 70; x2 = P.x; y2 = P.y + ANCH; const dx = Math.max(40, (x2 - x1) * 0.55);
            d = `M${x1} ${y1} C${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
          }
          return html`<g key=${s.id}><path d=${d} stroke=${col} stroke-dasharray=${dash ? '6 7' : ''} /><circle cx=${x2} cy=${y2} r="4" fill=${col} /></g>`;
        })}
      </svg>` : null}
      ${data ? html`<div class="node head" style=${{ left: X0, top: headY, width: HEADW, '--c': project.color }}>
        <div class="hgrp">${project.name}${item.group ? ' · ' + item.group : ''}</div>
        <div class="ht">${item.title}</div>
        ${item.subtitle ? html`<div class="hs">${item.subtitle}</div>` : null}
        ${item.thumbs.length ? html`<div class="nimg">${item.thumbs.slice(0, 2).map(t => html`<img key=${t} loading="lazy" src=${media(project.id, t)} onClick=${() => setLight(media(project.id, t))} />`)}</div>` : null}
        ${item.status ? html`<div style=${{ margin: '6px 0' }}><${StatusPill} s=${item.status} /></div>` : null}
        ${item.warn ? html`<div class="nnote warn">⚠ ${item.warn}</div>` : null}
        <div class="hinfo">
          ${head.folder ? html`<div class="fp" onClick=${() => openOnMac(head.folder)} title="Mở trong Finder">📂 ${head.folder}</div>` : null}
          ${head.out ? html`<div class="fp" onClick=${() => openOnMac(head.out)} title="Mở trong Finder">📂 ${head.out}</div>` : null}
          <div>Tiếp: <b>${item.next || '—'}</b> · cập nhật ${fmtTime(item.updatedAt)}</div>
        </div>
      </div>` : null}
      ${steps.map((s, i) => html`<${Node} key=${s.id} s=${s} x=${pos[i].x} y=${pos[i].y} project=${project} item=${item} queue=${queue} busy=${busy}
        onFile=${onFile} onImg=${onImg} onApprove=${onApprove} onTiep=${onTiep} onLenh=${id => setCmp({ step: id })} />`)}
    </div>
    ${view ? html`<aside class="viewer">
      <div class="vh"><button class="btn" onClick=${() => setView(null)}>✕ Đóng</button><code>${view.f}</code><span class="sp"></span><button class="btn ghost" onClick=${() => openOnMac(view.f)}>Mở trên Mac</button></div>
      <div class="vb nscroll">${view.media
        ? (AUD.test(view.f) ? html`<audio controls style=${{ width: '100%' }} src=${media(project.id, view.f)} />` : html`<video controls preload="metadata" src=${media(project.id, view.f)} />`)
        : html`<${RichView} view=${view} project=${project} item=${item} />`}</div>
    </aside>` : null}
    ${cmp ? html`<${Composer} project=${project} item=${item} step=${cmp.step} setStep=${st => setCmp({ step: st })} steps=${steps} queue=${queue} log=${log} onSend=${onSend} onClose=${() => setCmp(null)} busy=${busy} />` : null}
    <div class="mhint">Kéo nền để di chuyển · con lăn chuột hoặc ⌘/Ctrl + cuộn để phóng · hai ngón trên trackpad để trượt · nút −/＋ trên thanh · Esc để đóng</div>
  </div>`;
}
return StepMap;
};
})();
