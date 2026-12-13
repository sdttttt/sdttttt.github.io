#!/usr/bin/env bash
#
# 构建产物与源码是否对得上（preflight 的第 ⑥ 步）。
#
# 用法：
#   ./bin/artifacts.sh check     校验（默认，也是唯一子命令）
#
# 检查一件事（浏览器脚本已是 ES 模块进 Next bundle，图片是唯一需要
# 本地生成并提交的产物 —— Vercel 构建不跑图片转换）：
#   图片产物：assets/src/bg 的每张原图都有 site/public/bg/*.avif；
#   缺了硬失败。孤儿产物只警告。
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

BG_SRC_DIR="assets/src/bg"
BG_OUT_DIR="site/public/bg"
AVATAR_SRC="assets/src/avatar/avatar.jpg"
AVATAR_OUT="site/public/avatar.webp"

TMP_DIFF="$(mktemp)"
trap 'rm -rf "$TMP_DIFF"' EXIT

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
if [ "$BAD" -ne 0 ]; then exit 1; fi
ok "构建产物检查通过"
