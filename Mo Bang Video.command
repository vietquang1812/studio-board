#!/bin/bash
# Bấm đúp: mở bảng điều khiển video (canvas bảng đen) tại http://localhost:4300
# Giữ cửa sổ Terminal này mở trong lúc dùng bảng. Ctrl+C để tắt.
cd "$(dirname "$0")" || exit 1
[ -w . ] || chmod u+w . 2>/dev/null
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls $HOME/.nvm/versions/node 2>/dev/null | tail -1)/bin:$PATH"
if ! command -v node >/dev/null; then echo "❌ Không thấy Node.js trên máy."; read -r -p "Enter để đóng"; exit 1; fi
PORT=$(python3 -c "import json;print(json.load(open('config.json')).get('port',4300))" 2>/dev/null || echo 4300)
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Bảng đã đang chạy — mở trình duyệt."; open "http://localhost:$PORT"; sleep 1; exit 0
fi
( sleep 1.5; open "http://localhost:$PORT" ) &
node server.mjs
read -r -p "Máy chủ đã dừng. Enter để đóng"
