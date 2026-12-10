#!/usr/bin/env bash
# Copies the app into site/app so the GitHub Pages build (gh-pages branch = contents of site/) hosts a live, zero-install demo next to the project site.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf site/app
mkdir -p site/app
cp -r index.html styles.css src assets site/app/
echo "Built site/app"
