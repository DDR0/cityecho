#!/bin/bash
set -eu
set -o pipefail
IFS='' #keep newlines intact

script=$(cat init/base.sh)
script=${script/CE_INCLUDE_AWS_CONFIG_B64/$(base64 --wrap=0 init/ce-aws-configuration)}
script=${script/CE_INCLUDE_INSTALL_NODEJS/$(cat install_nodejs_7.x.sh)}
script=${script/CE_INCLUDE_NGINX_CONF_B64/$(base64 --wrap=0 init/ce-nginx-configuration)}
script=${script/CE_INCLUDE_NODEJS_API_CONF_B64/$(base64 --wrap=0 init/ce-nodejs-api-systemd.service)}
script=${script/CE_INCLUDE_PACKAGE_JSON_B64/$(base64 --wrap=0 package.json)}

echo $script | tee /dev/tty | xclip -selection clipboard
echo "#copied output to clipboard"