#!/bin/bash
set -e
cd "$(dirname "$0")"
mkdir -p obj
SDKS="iphoneos:ios17.0 iphonesimulator:ios17.0-simulator"
  for s in $SDKS; do sdk=${s%%:*}; tgt=${s#*:}
    xcrun -sdk $sdk metal -c Shader.metal -o obj/sh-$sdk.air -target air64-apple-$tgt
    xcrun -sdk $sdk metallib obj/sh-$sdk.air -o obj/default-$sdk.metallib
  done
