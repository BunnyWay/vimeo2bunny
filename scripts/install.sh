#!/bin/bash
set -e

OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m)

case "$OS" in
  darwin) OS="macos" ;;
  linux) OS="linux" ;;
esac

case "$ARCH" in
  x86_64|amd64) ARCH="x64" ;;
  arm64|aarch64) ARCH="arm64" ;;
esac

BINARY="vimeo2bunny-${OS}-${ARCH}"
REPO="BunnyWay/vimeo2bunny"
INSTALL_DIR="${HOME}/.local/bin"

mkdir -p "$INSTALL_DIR"
echo "Downloading vimeo2bunny..."
curl -fsSL "https://github.com/${REPO}/releases/latest/download/${BINARY}" -o "${INSTALL_DIR}/vimeo2bunny"
chmod +x "${INSTALL_DIR}/vimeo2bunny"

echo "Installed to ${INSTALL_DIR}/vimeo2bunny"
echo "Add to PATH: export PATH=\"\$PATH:${INSTALL_DIR}\""
