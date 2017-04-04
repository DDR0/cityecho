#!/bin/bash
#cloud-boothook #move this line to the top for AWS User Data to run it. It breaks the script if we try to run it manually.
#output in /var/log/cloud*
set -eu         #errors (non-zero returns) are fatal, non-existing env vars are fatal. (Use ||: 'or true' to work around this if needed.) 
set -o pipefail #misspelled commands before pipe are fatal
echo

echo "####### CE INSTALL SH START #######"
ln --symbolic --force /var/log/cloud-init-output.log /home/ubuntu #--force means we can run the script again if it bails without having to delete a lot of stuff.
locale-gen en_CA.UTF-8
echo



#unattended-upgrades logs to /var/log/dpkg.log and /var/log/unattended-upgrades/
echo "updating and installing apt packages"
export DEBIAN_FRONTEND=noninteractive
apt-get --assume-yes --quiet --option Dpkg::Options::="--force-confdef" \
	--option Dpkg::Options::="--force-confold" update
apt-get --assume-yes --quiet --option Dpkg::Options::="--force-confdef" \
	--option Dpkg::Options::="--force-confold" dist-upgrade
apt-get --assume-yes --quiet --option Dpkg::Options::="--force-confdef" \
	--option Dpkg::Options::="--force-confold" install \
	fail2ban needrestart nginx mysql-client sudo vim rsync unattended-upgrades jq #ufw is not needed, amazon has security groups. jq lets us parse the jsonl API logs.
echo



#Use Amazon's security groups instead of ufw.
#echo "configuring ufw" #this should mirror the server's aws security group
#ufw default deny
##ufw allow 21  #ftp/ftps
#ufw allow 22  #ssh
#ufw allow 80  #http
#ufw allow 443 #ssl/https
#ufw enable
#echo



echo "setting up ce folders"
cd /var/www
rm -rf html
mkdir --parents ce_static #--parents means mkdir doesn't bail if the directory exists, so we can run the script again if it bails without having to delete a lot of stuff.
chown www-data:www-data ce_static
chmod g+w ce_static #Let ubuntu write to the static file directory.

touch ssl-certificate-acme-challenge-response.txt #For ssl challenge response.
chown www-data:www-data ssl-certificate-acme-challenge-response.txt
chmod g+w ssl-certificate-acme-challenge-response.txt

cd /home/ubuntu
mkdir --parents cityecho
chown ubuntu:ubuntu cityecho
ln --symbolic --force /var/www/ce_static/ cityecho/static
chown --no-dereference www-data:www-data cityecho/static

mkdir --parents cityecho/.image_cache #This is used as a temporary storage for pictures, before being uploaded to S3. (On the local machine, no upload occurs so the images stay in this folder.)
chown www-data:www-data cityecho/.image_cache

ln --symbolic --force /var/www/ssl-certificate-acme-challenge-response.txt . #The first arg must be fully qualified, creates a link to self otherwise.
chown --no-dereference www-data:www-data ssl-certificate-acme-challenge-response.txt
chmod g+w ssl-certificate-acme-challenge-response.txt #Let ubuntu write to the static file directory.
echo



echo "setting up permissions"
usermod --append --groups www-data ubuntu
echo


echo "configuring aws"
mkdir --parents .aws
echo CE_INCLUDE_AWS_CONFIG_B64 | base64 -d > .aws/config
echo


echo "configuring nginx"
echo CE_INCLUDE_NGINX_CONF_B64 | base64 -d > /etc/nginx/sites-available/ce
rm --force /etc/nginx/sites-enabled/default
ln --symbolic --force /etc/nginx/sites-available/ce /etc/nginx/sites-enabled/ce
#service nginx reload #Not enabled; can't be reloaded until we push the SSL certs.
echo


echo "installing nodejs"
CE_INCLUDE_INSTALL_NODEJS
apt-get --assume-yes --quiet --option Dpkg::Options::="--force-confdef" \
	--option Dpkg::Options::="--force-confold" install \
	nodejs \
	build-essential g++ make #Needed for node-gyp, which is needed for NodeJS' scrypt.
echo CE_INCLUDE_NODEJS_API_CONF_B64 | base64 -d > /etc/systemd/system/ce-api.service
#systemctl enable ce-api #Not enabled; data-server.node.js won't exist here until we have a server we can pull the website data from. The reboot at the end of the process should eliminate the need to manually start the service.
echo


echo "installing npm packages"
cd /home/ubuntu/cityecho
npm install -g node-gyp bunyan #For NodeJS' scrypt.
echo CE_INCLUDE_PACKAGE_JSON_B64 | base64 -d > package.json
npm install --only=production
echo



touch /home/ubuntu/ce_initial_install_successful
echo "Install successful. The system will now restart." #Use the recently-updated kernel.
echo "Manual tasks (can performed by push_ce_data.sh):"
echo "- add the cityecho files in ~/cityecho"
echo "> systemctl enable ce-api && systemctl start ce-api" #logs at journalctl --follow -u ce-api
echo "####### CE INSTALL SH END #######"
echo
shutdown -r now