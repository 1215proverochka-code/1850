#!/usr/bin/env bash
set -euo pipefail

ARCHIVE_PATH="18600.zip"
TARGET_DIR="unpacked-18600"

if [ ! -f "$ARCHIVE_PATH" ]; then
  echo "Архив $ARCHIVE_PATH не найден"
  exit 1
fi

rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
unzip -q "$ARCHIVE_PATH" -d "$TARGET_DIR"

echo "Распаковано в папку: $TARGET_DIR"
ls -la "$TARGET_DIR"
