#!/bin/bash
#Generate thumbnails for SVG images.

set -eu
set -o pipefail

for file in *.svg; do
	thumb=${file%.svg}.thumbnail
	inkscape -z -e "$thumb" -w 200 "$file" > /dev/null &
done

wait