#!/bin/bash
#Generate differently sized images for srcmap.
#Toggle the lines following [format] comments to switch between jpeg and png.

set -eu
set -o pipefail

if [ "$#" -lt 1 ]; then
	echo "Usage: generate_srcset_image image@6x.src.png [76CDC0]. The optional colour code is used as the background for jpeg if converting from a transparent png."
	exit -1
fi

bgcol=${2:-5f7685}

imgwidth=$(identify -format "%[fx:w]" "$1")
imgpath=${PWD##*/static}

steps=$(seq 100 -10 10)
for step in $steps; do
	newfile=${1//@*./\@$step%\.}
	#[format] enable for jpeg
	newfile=${newfile/.png/.jpeg}
	
	if [[ -f $newfile ]] ; then
		echo "Can't overwrite ${newfile}." #Safety.
		exit -2
	fi
	
	
	echo "$imgpath/${newfile/\%/\%25} $(($imgwidth*$step/100))w," #print srcmap contents
	#[format] enable for png
	#convert "$1" -resize $step% -strip -interlace png "$newfile" &
	#[format] enable for jpeg
	convert "$1" -resize $step% -strip -interlace jpeg -background \#"$bgcol" -flatten -quality 95 "$newfile" &
done

wait