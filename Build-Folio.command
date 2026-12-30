#!/bin/zsh
# Build once, then launch Folio.app directly from Finder.
emulate -LR zsh
cd -- "${0:A:h}" || exit 1
if [[ ! -f ./Folio.command || ! -f ./build/mac.mjs ]]; then
  print -ru2 -- '找不到完整项目，请先解压 ZIP，保留整个 Folio 文件夹。'
  if [[ -t 0 ]]; then read -r '?按回车关闭。'; fi
  exit 1
fi
exec /bin/zsh ./Folio.command --build-app "$@"
