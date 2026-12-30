#!/bin/sh
set -eu
cd "$(dirname "$0")"
exec blood build --release --target wasm32-unknown-unknown --emit cdylib -o ../rush.wasm
