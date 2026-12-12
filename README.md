# Bảng video (studio-board)

Bảng đen vẽ tự do, kéo và zoom vô hạn, hiển thị trạng thái 3 dự án video. Bạn có thể xem ảnh bìa, xem video, đọc tệp và chạy các file `.command` ngay trên trình duyệt.

## Chạy
Bấm đúp **`Mo Bang Video.command`**. Trình duyệt sẽ tự mở `http://localhost:4300`.

Muốn xem từ máy khác trong mạng LAN: dùng đường link `http://<IP-máy-Mac>:4300/?k=<mã>` mà cửa sổ Terminal in ra. Mã lưu trong file `data/.token`. Lần đầu, macOS có thể hỏi có cho `node` nhận kết nối không. Chọn **Cho phép**.

## Dùng
- **Thẻ lớn**: video đang làm. Thanh màu là các khối K2–K6 (hoặc 17 bước của luồng Đọc sách). Viền cam nghĩa là **chờ bạn** (duyệt hoặc việc tay).
- **Dòng nhỏ** dưới "Đã xong": video đã hoàn thành. Bấm vào để xem video và ảnh bìa.
- **🗺 Chi tiết** trên thẻ mở **sơ đồ bước** của video đó: canvas kéo/zoom riêng, mỗi bước (K2…K6 hoặc 17 bước Đọc sách) là một node nối bằng đường cong. Node hiện trạng thái, giờ chạy, cổng duyệt, các kiểm tra/quyết định trong `bao-cao/K*.json`, số voice/ảnh đã có, file sinh ra (xem trước .md/.txt, ảnh, video; bấm để mở). Nút trên node: **✔ Duyệt** (khi tới cổng), **▶ Chạy bước** (bước kế tiếp), **✎ Lệnh** (gửi yêu cầu tuỳ ý cho Claude về bước đó). Esc hoặc **← Bảng** để quay lại. Bấm vào thân thẻ (không phải nút) để mở ngăn chi tiết cũ.
- Ngăn chi tiết gồm các tab:
  - **Tổng quan**: tiến độ, duyệt, video, ảnh bìa, tài liệu.
  - **Tệp**: duyệt thư mục, đọc file .md/.json, xem ảnh và video.
  - **Lệnh**: chạy các file `.command` có sẵn của dự án.
