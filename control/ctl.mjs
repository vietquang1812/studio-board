#!/usr/bin/env node
// node control/ctl.mjs list | done "<nguyên dòng>" ok|loi [ghi chú] | run <đường-dẫn-claude>
// run: với mỗi dòng trong file control, gửi thẳng câu lệnh cho skill điều phối của dự án bằng `claude -p`, rồi tự xoá dòng + ghi log.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendLog } from './loi.mjs';
import { take, restoreRunning, drop, stillRunning, newlyFailed, recoverLeftovers } from './snap.mjs';
const D = path.dirname(fileURLToPath(import.meta.url));
const F = path.join(D, 'claude-control.txt'), L = path.join(D, 'claude-log.txt');
const [cmd, line, status = 'ok', ...note] = process.argv.slice(2);
const read = () => { try { return fs.readFileSync(F, 'utf8').split(/\r?\n/).filter(Boolean); } catch { return []; } };
const CFG = JSON.parse(fs.readFileSync(path.join(D, '..', 'config.json'), 'utf8'));
const RUN_NOTE = 'Bạn đang chạy bằng Claude CLI trực tiếp trên máy Mac của người dùng, thư mục hiện tại là thư mục gốc dự án. Bash là Mac: bỏ qua mọi bước đồng bộ (dong-bo), “where: cloud/mac” và công cụ device_*. Skill điều phối và skill con nằm ở skills/<tên>/SKILL.md trong dự án: công cụ Skill không thấy thì đọc file đó rồi làm đúng theo. MODEL: bước nào bảng của skill điều phối (hoặc agent/models.json) ghi opus, sonnet hay haiku thì BẮT BUỘC giao bằng công cụ Agent với tham số model đúng như vậy; không tự làm thay bằng model của phiên, kể cả bước nhỏ. Chỉ bước ghi inline hoặc session, và việc quản lý trạng thái, mới làm trực tiếp. Agent con không gọi được agent con: khối nhiều lượt (viết, người xem thử, soát) thì chính phiên này gọi từng lượt một agent, đúng model từng lượt. Không có SendMessage thì gọi agent mới kèm lỗi cần sửa. Không gọi được Agent với model yêu cầu thì dừng và báo lỗi, không làm thay. ĐÃ ĐƯỢC NGƯỜI DÙNG CHO PHÉP (13/11/2026): khi một script Python của dự án báo thiếu thư viện fontTools (ModuleNotFoundError, hoặc lỗi butve_not_built do thiếu fontTools), tự chạy đúng lệnh `python3 -m pip install --user fonttools` (thêm `--break-system-packages` nếu pip từ chối vì môi trường quản lý ngoài), rồi chạy lại bước đang làm; chỉ cài đúng gói fonttools, không cài gì khác. Gặp điểm dừng cần người dùng (duyệt, chờ voice/ảnh, sự cố) thì dừng. Chỉ trả lời một dòng trạng thái hoặc lỗi, không giải thích. ';
function finish(line, status, note, logFile = '') {
  const q = read(), i = q.indexOf(line); if (i >= 0) q.splice(i, 1);
  fs.writeFileSync(F + '.tmp', q.length ? q.join('\n') + '\n' : ''); fs.renameSync(F + '.tmp', F);
  appendLog(D, line, status, note, logFile);
}
// Lưu toàn bộ câu trả lời + lỗi in ra của một lượt chạy vào control/runs/<giờ>__<dự án>__<video>.log (giữ 80 file mới nhất) để xem trên bảng.
const RUNS = path.join(D, 'runs'), MAX_RUNS = 80;
function saveRun(t, l, info, text) {
  try {
    fs.mkdirSync(RUNS, { recursive: true });
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}__${t.pid}__${t.item}`.replace(/[^\w.-]+/g, '_') + '.log';
    const head = [`Kết quả : ${info.status}`, `Dự án   : ${t.pid}`, `Video   : ${t.item}`, `Lệnh    : ${t.c} · ${l.split(' | ')[4] || ''}`, `Bắt đầu : ${info.start}`, `Kết thúc: ${new Date().toISOString()} (${info.mins} phút)`,
      `Mã thoát: ${info.code}${info.err ? ' · ' + info.err : ''}`, info.back ? `Trạng thái: ${info.back.trim()}` : '', `Yêu cầu : ${t.ask}`, '', '──────── Claude trả lời / lỗi in ra ────────', ''].filter(x => x !== '').join('\n');
    fs.writeFileSync(path.join(RUNS, name), head + '\n\n' + (text.trim() || '(không in ra nội dung nào)') + '\n');
    const old = fs.readdirSync(RUNS).filter(f => f.endsWith('.log')).sort().slice(0, -MAX_RUNS);
    for (const f of old) try { fs.rmSync(path.join(RUNS, f), { force: true }); } catch {}
    return name;
  } catch (e) { console.log(`⚠ không lưu được log lượt chạy: ${e.message}`); return ''; }
}
if (cmd === 'run') {
  const bin = line;                                   // đường dẫn claude (đối số thứ 2)
  if (!bin) { console.error('Thiếu đường dẫn claude'); process.exit(2); }
  const MAX = Math.max(1, Number(process.env.CLAUDE_PARALLEL) || 5);   // số phiên claude chạy cùng lúc
  const rec = recoverLeftovers(D, s => console.log(`↺ trả trạng thái ${s.project}/${s.item} về như trước lượt chạy bị ngắt`));
  if (rec) console.log(`↺ đã trả ${rec} trạng thái bị bỏ dở`);
  const claimed = new Set(), busy = new Set();        // claimed: dòng đã nhận; busy: video đang chạy (cùng video thì chạy lần lượt)
  let running = 0;
  const parse = l => {
    let [at, c, pid, item, gate, group, folder, skill, ask] = l.split(' | ');
    const proj = CFG.projects.find(p => p.id === pid);
    if (proj && !ask) {                               // dòng định dạng cũ (7 cột): tự dựng câu lệnh
      skill = proj.skill || '';
      ask = c === 'tiep'
        ? `Dùng skill ${skill}: tiếp tục video ${item} (thư mục ${folder || '?'}, bước kế tiếp: ${gate}). Chạy liền tới điểm dừng kế tiếp theo skill.`
        : `Dùng skill ${skill}: người dùng vừa bấm DUYỆT trên bảng web cổng “${gate}” của video ${item} (thư mục ${folder || '?'}). Coi như đồng ý, dùng đề xuất mặc định cho mọi biến, ghi duyệt rồi chạy tiếp tới điểm dừng kế tiếp.`;
    }
    return { c, pid, item, gate, folder, skill, ask, proj };
  };
  const exec = (l, t) => {
    running++; busy.add(t.pid + '/' + t.item);
    const t0 = Date.now(), startAt = new Date().toISOString();
    const cwd = path.resolve(D, '..', t.proj.root);
    let snap = null; try { snap = take(D, t.proj, cwd, t.item, t.folder, l); } catch (e) { console.log(`⚠ không chụp được trạng thái ${t.item}: ${e.message}`); }
    console.log(`${new Date().toLocaleTimeString()} ▶ ${t.c} ${t.pid}/${t.item} → ${t.skill}  (đang chạy ${running}/${MAX})`);
    const ch = spawn(bin, ['-p', RUN_NOTE + t.ask, '--model', process.env.CLAUDE_MODEL || 'sonnet', '--allowedTools', process.env.CLAUDE_TOOLS || 'Bash Read Write Edit Glob Grep Skill Agent WebSearch WebFetch ToolSearch mcp__Canva mcp__claude_ai_Canva'],
      { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: process.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS || '0' } });
    let buf = '', err = null;
    ch.stdout.on('data', b => { buf += b; if (buf.length > 2e6) buf = buf.slice(-1e6); });
    ch.stderr.on('data', b => { buf += b; if (buf.length > 2e6) buf = buf.slice(-1e6); });
    // giới hạn thời gian một lượt: 45 phút. Bước có render thì lâu hơn nhiều (video dài EA render ~2 giờ trên Mac):
    //   EA: duyệt storyboard (→ K5b render), K5, K6 (K5b/K5c còn dở) → 240 phút · CC: K5, K6, K7 → 120 phút. Đổi chung bằng CLAUDE_TIMEOUT_MIN.
    const stepKey = `${t.gate || ''} ${(/bước kế tiếp[^:]*: (\w+)/.exec(t.ask || '') || [])[1] || ''}`;
    const heavy = /\b(storyboard|K5\w*|K6|K7|dao-dien|render)\b/i.test(stepKey);
    const maxMin = Number(process.env.CLAUDE_TIMEOUT_MIN) || (!heavy ? 45 : t.pid === 'ea' ? 240 : 120);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ch.kill('SIGTERM'); }, maxMin * 60e3);
    ch.on('error', e => { err = e; });
    ch.on('close', code => {
      clearTimeout(timer); running--; busy.delete(t.pid + '/' + t.item);
      const out = ((timedOut ? `Lệnh chạy quá ${maxMin} phút nên bị dừng (timeout). ` : '') + buf.trim().split('\n').filter(Boolean).slice(-2).join(' ')).slice(0, 300);
      // lỗi cứng: thoát lỗi, bị dừng, hết hạn mức, agent con bị cắt giữa chừng; hoặc phiên đã thoát mà trạng thái vẫn còn bước "đang chạy"
      const hard = err || code !== 0 || /^(loi|lỗi)/i.test(out) || /hit your .*limit|usage limit|Background tasks still running/i.test(buf.slice(-4000));
      let left = []; try { left = snap ? stillRunning(snap) : []; } catch {}
      // phiên thoát bình thường nhưng còn bước "đang chạy": nếu câu trả lời là dừng chờ người duyệt (vd. K4h duyệt kiểu hình đợt 1) thì đó là điểm dừng hợp lệ, không phải lỗi
      const waitMsg = /chờ\s+(bạn|anh|chị|người[^.]{0,20})?\s*duyệt|duyệt kiểu|[“"']đạt[”"']|cần\s+(bạn|anh|chị|người dùng|chủ kênh)?\s*(quyết|chọn|xác nhận)|(bạn|anh|chị)\s+cần\s+(quyết|chọn|duyệt|xác nhận)/i.test(buf.slice(-4000));
      let failedNow = []; try { failedNow = snap ? newlyFailed(snap) : []; } catch {}   // phiên thoát êm nhưng tự đặt một bước là failed → vẫn là lỗi, phải hiện ở bảng lỗi
      const bad = hard || (left.length > 0 && !waitMsg) || failedNow.length > 0;
      let back = failedNow.length ? ` [bước ${failedNow.join(', ')} được ghi là lỗi (failed) — xem log chi tiết]` : '';
      if (hard && snap) {      // lỗi cứng: chỉ trả bước đang chạy dở, giữ các bước đã xong trong lượt này
        try { back = restoreRunning(snap) ? ' [đã trả bước đang chạy dở về như trước khi chạy; các bước đã xong trong lượt này giữ nguyên]' : ' [đã trả trạng thái về như trước khi chạy]'; } catch (e) { back = ` [không trả được trạng thái: ${e.message}]`; }
      } else if (left.length) back += waitMsg ? ` [dừng chờ người duyệt giữa ${left.join(', ')} — giữ nguyên tiến độ]` : ` [phiên kết thúc nhưng ${left.join(', ')} vẫn ghi đang chạy — giữ nguyên tiến độ, bấm Tiếp để chạy lại bước này]`;
      drop(snap);
      const logFile = saveRun(t, l, { status: bad ? 'LỖI' : 'OK', start: startAt, mins: Math.round((Date.now() - t0) / 6000) / 10, code, err: err ? err.message : '', back }, buf);
      finish(l, bad ? 'loi' : 'ok', (err ? err.message + ' ' : '') + out + back, logFile);
      console.log(`${new Date().toLocaleTimeString()} ${bad ? '✖ LOI' : '✔ OK'} ${t.pid}/${t.item}: ${out}`);
    });
  };
  const tick = () => {
    for (const l of read()) {
      if (claimed.has(l) || running >= MAX) continue;
      const t = parse(l);
      if (!t.proj || !t.ask) { claimed.add(l); finish(l, 'loi', 'dòng lệnh không hợp lệ hoặc dự án không có trong config'); console.log('LOI dòng không hợp lệ'); continue; }
      if (busy.has(t.pid + '/' + t.item)) continue;   // video này đang chạy, dòng sau chờ
      claimed.add(l); exec(l, t);
    }
  };
  await new Promise(done => {                         // nhận thêm dòng mới trong lúc đang chạy; thoát khi hết việc
    const iv = setInterval(() => { tick(); if (!running && !read().some(l => !claimed.has(l))) { clearInterval(iv); done(); } }, 3000);
    tick();
  });
} else if (cmd === 'list') { const q = read(); console.log(q.length ? q.join('\n') : 'TRONG'); }
else if (cmd === 'done' && line) {
  const q = read(), i = q.indexOf(line.trim());
  if (i < 0) { console.error('Không thấy dòng này trong file control'); process.exit(1); }
  q.splice(i, 1);                                                    // chỉ xoá đúng dòng đã chạy, giữ dòng mới thêm
  fs.writeFileSync(F + '.tmp', q.length ? q.join('\n') + '\n' : ''); fs.renameSync(F + '.tmp', F);
  appendLog(D, line.trim(), status, note.join(' '));
  console.log('da ghi log');
} else { console.error('Dùng: list | done "<dòng>" ok|loi [ghi chú]'); process.exit(2); }
