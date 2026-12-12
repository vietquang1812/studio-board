# Xử lý tự động
Dòng lệnh trong claude-control.txt do `node control/ctl.mjs run` (watch.sh) gửi thẳng cho skill điều phối của dự án bằng `claude -p`, rồi tự xoá dòng và ghi claude-log.txt. File này chỉ dùng khi bạn muốn nhờ Claude xử lý tay: chạy `node control/ctl.mjs list`, thực thi từng dòng theo cột skill/câu lệnh (cột 8, 9), rồi `node control/ctl.mjs done "<dòng>" ok|loi`. Chỉ trả lời trạng thái hoặc lỗi.

Các loại dòng (cột 2): `duyet` (bấm Duyệt một cổng), `tiep` (chạy bước kế tiếp), `lenh` (yêu cầu tuỳ ý gõ từ sơ đồ bước; cột 5 là bước liên quan hoặc `tuy-y`). Cả ba đều có sẵn câu lệnh đầy đủ ở cột 9 — gửi nguyên câu đó cho skill điều phối ở cột 8.
