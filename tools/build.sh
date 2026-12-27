#!/bin/sh
set -e
cd "$(dirname "$0")/.."
mkdir -p dist
rm -f dist/the-dark-side.zip
(cd extension && zip -qr ../dist/the-dark-side.zip .)
echo dist/the-dark-side.zip
