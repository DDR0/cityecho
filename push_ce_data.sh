#!/bin/bash
#Push the cityecho site data to the cityecho server.

set -eu
set -o pipefail

#Transfer over the API files.
echo "sending nodejs api files & database patches"
rsync --checksum --ignore-times --info=progress2 --copy-links --update --delete --recursive \
	package.json data-server.node.js data-server-config.js data-server-state.node.js data-server.node.js.sh batch-echopay-functions.js patcher.node.js patches \
	ce1:~/cityecho/
ssh ce1 'cd cityecho && nodejs patcher.node.js --no-rewind && cd ../ \
	&& sudo systemctl enable ce-api && sudo systemctl restart ce-api'
echo "(re)started api"
echo

echo "sending ssl keys"
rsync --checksum --ignore-times --update \
	ssl/domain.*.key ssl/signed.*.chained.crt \
	ce1:~/cityecho/ssl/
ssh ce1 'sudo service nginx start && sudo service nginx reload'
echo "(re)loaded nginx"
echo

echo "sending static website assets"
#Transfer over the static assets. Exclude the static/images/uploaded folder, it's a hack for not uploading uploaded images to aws.
rsync --checksum --ignore-times --info=progress2 --copy-links --update --delete --recursive static/ ce1:~/cityecho/static/ --exclude images/image_cache
echo "all done"
echo
echo "api logs, on the server, are at: sudo journalctl -u ce-api -o cat --follow | bunyan"
echo "nginx logs are at: tail -f /var/log/nginx/access.log"