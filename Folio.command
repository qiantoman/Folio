#!/bin/zsh
# The regular launcher is offline. Only the separate build action fetches tooling.
emulate -LR zsh
setopt NO_BANG_HIST
function folio_problem() {
  print -ru2 -- "Folio 无法启动。$1"
  if [[ -t 0 && -t 2 ]]; then
    read -r '?按回车键关闭这个窗口。'
  fi
  exit 1
}
cd -- "${0:A:h}" || folio_problem '请检查解压后文件夹的访问权限。'
for member in start.mjs package.json lib/{app,auth,state,providers,actions,sources,github-limits,archive,network}.mjs client/{index.html,main.js,messages.js,icons.js,view.css,clipboard.js,clipboard.css,codeview.js,codeview.css,repository.js,repository.css,structure.js,reading.js,trace.js,walk.js,follow.js,logicmap.js,study.js,logicmap.css,study.css,pptx.js,temml.min.js,notes.js,notes.css,lesson.js,viewer.js,projector.mjs,vendor/pptx/emf-converter.js,vendor/pptx/font-fallbacks.js,vendor/pptx/main.wasm,vendor/pptx/pptx-renderer.js,vendor/pptx/utils.js,vendor/pptx/wasm-compat.js,vendor/pptx/wmf-converter.js,vendor/pptx/zip.js,deck.js,deck.css,skills.js,skills.css}; do
  [[ -r "$member" ]] || folio_problem "找不到或无法读取 $member 。请把整个 ZIP 解压到同一文件夹，不要单独移动 Folio.command。"
done
if [[ -x ./node_modules/.bin/electron && $# -eq 0 ]]; then
  exec ./node_modules/.bin/electron .
fi
typeset -aU candidates
candidates=(
  "$(whence -p node 2>/dev/null)"
  /opt/homebrew/bin/node /usr/local/bin/node
  "$HOME"/.volta/bin/node "$HOME"/.local/bin/node
  "$HOME"/.nvm/versions/node/v*/bin/node(NOn)
  "$HOME"/.local/share/fnm/node-versions/v*/installation/bin/node(NOn)
  "$HOME"/.local/share/mise/installs/node/*/bin/node(NOn)
  "$HOME"/.asdf/installs/nodejs/*/bin/node(NOn)
  /opt/homebrew/opt/node@*/bin/node(NOn)
  /usr/local/opt/node@*/bin/node(NOn)
)
typeset -aU versions
for candidate in "${candidates[@]}"; do
  [[ -n "$candidate" && -x "$candidate" && -f "$candidate" ]] || continue
  version=$("$candidate" -v 2>/dev/null) || continue
  versions+=("$version")
  if "$candidate" -e 'const [x,y]=process.versions.node.split(".").map(Number);process.exit(x>22||x===22&&y>=13?0:1)' 2>/dev/null; then
    print -r -- "Folio  ·  Node.js $version"
    if [[ "${1:-}" == "--build-app" ]]; then
      shift
      export PATH="${candidate:h}:$PATH"
      "$candidate" build/mac.mjs "$@" || folio_problem '打包未完成，请查看上方提示。原有应用和数据未改动。'
      exit 0
    fi
    if [[ "${1:-}" == "--check" ]]; then
      "$candidate" start.mjs --check || folio_problem '自检失败，请检查上面的提示。'
      exit 0
    fi
    if [[ ! -t 0 ]]; then exec "$candidate" start.mjs "$@"; fi
    "$candidate" start.mjs "$@"
    code=$?
    if [[ $code -eq 0 || $code -eq 130 ]]; then exit 0; fi
    folio_problem "请查看上方报错（退出码 $code）。"
  fi
done
if (( ${#versions} )); then
  print -ru2 -- "检测到 Node.js ${(j:, :)versions}，版本过低。"
else
  print -ru2 -- '未找到能运行的 Node.js。'
fi
folio_problem '需要 Node.js 22.13 或更新版本。请从 https://nodejs.org/ 安装当前 LTS 版，重新打开终端后再试。'
