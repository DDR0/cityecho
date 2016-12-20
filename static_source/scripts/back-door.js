/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";

var debugPings = false;



// Debug pings.
var silenceStart = moment.now();
ce.socket.on('!', function() { silenceStart = moment.now(); });
debugPings && requestAnimationFrame(function refresh() {
	document.querySelector('#pingtest').textContent = moment.duration(moment.now() - silenceStart).as('seconds')+'s';
	requestAnimationFrame(refresh);
});