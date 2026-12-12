// Ghi log điều khiển: log chi tiết giữ 100 dòng gần nhất; lỗi tách ra file riêng (claude-loi.jsonl, cũng 100 mục)
// kèm hướng xử lý gợi ý. Dùng chung cho ctl.mjs (ghi) — server.mjs chỉ đọc.
import fs from 'node:fs';
import path from 'node:path';

export const MAX_LOG = 100, MAX_LOI = 100;

const FIX = [
  [/hit your .*limit|5-hour limit|usage limit|rate.?limit/i, 'Hết hạn mức Claude: chờ đến giờ reset ghi trong lỗi, rồi bấm Tiếp.'],
  [/Background tasks still running|stopping them/i, 'Agent con chạy quá lâu nên phiên CLI dừng giữa chừng; trạng thái đã được trả về như trước. Bấm lại Duyệt/Tiếp để chạy lại.'],
  [/fonttools/i, 'Trên Mac chạy `python3 -m pip install --user fonttools`, rồi bấm Tiếp.'],
  [/No module named|ModuleNotFound/i, 'Cài thư viện Python còn thiếu (`python3 -m pip install --user <tên thư viện>`), rồi bấm Tiếp.'],
  [/claude\/(format|phong-cach|bai-hoc|context)|tài liệu quy tắc|Project claude\.ai/i, 'Chép các file quy tắc từ Project claude.ai vào thư mục `claude/` của dự án, rồi bấm Tiếp.'],
  [/thiếu .*prop|library\/props/i, 'Tạo prop còn thiếu trong thư viện của kênh (hoặc chọn cách thay thế mà log nêu), rồi bấm Tiếp.'],
  [/không hợp lệ|không có trong config/i, 'Kiểm tra id dự án trong `config.json`, hoặc gửi lại lệnh từ bảng.'],
  [/ENOENT|command not found|spawn .*claude/i, 'Kiểm tra lệnh `claude` còn cài và đúng đường dẫn; khởi động lại watcher.'],
  [/permission|denied|từ chối|not allowed|không được phép/i, 'Cấp quyền công cụ cho CLI (biến CLAUDE_TOOLS trong `ctl.mjs`) hoặc cấp lại quyền thư mục, rồi bấm Tiếp.'],
  [/canva/i, 'Kiểm tra kết nối Canva của tài khoản Claude, rồi chạy lại bước vẽ ảnh.'],
  [/SIGTERM|timeout|quá 45/i, 'Lệnh chạy quá 45 phút nên bị dừng; bấm Tiếp để chạy tiếp từ bước dở.'],
  [/sai model|không gọi được model/i, 'Kiểm tra tài khoản có dùng được model yêu cầu, rồi bấm Tiếp.'],
];
const SOFT_FAIL = /thiếu (tài liệu|file|thư viện|prop|fonttools)|dừng ở \S+ vì thiếu|không (đọc|gọi|chạy|dựng|cài|truy cập)\w*[^.]{0,20}được|ModuleNotFound|hit your .*limit|Background tasks still running|trả trạng thái về|bị từ chối|permission denied|sự cố/i;

export const isFailure = (status, note) => status !== 'ok' || SOFT_FAIL.test(note || '');
export const fixFor = note => { for (const [re, fix] of FIX) if (re.test(note || '')) return fix; return 'Xem log chi tiết của lệnh, xử lý nguyên nhân rồi bấm Tiếp để chạy lại.'; };

const tail = (f, n) => { try { return fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).slice(-n); } catch { return []; } };
const writeTail = (f, lines) => { fs.writeFileSync(f + '.tmp', lines.length ? lines.join('\n') + '\n' : ''); fs.renameSync(f + '.tmp', f); };

// line: dòng lệnh 7/9 cột (giờ | lệnh | dự án | video | bước | …); status: 'ok'|'loi'
export function appendLog(D, line, status, note, logFile = '') {
  const L = path.join(D, 'claude-log.txt'), E = path.join(D, 'claude-loi.jsonl');
  const at = new Date().toISOString(), tag = status === 'ok' ? 'OK' : 'LOI';
  const rows = tail(L, MAX_LOG - 1); rows.push([at, tag, line, note].filter(Boolean).join(' | ')); writeTail(L, rows.slice(-MAX_LOG));
  if (isFailure(status, note)) {
    const c = String(line).split(' | ');
    const rec = { id: at + '|' + (c[3] || ''), at, project: c[2] || '', video: c[3] || '', step: c[4] || '', cmd: c[1] || '',
      error: (note || '').trim() || 'Lệnh thoát với lỗi nhưng không in nội dung.', fix: fixFor(note), soft: status === 'ok', log: logFile || '' };
    const es = tail(E, MAX_LOI - 1); es.push(JSON.stringify(rec)); writeTail(E, es.slice(-MAX_LOI));
  }
}
