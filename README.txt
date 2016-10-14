Cityecho
- This is a demo website for CE. 
- It supports FF/Chrome (from the past 6 months), and IE11+/Edge. 
- It does not support mobile devices at the moment.

DEV INSTALL NOTES:
- Server
	- nginx: Set up server to serve this folder.
	- mysql-server: Set up. In project ~, sudo ln -s $(pwd)/init/CityEcho.cnf /etc/mysql/conf.d/CityEcho.cnf
	- install nodejs 5.2.0
- Make deps
	- sudo apt-get install npm        (only if needed, provided by nodejs)
	- sudo apt-get install entr xclip (provides entr for make watch, xclip for make init's final stage)
	- npm install -g less less-plugin-clean-css jshint@^2.9.1-rc1 node-gyp   (provides lessc for CSS compilation, jshint for sublime text, node-gyp for node-scrypt for passwords)
- set CE_ENV="local development" (or, CE_ENV="production" on the server)
	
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