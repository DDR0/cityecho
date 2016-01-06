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