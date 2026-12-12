#!/usr/bin/env node
// Theo dõi control/claude-control.txt bằng sự kiện file (0 token). Có dòng lệnh mới → chạy `ctl.mjs run` ngay (~1 giây).
// Dùng: node control/watch.mjs <đường-dẫn-claude>      (watch.sh tìm claude rồi gọi file này)
// - Theo dõi cả thư mục control/ vì ctl.mjs ghi file tạm rồi đổi tên đè lên file control (bám thẳng vào file sẽ mất dấu).
// - Mỗi lúc chỉ một `ctl.mjs run`; nó tự nhận dòng mới trong lúc chạy (tối đa CLAUDE_PARALLEL phiên, mặc định 5).
// - Kiểm dự phòng mỗi FALLBACK giây (mặc định 300) và một lần lúc khởi động, phòng khi sự kiện file bị sót (máy vừa ngủ dậy…).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url));
const NAME = 'claude-control.txt', F = path.join(D, NAME);
const bin = process.argv[2];
if (!bin) { console.error('Thiếu đường dẫn claude'); process.exit(2); }
const FALLBACK = Math.max(30, Number(process.env.FALLBACK) || 300) * 1000;
const hasWork = () => { try { return /\S/.test(fs.readFileSync(F, 'utf8')); } catch { return false; } };
const ts = () => new Date().toLocaleTimeString();
let child = null, timer = null, holdUntil = 0;
function check(why) {
  if (child || !hasWork()) return;
  const wait = holdUntil - Date.now();
  if (wait > 0) return schedule(wait, why);            // lượt trước kết thúc bất thường: chờ rồi mới thử lại
  const t0 = Date.now();
  console.log(`${ts()} ● có lệnh (${why}) → chạy`);
  child = spawn(process.execPath, [path.join(D, 'ctl.mjs'), 'run', bin], { cwd: path.join(D, '..'), stdio: 'inherit' });
  const end = code => {
    if (!child) return; child = null;
    // thoát lỗi, hoặc thoát quá nhanh mà file vẫn còn dòng → nghỉ 60 giây để không gọi Claude lặp vô hạn
    if (code !== 0 || (Date.now() - t0 < 10000 && hasWork())) { holdUntil = Date.now() + 60000; console.log(`${ts()} ⚠ lượt chạy kết thúc bất thường (mã ${code}) — thử lại sau 60 giây`); }
    schedule(3000, 'sau lượt chạy');                   // lệnh đến đúng lúc lượt trước vừa thoát
  };
  child.on('exit', end); child.on('error', e => { console.log(`${ts()} ✖ không chạy được ctl.mjs: ${e.message}`); end(1); });
}
function schedule(ms, why) { clearTimeout(timer); timer = setTimeout(() => check(why), ms); }
let watcher = null;
function startWatch() {
  if (watcher) return;
  try {
    watcher = fs.watch(D, (ev, file) => { if (!file || file === NAME) schedule(1000, 'file đổi'); });   // gộp các sự kiện của một lần ghi
    watcher.on('error', e => { console.log(`${ts()} ⚠ mất theo dõi file (${e.message}) — dùng kiểm dự phòng`); try { watcher.close(); } catch {} watcher = null; });
  } catch (e) { watcher = null; console.log(`${ts()} ⚠ không theo dõi được thư mục (${e.message}) — dùng kiểm dự phòng`); }
}
startWatch();
setInterval(() => { startWatch(); check('kiểm dự phòng'); }, FALLBACK);
console.log(`Theo dõi control/${NAME} theo sự kiện file; kiểm dự phòng mỗi ${FALLBACK / 1000}s. Ctrl+C để dừng.`);
check('khởi động');
const stop = () => { if (child) child.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
