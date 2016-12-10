/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";

// Debug pings.
var silenceStart = moment.now();
ce.socket.on('!', function() { silenceStart = moment.now(); });
requestAnimationFrame(function refresh() {
	document.querySelector('#pingtest').textContent = moment.duration(moment.now() - silenceStart);
	requestAnimationFrame(refresh);
});