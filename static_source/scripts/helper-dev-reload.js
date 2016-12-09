/* eslint-env browser */
/* global ce */
"use strict";

//Live reloading is not working today. >:( Also this script used to be a bit longer, but it got simpler when we added websockets.
ce.socket.on('dev-reload', ce.bound(location, 'reload'));