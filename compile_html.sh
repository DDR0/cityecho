#!/bin/bash
set -eu
set -o pipefail
IFS='' #keep newlines intact

script=$(cat $1)

#Don't forget to add new file dependancies in the makefile.
script=${script/CE_INCLUDE_HEAD_FIELDS/$(cat static_source/head_fields.frag.html)}
script=${script/CE_INCLUDE_HEADER/$(cat static_source/header.frag.html)}

echo $script