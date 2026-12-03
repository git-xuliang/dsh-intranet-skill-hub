#!/usr/bin/env bash
# 一键把当前分支同时推送到 Gitee(origin) 与 GitHub(github) 双远端。
# 用法：在仓库根目录执行  bash push-both.sh
# 前提：已配置两个 remote（见 README / workflow.md）：
#   git remote add origin  https://gitee.com/<owner>/<repo>.git
#   git remote add github  https://github.com/<owner>/<repo>.git
set -e

BRANCH="$(git branch --show-current)"
[ -n "$BRANCH" ] || BRANCH="main"

echo "==> 当前分支: $BRANCH"
echo "==> 远端列表:"
git remote -v | grep -E '^(origin|github)\s' || true

# 推送前敏感信息自检。规则全部用通用正则表达，脚本自身不含任何真实的内网
# 地址 / 令牌 / 用户名，避免把要防的东西写进代码里（这正是上一次的错误）。
# README.md 与 docs/DETAIL.md 里允许出现示例地址（192.168.x.x 演示用）。
SECRET_PATTERN='\b10\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\b|\b192\.168\.[0-9]{1,3}\.[0-9]{1,3}\b|\b172\.(1[6-9]|2[0-9]|3[01])\.[0-9]{1,3}\.[0-9]{1,3}\b|gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+'

if git grep -nE "$SECRET_PATTERN" -- ':!README.md' ':!docs/DETAIL.md' >/dev/null 2>&1; then
  echo "!! 检测到疑似内网地址 / 令牌 / 用户路径，已中止双推。请先清理："
  git grep -nE "$SECRET_PATTERN" -- ':!README.md' ':!docs/DETAIL.md' || true
  exit 1
fi
echo "==> 敏感信息自检通过。"

echo "==> 推送 origin (Gitee)..."
git push origin "$BRANCH"
echo "==> 推送 github (GitHub)..."
git push github "$BRANCH"

echo "==> 完成。校验两端 HEAD 是否一致:"
echo "  Gitee : $(git ls-remote origin "refs/heads/$BRANCH" | cut -f1)"
echo "  GitHub: $(git ls-remote github "refs/heads/$BRANCH" | cut -f1)"
