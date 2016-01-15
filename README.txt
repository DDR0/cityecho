Cityecho

This is a demo website for CE. It will not save any changes made.

DEV INSTALL NOTES:
- Server
	- nginx: Set up server to serve this folder.
	- mysql-server: Set up.
	- install nodejs 5.2.0
- Make deps
	- sudo apt-get install npm                (if needed, provided by nodejs)
	- npm install -g less jshint@^2.9.1-rc1   (provides lessc for CSS compilation, jshint for sublime text)
	- sudo apt-get install entr               (provides entr for make watch)
	- sudo apt-get install xclip              (make init, final stage)
- set CE_ENV="local development" (or, CE_ENV="production" on the server)
	
To launch a new server on Amazon:
- 'launch more like this' from an existing server, or follow the notes in server b setup log.txt, aws section.
- Fill in the advanced details → user data with the output from gen_init.sh. Start the server.
- While that's starting, set the elastic ip address to the new server and remove the old server from ~/.ssh/known_hosts.
- After the new server is initialized, booted, and rebooted; run push_ce_data.sh.