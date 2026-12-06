#!/usr/bin/env bash
set -euo pipefail

REPO="mmmidk/deepcode"
APP="deepcode"
VERSION=""
UNINSTALL=0
ZIP=""

while [ $# -gt 0 ]; do
  case "$1" in
    --uninstall) UNINSTALL=1; shift ;;
    --version) VERSION="${2:-}"; shift 2 ;;
    --zip) ZIP="${2:-}"; shift 2 ;;
    -h|--help)
      echo "install.sh [--version <x.y.z>] [--zip <local.zip>] [--uninstall]"
      exit 0 ;;
    *) echo "unknown option: $1"; exit 2 ;;
  esac
done

OS="$(uname -s)"
ARCH="$(uname -m)"
case "$OS" in
  Darwin) PLAT="darwin" ;;
  Linux) PLAT="linux" ;;
  *) echo "unsupported OS: $OS"; exit 3 ;;
esac
case "$ARCH" in
  x86_64|amd64) CPU="x64" ;;
  arm64|aarch64) CPU="arm64" ;;
  *) echo "unsupported arch: $ARCH"; exit 3 ;;
esac

if [ "$PLAT" = "darwin" ]; then
  APP_DIR="$HOME/Applications/${APP}.app"
  BIN="${APP_DIR}/Contents/MacOS/${APP}"
  DATA="$HOME/Library/Application Support/${APP}"
  CLI_LINK="$HOME/.local/bin/${APP}"
else
  APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/${APP}"
  BIN="${APP_DIR}/${APP}"
  DATA="${XDG_CONFIG_HOME:-$HOME/.config}/${APP}"
  CLI_LINK="$HOME/.local/bin/${APP}"
fi
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"

if [ "$UNINSTALL" = "1" ]; then
  rm -rf "$APP_DIR"
  rm -f "$CLI_LINK"
  rm -f "$DESKTOP_DIR/${APP}.desktop"
  for size in 16 24 32 48 64 128 256; do
    rm -f "$ICON_ROOT/${size}x${size}/apps/${APP}.png"
  done
  if [ "$PLAT" = "linux" ]; then
    command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
    command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$ICON_ROOT" >/dev/null 2>&1 || true
  fi
  echo "deepcode removed. Your settings and sessions are kept in: $DATA"
  exit 0
fi

if [ -z "$VERSION" ] && [ -z "$ZIP" ]; then
  SELF_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd || pwd)"
  LOCAL=""
  for dir in "$PWD" "$SELF_DIR" "$SELF_DIR/.."; do
    found="$(ls -1 "${dir}/${APP}"-*-"${PLAT}"-"${CPU}".zip 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$found" ]; then LOCAL="$found"; break; fi
  done
  if [ -n "$LOCAL" ] && [ -f "$LOCAL" ]; then
    ZIP="$LOCAL"
    VERSION="$(basename "$LOCAL" | sed -n "s/^${APP}-\\(.*\\)-${PLAT}-${CPU}\\.zip$/\\1/p")"
    echo "using local archive $(basename "$LOCAL")"
  fi
fi

if [ -z "$VERSION" ] && [ -z "$ZIP" ]; then
  VERSION="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p' | head -n1 || true)"
  if [ -z "$VERSION" ]; then
    echo "could not resolve the latest version - pass --version"
    exit 4
  fi
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

if [ -z "$ZIP" ]; then
  ZIP="${TMP}/${APP}.zip"
  URL="https://github.com/${REPO}/releases/download/v${VERSION}/${APP}-${VERSION}-${PLAT}-${CPU}.zip"
  echo "downloading ${URL}"
  curl -fL --retry 3 --retry-delay 2 -o "$ZIP" "$URL"
fi

if [ ! -f "$ZIP" ]; then
  echo "zip not found: $ZIP"
  exit 5
fi

echo "extracting"
mkdir -p "$TMP/tree"
if [ "$PLAT" = "darwin" ]; then
  ditto -x -k "$ZIP" "$TMP/tree"
elif command -v unzip >/dev/null 2>&1; then
  unzip -q "$ZIP" -d "$TMP/tree"
elif command -v python3 >/dev/null 2>&1; then
  python3 -m zipfile -e "$ZIP" "$TMP/tree"
else
  echo "need unzip or python3 to extract the archive"
  exit 7
fi

if [ "$PLAT" = "darwin" ]; then
  SRC="$TMP/tree/${APP}.app"
  [ -d "$SRC" ] || { echo "archive has no ${APP}.app"; exit 6; }
  mkdir -p "$HOME/Applications"
  rm -rf "$APP_DIR"
  cp -R "$SRC" "$APP_DIR"
  xattr -dr com.apple.quarantine "$APP_DIR" >/dev/null 2>&1 || true
  chmod +x "$BIN"
  chmod +x "$APP_DIR/Contents/Resources/opencode-cli" 2>/dev/null || true
  TARGET="$BIN"
else
  SRC="$TMP/tree"
  [ -x "$SRC/${APP}" ] || { echo "archive has no ${APP} binary"; exit 6; }
  rm -rf "$APP_DIR"
  mkdir -p "$(dirname "$APP_DIR")"
  cp -R "$SRC" "$APP_DIR"
  chmod +x "$BIN"
  chmod +x "$APP_DIR/resources/opencode-cli" 2>/dev/null || true
  SANDBOX=""
  if [ -f "$APP_DIR/chrome-sandbox" ]; then
    chmod 4755 "$APP_DIR/chrome-sandbox" 2>/dev/null || true
    OWNER="$(stat -c %u "$APP_DIR/chrome-sandbox" 2>/dev/null || echo "")"
    if [ -n "$OWNER" ] && [ "$OWNER" != "0" ]; then
      if command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then
        sudo -n chown root:root "$APP_DIR/chrome-sandbox" >/dev/null 2>&1 || true
        sudo -n chmod 4755 "$APP_DIR/chrome-sandbox" >/dev/null 2>&1 || true
      fi
      OWNER="$(stat -c %u "$APP_DIR/chrome-sandbox" 2>/dev/null || echo "")"
      [ "$OWNER" = "0" ] || SANDBOX="--no-sandbox"
    fi
  fi
  LAUNCHER="$APP_DIR/deepcode-launch"
  printf '#!/bin/sh\nexec "%s" %s "$@"\n' "$BIN" "$SANDBOX" > "$LAUNCHER"
  chmod +x "$LAUNCHER"
  TARGET="$LAUNCHER"
  mkdir -p "$DESKTOP_DIR"
  cp "$APP_DIR/deepcode.desktop" "$DESKTOP_DIR/${APP}.desktop"
  sed -i "s|^Exec=.*|Exec=${TARGET} %U|" "$DESKTOP_DIR/${APP}.desktop" 2>/dev/null || true
  if [ -f "$APP_DIR/deepcode.png" ]; then
    for size in 16 24 32 48 64 128 256; do
      mkdir -p "$ICON_ROOT/${size}x${size}/apps"
      cp "$APP_DIR/deepcode.png" "$ICON_ROOT/${size}x${size}/apps/${APP}.png"
    done
    command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$ICON_ROOT" >/dev/null 2>&1 || true
    command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
  fi
fi

mkdir -p "$(dirname "$CLI_LINK")"
ln -sf "$TARGET" "$CLI_LINK"

echo "installed: $APP_DIR"
echo "launch: $TARGET"
if [ "$PLAT" = "darwin" ]; then
  open "$APP_DIR"
else
  echo "app menu entry: $DESKTOP_DIR/${APP}.desktop"
fi
