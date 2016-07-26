#!/bin/bash
#set -eu #just keep running
#set -o pipefail
IFS='' #keep newlines intact

while [ true ]; do
	curl "localhost:8002/api/0.1/${1}" --silent --no-buffer | python -mjson.tool
	echo -e "\x1b[33m╺━━━━━━━━━━━━╸\x1b[39m"
	sleep 0.2;
done