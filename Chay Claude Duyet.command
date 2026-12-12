#!/bin/bash
# Bấm đúp: theo dõi lệnh duyệt từ bảng, có lệnh là chạy ngay (theo sự kiện file), chỉ tốn token khi có lệnh. Giữ cửa sổ mở. Ctrl+C để tắt.
exec bash "$(dirname "$0")/control/watch.sh"
