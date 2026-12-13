#!/usr/bin/env bash
#
# 构建产物与源码是否对得上（preflight 的第 ⑥ 步）。
#
# 用法：
#   ./bin/artifacts.sh check     校验（默认，也是唯一子命令）
#
# 检查两件事（CSS 不再有提交的产物：样式由 @unocss/postcss 在 next build
# 时按需生成，不存在「忘了重建」的问题）：
#   1. 图片产物：assets/src/bg 的每张原图都有 site/public/bg/*.avif；
#      缺了硬失败（Vercel 构建不会替你转图）。孤儿产物只警告。
#   2. JS 产物：site/public/js/*.js 是 tsc 从 site/scripts/*.ts 编译出来的
#      （两边都提交进仓库），这里把源码重新编译到临时目录再逐字节比对。
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

BG_SRC_DIR="assets/src/bg"
BG_OUT_DIR="site/public/bg"
AVATAR_SRC="assets/src/avatar/avatar.jpg"
AVATAR_OUT="site/public/avatar.webp"
JS_OUT_DIR="site/public/js"
JS_TSCONFIG="tsconfig.scripts.json"  # 相对 site/（check_js 里 cd 进去跑）

TMP_DIFF="$(mktemp)"
TMP_TARGET="$(mktemp -d)"
trap 'rm -rf "$TMP_DIFF" "$TMP_TARGET"' EXIT

check_images() {
  local bad=0 src base out found ext
  for src in "$BG_SRC_DIR"/*; do
    [ -e "$src" ] || continue
    base="$(basename "${src%.*}")"
    out="$BG_OUT_DIR/$base.avif"
    if [ ! -f "$out" ]; then
      fail "源图缺少发布产物：$src → $out 不存在"
      fail "  跑 bun run optimize-images 并提交产物；若这张图不该发布，请移出 $BG_SRC_DIR/"
      bad=1
      continue
    fi
    if [ "$src" -nt "$out" ]; then
      warn "$src 比 $out 新 —— 产物可能是旧的（跑 bun run optimize-images）"
    fi
  done

  if [ -f "$AVATAR_SRC" ] && [ ! -f "$AVATAR_OUT" ]; then
    fail "缺少头像产物：${AVATAR_OUT}（跑 bun run optimize-images）"
    bad=1
  fi

  for out in "$BG_OUT_DIR"/*; do
    [ -e "$out" ] || continue
    base="$(basename "${out%.*}")"
    found=0
    for ext in .png .jpg .jpeg; do
      if [ -f "$BG_SRC_DIR/$base$ext" ]; then
        found=1
        break
      fi
    done
    if [ "$found" -eq 0 ]; then
      warn "孤儿产物：$out 没有对应的源图（屏保会把它当成一张背景）"
    fi
  done

  return "$bad"
}

check_js() {
  local bad=0
  if ! have bun; then
    warn "跳过 JS 产物校验（本机没有 bun）"
    return 0
  fi
  if [ ! -x "$REPO_ROOT/site/node_modules/.bin/tsc" ] && [ ! -x "$REPO_ROOT/node_modules/.bin/tsc" ]; then
    warn "跳过 JS 产物校验（typescript 未安装；先跑 bun install）"
    return 0
  fi

  mkdir -p "$TMP_TARGET/js"
  if (cd "$REPO_ROOT/site" && "$REPO_ROOT/node_modules/.bin/tsc" -p "$JS_TSCONFIG" --outDir "$TMP_TARGET/js"); then
    if diff -r -q "$TMP_TARGET/js" "$REPO_ROOT/$JS_OUT_DIR" >"$TMP_DIFF" 2>&1; then
      ok "JS 产物与 TS 源码一致（$(ls "$REPO_ROOT/$JS_OUT_DIR"/*.js | wc -l | tr -d ' ') 个文件）"
    else
      fail "JS 产物与 TS 源码不一致（- 重编译 / + 仓库里提交的）："
      cat "$TMP_DIFF" >&2
      fail "  改了 site/scripts/** 就得跑 bun run site:build:js，把 ${JS_OUT_DIR}/*.js 一起提交"
      bad=1
    fi
  else
    fail "tsc 编译失败（site/${JS_TSCONFIG}）"
    bad=1
  fi

  return "$bad"
}

CMD="${1:-check}"
shift || true
case "$CMD" in
check | "") ;;
*) fail "未知子命令：${CMD}（唯一子命令：check）"; exit 2 ;;
esac
while [ $# -gt 0 ]; do
  case "$1" in
  *)
    fail "未知参数：$1"
    exit 2
    ;;
  esac
done

BAD=0
log "① 图片产物"
if check_images; then ok "图片产物齐全"; else fail "图片产物不齐"; BAD=1; fi
log "② JS 产物"
if check_js; then ok "JS 产物新鲜"; else fail "JS 产物不新鲜"; BAD=1; fi
if [ "$BAD" -ne 0 ]; then exit 1; fi
ok "构建产物检查通过"
