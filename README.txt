Cityecho
- This is a demo website for CE. 
- It supports FF/Chrome (from the past 6 months), and IE11+/Edge. 
- It does not support mobile devices at the moment.

DEV INSTALL NOTES:
- VirtualBox Server VM Setup
	- Switch the first and second networks, the second being the host-only network, to get an IP address to ssh to.
	- OR: Add to the guest's /etc/network/interfaces file and run ifup eth1.
		allow-hotplug eth1
		iface eth1 inet dhcp
	- set up ssh if needed
	- You can use gen_init, but change admin to your user. Remove the aws credentials so we don't accidentally make use of them. Run in home directory.	
	- Find the local IP, if any, with nmap -sn "192.168.56.*". The default seems to be 192.168.56.1.
- Server
	- nginx: Set up server to serve this folder. #If not set up by gen_init.
	- mysql-server: 
		- Set up 5.7 or greater.
			- grab http://dev.mysql.com/downloads/repo/apt/ and configure
			- apt-get install mysql-common mysql-community-server mysql-community-client
			- Set the root password to that of "ce mysql testing db users" when prompted.
			- In an interactive session, configure as in the password notes of "ce mysql testing db users".
		- In project ~, sudo ln -s $(pwd)/init/CityEcho.cnf /etc/mysql/conf.d/CityEcho.cnf
	- install nodejs 5.2.0 #If not set up by gen_init.
	> ln -s $(pwd)/static_source/scripts $(pwd)/static/scripts #If needed, link may be broken.
- Make deps
	> sudo apt-get install entr xclip #provides entr for make watch, xclip for make init's final stage
	> npm install -g less less-plugin-clean-css jshint@^2.9.1-rc1 node-gyp #provides lessc for CSS compilation, jshint for sublime text, node-gyp for node-scrypt for passwords
> export CE_ENV="local development" #or, CE_ENV="production" on the server
- put export CE_ENV="local development" in /etc/profile.d/ce-env.sh

	
To launch a new server on Amazon:
- 'launch more like this' from an existing server, or follow the notes in server b setup log.txt, aws section.
- Fill in the advanced details → user data with the output from gen_init.sh. Start the server.
- While that's starting, set the elastic ip address to the new server and remove the old server from ~/.ssh/known_hosts.
- After the new server has initialized and rebooted, run ./push_ce_data.sh.
- Only now add the new server to the load balancer. Make sure it's status is "InService", and then remove the old server.
- After a few seconds, shut down the old server. Keep one old server around in case the new one breaks. Keep in mind you may have to run patcher if you resurrect an old server.

Ops:
- A new SSL certificate for HTTPS may be obtained by running ./letsencrypt-nosudo-ce-auto.sh, in ~/ssl/.

Website Compat Notes:
- The fetch() shim always sets cookies, wheras fetch() by default does not.
- Home dev server is 70.79.49.115, remote is ?.

Tech Notes:
- olado/doT would be a good general-purpose templating library to use, since it's not too heavy like { is. However, the auto-fill attributes we have currently are very nice.
- <Rotonen> if you need to tweak the performance settings of postgis, look at what komoot and geofabrik have been doing - they've been quite liberally open in their conference talks and slides
- <Rotonen> [the lack of richmond meetups] is also an opportunity to just start startup hangouts at cafes

