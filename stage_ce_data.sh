#!/bin/bash
#Push the cityecho site data to the cityecho server.

set -eu
set -o pipefail


#Transfer over the API files.
echo "sending nodejs api files & database patches 1"
rsync --checksum --ignore-times --info=progress2 --copy-links --update --delete --recursive \
	data-server.node.js data-server-config.js data-server.node.js.sh patcher.node.js patches \
	test_init.frag.node.js \
	ce2:~/cityecho/
ssh ce2 'cd cityecho && nodejs patcher.node.js --no-rewind && cd ../ \
	&& sudo systemctl enable ce-api && sudo systemctl restart ce-api'
echo "(re)started api"
echo

echo "sending static website assets 1"
#Transfer over the static assets. Exclude the static/images/uploaded folder, it's a hack for not uploading uploaded images to aws.
rsync --checksum --ignore-times --info=progress2 --copy-links --update --delete --recursive static/ ce2:~/cityecho/static/ --exclude images/image_cache


# echo
# echo
# 
# 
# #Transfer over the API files.
# echo "sending nodejs api files & database patches 2"
# rsync --checksum --ignore-times --info=progress2 --copy-links --update --delete --recursive \
# 	data-server.node.js data-server-config.js data-server.node.js.sh patcher.node.js patches \
# 	test_init.frag.node.js \
# 	ce3:~/cityecho/
# ssh ce3 'cd cityecho && nodejs patcher.node.js --no-rewind && cd ../ \
# 	&& sudo systemctl enable ce-api && sudo systemctl restart ce-api'
# echo "(re)started api"
# echo
# 
# echo "sending static website assets 2"
# #Transfer over the static assets. Exclude the static/images/uploaded folder, it's a hack for not uploading uploaded images to aws.
# rsync --checksum --ignore-times --info=progress2 --copy-links --update --delete --recursive static/ ce3:~/cityecho/static/ --exclude images/image_cache



echo
echo
echo "all done"
echo
echo "api logs, on the server, are at: sudo journalctl -u ce-api -o cat --follow | bunyan"
echo "nginx logs are at: tail -f /var/log/nginx/access.log"