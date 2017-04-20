This is the Cityecho website.
It supports FF/Chrome (from the past 6 months), and IE11+/Edge.  

DEV INSTALL NOTES:
- VirtualBox Server VM Setup (maybe next time, use qemu/kvm managed with libvirt?)
	- Switch the first and second networks, the second being the host-only network, to get an IP address to ssh to.
	- OR: Add to the guest's /etc/network/interfaces file and run ifup eth1.
		allow-hotplug eth1
		iface eth1 inet dhcp
	- set up ssh if needed
	- Run the output of gen_init, but:
		- Change admin to your user, in the script. This can be done with search and replace.
		- Remove the aws credentials from the script so we don't accidentally make use of them. Run in home directory.
		> sudo rm /var/www/ce_static -rf
		> sudo ln -s /media/sf_cityecho/static /var/www/ce_static #Should come online after we install guest additions and mount sf_cityecho.
		> ln -s /media/sf_cityecho ~/cityecho
	- Find the local IP, if any, with nmap -sn "192.168.56.*". The default seems to be 192.168.56.101. (192.168.56.1 is the host os)
	- Guest Additions:
		- host: install guest additions iso, sudo apt-get install virtualbox-guest-additions-iso
		- guest: sudo apt-get install dkms build-essential linux-headers-$(uname -r)
		- guest: cd /media/cdrom0, sudo sh VBoxLunuxAdditions.run, shut down VM. This installs guest additions.
		- host: add cityecho as a shared folder, selecting Auto-mount and Make Permanent. Transient folders can only be mounted once, for me.
		- guest: sudo usermod -aG vboxsf cityecho, to add yourself to the list of users who can write to the shared folder. Log in again for this to take effect.
		- guest: sudo usermod -aG vboxsf www-data, so the server can read from the shared folder.
		- host: run "make js" in cityecho to set up the symlink, since the guest OS can't set up symlinks.
		- guest: cd to /media/sf_cityecho and run make watch
	- Make sure echo CE_ENV is 'local development'.
	- To share the VM, clone it, zip up the cloned files, and upload them to google drive.
	- To enable git pull
		> ssh-keygen #a new key, probably id_rsa - I didn't add a password here.
		- add it to https://bitbucket.org/cityecho/cityecho/admin/deploy-keys/
		- configure ssh to use it in ~/.ssh/config
		> git config core.fileMode false #Make git ignore file permission changes, they're fixed in place by virtualbox's shared folder tech and can't be changed.
- Server
	- nginx: Set up server to serve this folder. #If not set up by gen_init.
	- mysql-server: 
		- Set up 5.7 or greater.
			- grab http://dev.mysql.com/downloads/repo/apt/ and configure
			- apt-get install mysql-common mysql-community-server mysql-community-client
			- Set the root password to that of "ce mysql testing db users" when prompted.
			- In an interactive session, configure as in the password notes of "ce mysql testing db users".
		- In project ~, sudo ln -s $(pwd)/init/CityEcho.cnf /etc/mysql/conf.d/CityEcho.cnf
			> sudo service mysql reload
			- This gives utf8mb4 connection support, so we can use our utf8mb4 tables.
	- install nodejs 5.2.0 #If not set up by gen_init.
- Make deps
	> sudo apt-get install entr xclip #provides entr for make watch, xclip for make init's final stage
	> npm install
	> npm install -g less@^2.7.1 less-plugin-clean-css@^1.5.1 node-gyp@^3.4.0 bunyan@^1.8.5 babel-cli@^6.18.0 babel-preset-react@^6.16.0 eslint@^3.9.1 eslint-plugin-react@^6.6.0 babel-eslint@^7.0.1 eslint-plugin-flowtype@2.25.0
		- provides lessc for CSS compilation, jshint for sublime text, node-gyp for node-scrypt for passwords, babel-cli and babel-preset-react for React components; eslint, eslint-plugin-react, and babel-eslint provide linting for React-flavoured js.
> export CE_ENV="local development" #or, CE_ENV="production" on the server
- put export CE_ENV="local development" in /etc/profile.d/ce-env.sh

GIT:
- git clone git@bitbucket.org:cityecho/cityecho.git
- add key to atlassian at https://bitbucket.org/account/user/cityecho/ssh-keys/

	
To launch a new server on Amazon:
- 'launch more like this' from an existing server, or follow the notes in server b setup log.txt, aws section.
- Fill in the advanced details → user data with the output from gen_init.sh. Start the server.
- While that's starting, set the elastic ip address to the new server and remove the old server from ~/.ssh/known_hosts.
- Wait for the startup script to finish. You'll see an empty file called ce_initial_install_successful appear if it worked.
- After the new server has initialized and rebooted, run ./push_ce_data.sh.
- Only now add the new server to the load balancer. Make sure it's status is "InService", and then remove the old server.
- After a few seconds, shut down the old server. Keep one old server around in case the new one breaks. Keep in mind you may have to run patcher if you resurrect an old server.

Ops:
- A new SSL certificate for HTTPS may be obtained by running ./letsencrypt-nosudo-ce-auto.sh, in ~/ssl/.

Website Compat Notes:
- The fetch() shim always sets cookies, wheras fetch() by default does not.

Tech Notes:
- olado/doT would be a good general-purpose templating library to use, since it's not too heavy like { is. However, the auto-fill attributes we have currently are very nice.
- <Rotonen> if you need to tweak the performance settings of postgis, look at what komoot and geofabrik have been doing - they've been quite liberally open in their conference talks and slides
- <Rotonen> [the lack of richmond meetups] is also an opportunity to just start startup hangouts at cafes
- The IP to allow someone to ssh to the site is on aws → ec2 → security groups -> ssh, http, https -> inbound.
- The IP to allow dev access to the google apis is on their dev console.
- MS office generated HTML is not compiled, merely passed through the HTML compiler based on it's namespace.

MySQL Workbench:
- SET NAMES 'utf8mb4'; #to allow astral plane unicode characters such as emojis. (This is done automatically by the nodejs server, but must be performed manually when using Workbench.)
	- insert into chats (chat_id, created_by, topic) values ('foo6', '9jkufp3q65di56uxzm0o', "topic 0 🍬"); #🍬, mb4 unicode!
- SET SQL_SAFE_UPDATES = 0; #Fixes "Error Code: 1175. You are using safe update mode and you tried to update a table without a WHERE that uses a KEY column To disable safe mode, toggle the option in Preferences -> SQL Editor and reconnect."

Operational Restrictions:
- We can't have more than one server.
	- Chat will break, because it relies on websocket events which can't be propagated between servers. eg, 2 servers, half the people can chat with each other.
- Make sure none of the servers are doing any batch processing when you shut them down.

QuickBooks/QBO:
- To get a new QuickBooks Key, visit /qbo and paste in qbo.accessKey from ~/data-server-config.js.
- To run the example in node-quickbooks: (See the readme.md for more details.)
	- In ~/node_modules/node-quickbooks/example, run npm install.
	- While that's going, fill in the consumerKey and consumerSecret in app.js from ~/data-server-config.js.
	> nodejs app.js 2>&1 | tee log.txt #The output is very long and we want the very top.
	- Visit :3000 and go through the steps. All done!