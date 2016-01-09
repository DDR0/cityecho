#!/bin/bash
#output in /var/log/cloud*
set -eu         #errors (non-zero returns) are fatal, non-existing env vars are fatal. (Use ||: 'or true' to work around this if needed.) 
set -o pipefail #misspelled commands before pipe are fatal
echo

echo "####### CE INSTALL SH START #######"
ln -s /var/log/cloud-init-output.log /home/admin
echo



echo "updating and installing apt packages"
export DEBIAN_FRONTEND=noninteractive
apt-get --assume-yes --quiet --option Dpkg::Options::="--force-confdef" \
	--option Dpkg::Options::="--force-confold" update
apt-get --assume-yes --quiet --option Dpkg::Options::="--force-confdef" \
	--option Dpkg::Options::="--force-confold" upgrade
apt-get --assume-yes --quiet --option Dpkg::Options::="--force-confdef" \
	--option Dpkg::Options::="--force-confold" install \
	fail2ban needrestart ufw nginx mysql-client sudo vim rsync
echo



echo "configuring ufw" #this should mirror the server's aws security group
ufw default deny
#ufw allow 21  #ftp/ftps
ufw allow 22  #ssh
ufw allow 80  #http
ufw allow 443 #ssl/https
ufw enable
echo



echo "setting up ce folders"
cd /var/www
rm -rf html
mkdir ce_static
chown www-data:www-data ce_static
chmod g+w ce_static #Let admin write to the static file directory.

cd /home/admin
mkdir cityecho
chown admin:admin cityecho
ln -s /var/www/ce_static/ cityecho/static
chown --no-dereference www-data:www-data cityecho/static
echo



echo "setting up permissions"
usermod --append --groups www-data admin
echo


echo "configuring nginx"
echo CE_INCLUDE_NGINX_CONF_B64 | base64 -d > /etc/nginx/sites-available/ce
rm -f /etc/nginx/sites-enabled/default
ln -s /etc/nginx/sites-available/ce /etc/nginx/sites-enabled/ce
service nginx reload
echo


echo "installing nodejs"
CE_INCLUDE_INSTALL_NODEJS
apt-get --assume-yes --quiet --option Dpkg::Options::="--force-confdef" \
	--option Dpkg::Options::="--force-confold" install nodejs
echo CE_INCLUDE_NODEJS_API_CONF_B64 | base64 -d > /etc/systemd/system/ce-api.service
#systemctl enable ce-api #Not enabled; data-server.node.js won't exist here until we have a server we can pull the website data from. The reboot at the end of the process should eliminate the need to manually start the service.
echo


echo "installing npm packages"
cd /home/admin/cityecho
echo CE_INCLUDE_PACKAGE_JSON_B64 | base64 -d > package.json
npm install
echo



touch /home/admin/ce_initial_install_successful
echo "Install successful. The system will now restart." #Use the recently-updated kernel.
echo "Manual tasks (can performed by push_ce_data.sh):"
echo "- add the cityecho files in ~/cityecho"
echo "> systemctl enable ce-api && systemctl start ce-api" #logs at journalctl --follow -u ce-api
echo "####### CE INSTALL SH END #######"
echo
shutdown -r -t 5 now #Send the signal in 5 seconds, but schedule it now… or something like that. This call is not reentrant.