- Kéo thẻ hoặc tên vùng để sắp xếp lại. Bố cục và nét vẽ được lưu trong `data/board.json` (nếu thư mục này không ghi được thì lưu ở `~/.studio-board/`).
- Thanh công cụ phía trên dùng để vẽ, viết ghi chú hoặc dán ảnh lên bảng. Mọi thứ đều được lưu.
- **⤢ Toàn cảnh** để thu về nhìn cả 3 dự án. **↺** xếp lại thẻ về mặc định (nét vẽ tay vẫn giữ nguyên).
- **Tiểu phẩm (Đọc sách với con)**: mỗi thư mục trong `tieu-pham/` (và `tieu-pham/_hoan-thanh/`) là một thẻ riêng trong vùng Đọc sách với con, mã `tp_<thư-mục>`. Tiến độ tính từ file có thật như `scripts/tieu_pham.py`: kịch bản → chờ voice → đủ voice → dàn cảnh → đã dựng → xong. Mục Voice của thẻ gọi tạo voice với `tp:<thư-mục>`; voice về `tieu-pham/<thư-mục>/voice/`. Khi đủ voice, thẻ có nút **▶ Chạy bước**: Dàn cảnh (viết `canh.json` + chạy `tieu_pham.py timeline`) → Đã dựng (dựng 9:16 bằng `src/tieu-pham/Skit.tsx` → `out/tieu-pham/<thư-mục>/`) → Xong (`mo-ta.md` + `tieu_pham.py hoan-thanh`). Tiểu phẩm chưa có skill điều phối nên nút gửi cho Claude một câu giao việc mô tả đủ bước đó (hàm `tpAsk` trong `server.mjs`); không có cổng duyệt.
- **📄 Log lệnh** (thanh trên cùng): bảng mọi lượt Claude đã chạy gần đây (100 lượt, cả OK lẫn lỗi) và bảng lỗi. Mở log của một lượt sẽ thấy toàn bộ câu trả lời, bên dưới có ô **Trả lời / gửi lệnh cho Claude**: gõ câu trả lời hoặc yêu cầu sửa rồi Gửi (⌘/Ctrl+Enter). Bảng ghi một dòng `lenh` vào `control/claude-control.txt` kèm 2 500 ký tự cuối của câu trả lời trong log đó, vì mỗi lần gọi CLI là một phiên mới không nhớ lượt trước. Ô lệnh trong sơ đồ bước cũng kèm log đang mở.
- **🎙 Voice**: ngăn chi tiết của video đã có lời (`voice_NN.txt`) có mục Voice với số đã có/cần và các nút **▶ Tạo voice**, *Tạo lại toàn bộ*, *Chỉ nhận về*, *Trả máy Colab*. Nút gọi bản dùng chung `../voice-chung/voice.py` (gửi lời lên Drive → cấp máy Colab GPU → tạo → trả máy → chép voice về đúng thư mục của video); log hiện ở ô lệnh, **■ Dừng** sẽ dừng việc và trả máy. Bấm nhiều video liền nhau thì các việc xếp hàng và dùng chung một máy. Cần cài Colab CLI và chạy `voice-chung/Kiem tra.command` một lần. Tắt cho một dự án: `"voice": false` trong `config.json`.
- **📱 Shorts** (dự án EA): trên thẻ video có shorts.json có nút 📱 đã dựng/tổng. Tab Shorts cho chọn S01/S02… rồi chạy *Dựng Shorts*, *Kiểm voice Shorts*, *Kiểm Shorts với kịch bản*, *Lịch đăng Shorts* (gọi `scripts/shorts.py`). Video chưa có shorts.json thì tách bằng skill ea-shorts trước. Thêm lệnh khác: sửa mục `actions` trong `config.json`.
- **🔗 Link đã đăng**: nút 🔗 trên thẻ (hoặc tab **🔗 Link** trong ngăn chi tiết) cho dán link video dài, link từng Short và link playlist, rồi bấm **Lưu link**. Video đã xong có nút ↗ mở thẳng video; tiêu đề playlist có **↗ playlist**. Link playlist dùng chung cho mọi video cùng playlist. Bảng **tự lấy link có sẵn trong dự án**: `urls/*.json` (The Empirical Ascetic) và `kenh/urls/*.json` (Cosmic Chortle); dự án cập nhật file đó là bảng đổi theo. Link dán tay được ưu tiên và lưu trong `data/links.json` (không ghi vào thư mục dự án); để trống rồi Lưu là xoá.
- **🔗 Đã đăng** (thanh trên cùng): bảng theo dõi mọi video đã có link, gom theo dự án và playlist; tìm theo tên, tick để hiện cả video xong mà chưa có link, bấm tên video để sửa link. Nút **⧉** cạnh mỗi link chép nhanh link đó; **⧉ nhóm** / **⧉ Chép tất cả** chép cả danh sách tên + link.
- **📅 Lịch đăng tuần** (thanh trên cùng): mở bảng lịch đăng cả tuần Thứ 2 → Chủ nhật (giờ, định dạng, vai trò, mục tiêu) kèm ngày cụ thể của tuần này; hôm nay được tô nổi. **⧉ Chép** chép cả lịch. Lịch nằm trong `lich-dang.json` (sửa file rồi tải lại trang).
- **⬇ Tải**: trong tab Metadata, nút **⬇ Tải video + ảnh bìa** ở từng mục tải file mp4 cùng các ảnh bìa (thumbnail) và file phụ đề (.srt) của video dài hoặc Short đó; bấm từng ảnh bìa hay từng file phụ đề để tải riêng. Tab Shorts: nút ⬇ tải Short kèm ảnh bìa. Tab Tổng quan: **⬇ Tải** cạnh mỗi video và **⬇ Tải ảnh bìa**. Lần đầu trình duyệt có thể hỏi cho phép tải nhiều tệp.
- **📝 Metadata** (tab trong ngăn chi tiết): nội dung để đăng của video dài và từng Short (tiêu đề, mô tả, thẻ, hashtag, bình luận ghim…), mỗi ô có nút **⧉ Chép**. Đầu mỗi mục có ô dán/sửa link đã đăng của video dài hoặc Short đó (Enter hoặc **💾 Lưu**); lưu xong metadata tự thay link mới. Chỗ giữ link (`[LINK:…]`, `[VIDEO_LINK]`, `[PLAYLIST_LINK]`) được thay bằng link thật đang có trên bảng; cái nào chưa có link thì giữ nguyên và báo ở đầu tab. Bảng chỉ đọc, không sửa file metadata của dự án (`meta.mjs`).
- Lệnh "Chạy ở đây" hiện log trên web, có ô gõ để trả lời khi lệnh hỏi (thay cho phím Enter trong Terminal).

## Ghi chú
- Không cần `npm install`: server chỉ dùng Node có sẵn. Trang web tải thư viện Excalidraw từ unpkg.com nên cần Internet khi mở.
- Bảng không tự sửa `trang-thai.json` hay `state.json`. **Duyệt lệnh**: tab *Tổng quan* hiện nút **✔ Duyệt** khi video chờ duyệt. Bấm là ghi 1 dòng vào `control/claude-control.txt`. Claude đọc file này, thực thi bằng skill điều phối, xoá dòng đã chạy và ghi giờ chạy vào `control/claude-log.txt` (xem `control/HUONG-DAN.md`). Thanh trên cùng hiện số lệnh đang chờ Claude.
- **Gửi lệnh tuỳ ý**: trong sơ đồ bước, nút **✎ Gửi lệnh** (hoặc **✎ Lệnh** trên một node) mở ô gõ lời thường, ví dụ “Đổi tiêu đề chính sang phương án 2 rồi làm tiếp K6”. Bấm Gửi là ghi một dòng `lenh` vào `control/claude-control.txt` (cột 5 là bước liên quan hoặc `tuy-y`, cột 9 là câu lệnh đầy đủ gửi cho skill điều phối). Ô này cũng hiện các lệnh đang chờ và kết quả gần đây của video đó. Lệnh trùng đang chờ thì không ghi thêm.
- Chỉ chạy được các file `.command` có trong dự án, không có ô gõ lệnh tuỳ ý. Không có thao tác xoá file.
- Thêm dự án mới: thêm một dòng vào `config.json` và viết bộ đọc (adapter) trong `server.mjs`; sơ đồ bước đọc chi tiết từng bước trong `steps.mjs` (hàm `stepsOf`, một nhánh cho mỗi adapter).
