#!/bin/bash
#Push the cityecho site data to a cityecho server.

set -eu
set -o pipefail

#Transfer over the API files.
echo "sending nodejs api files"
rsync --checksum --ignore-times --info=progress2 --update \
	data-server.node.js data-server-config.js data-server.node.js.sh reset-database.node.js \
	ce1:~/cityecho/
echo
echo "(re)starting api"
ssh ce1 'sudo systemctl enable ce-api && sudo systemctl stop ce-api && sudo systemctl start ce-api'
echo

echo "sending static website assets"
#Transfer over the static assets. Exclude the static/images/uploaded folder, it's a hack for not uploading uploaded images to aws.
rsync --checksum --ignore-times --info=progress2 --copy-links --update --delete --recursive static/ ce1:~/cityecho/static/ --exclude images/image_cache
echo "all done"
echo
echo "api logs, on the server, are at: sudo journalctl -u ce-api -o cat --follow | bunyan"
echo "nginx logs are at: tail -f /var/log/nginx/access.log"