/* jshint globalstrict:true, browser:true, devel:true */
/* global window, Promise */

"use strict";

//Return a promise wrapper around an event. This still has all the issues with the event model, in that if the event doesn't happen during the promise's lifetime, the promise will never resolve.
function eventPromise(event) {
	return new Promise(window.addEventListener.bind(window, event));
}
//Initialise any loading event promises now; before anything's actually loaded. If the event does not fire; the promise will never suceed.
var DOMContentLoadedPromise = eventPromise('DOMContentLoaded');
var DocumentLoadPromise = eventPromise('load');

var loggedInAs = function(userId) {
	return localStorage['account.id'] === userId && localStorage['account.authedUntil'] > Date.now();
};