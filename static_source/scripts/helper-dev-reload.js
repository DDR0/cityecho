/* eslint-env browser */
/* global ce */
"use strict";

//The browser-builtin live reloading stopped working today. So here's a manual shitty version of it that works.
//Note: This script used to be quite a bit longer, but it got simpler when we added websockets.
ce.socket.on('dev-reload', () =>
	ce.flags.devRefresh && window.location.reload() );