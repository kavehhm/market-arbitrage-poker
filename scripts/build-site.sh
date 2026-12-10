#!/usr/bin/env bash
# Copies the app into docs/app so GitHub Pages (serving /docs) hosts a live, zero-install demo next to the project site.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf docs/app
mkdir -p docs/app
cp -r index.html styles.css src assets docs/app/
echo "Built docs/app"
