#!/bin/bash
# Theo dõi file control bằng sự kiện file (0 token): có dòng lệnh mới là gọi Claude ngay. Kiểm dự phòng 5 phút/lần (FALLBACK=giây).
cd "$(dirname "$0")/.." || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.nvm/versions/node/$(ls $HOME/.nvm/versions/node 2>/dev/null | tail -1)/bin:$PATH"
# tìm lệnh claude: biến CLAUDE_BIN → PATH → vị trí hay gặp → shell đăng nhập của bạn
CLAUDE="${CLAUDE_BIN:-$(command -v claude)}"
for c in "$HOME/.claude/local/claude" "$HOME/.local/bin/claude" "$HOME/.npm-global/bin/claude" "$HOME"/.nvm/versions/node/*/bin/claude "$HOME"/Library/Application\ Support/Claude/claude-code/*/claude* "$HOME"/Library/Application\ Support/Claude/claude-code/*/*/claude /opt/homebrew/bin/claude /usr/local/bin/claude; do
  [ -z "$CLAUDE" ] && [ -x "$c" ] && CLAUDE="$c"
done
[ -z "$CLAUDE" ] && CLAUDE="$("${SHELL:-/bin/zsh}" -ilc 'command -v claude' 2>/dev/null | tail -1)"
if [ -z "$CLAUDE" ] || [ ! -x "$CLAUDE" ]; then
  echo "❌ Không tìm thấy lệnh claude. Gõ 'which claude' trong Terminal rồi chạy: CLAUDE_BIN=<đường dẫn> bash control/watch.sh"; exit 1
fi
echo "Dùng claude tại: $CLAUDE"
exec node control/watch.mjs "$CLAUDE"
