#!/bin/bash
#Push the cityecho site data to a cityecho server.

set -eu
set -o pipefail

#Transfer over the API files.
echo "sending nodejs api files"
rsync --info=progress2 \
	data-server.node.js data-server.node.js.sh reset-database.node.js \
	ce1:~/cityecho/
echo
echo "starting api"
ssh ce1 'sudo systemctl enable ce-api && sudo systemctl start ce-api'
#logs at sudo journalctl --follow -u ce-api
echo

echo "sending static website assets"
#Transfer over the static assets.
rsync --info=progress2 --recursive --delete static/ ce1:~/cityecho/static/
echo "all done"