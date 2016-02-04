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



// Returns a function, that, as long as it continues to be invoked, will not
// be triggered. The function will be called after it stops being called for
// N milliseconds. If `immediate` is passed, trigger the function on the
// leading edge, instead of the trailing. (From underscore.js; modified.)
function debounce(wait, func, immediate) {
	var timeout;
	return function() {
		var context = this, args = arguments;
		var later = function() {
			timeout = null;
			if (!immediate) func.apply(context, args);
		};
		var callNow = immediate && !timeout;
		clearTimeout(timeout);
		timeout = setTimeout(later, wait);
		if (callNow) func.apply(context, args);
	};
}



function parseQueryUrl(url) {
	if(!url) { throw new Error('undefined url'); }
	
	var url_parts = url.split('?');
	var query_parts = Object.create(null);
	url_parts[1] && url_parts[1]
		.split('&')
		.map(function(p) { return p.split('='); })
		.forEach(function(p) { query_parts[p[0]] = decodeURIComponent(p[1]); });
	
	return query_parts;
}



var store = (function() {
	var cache = {};
	return {
		get: function(path) { 
			return cache[path] || JSON.parse(localStorage[path]||'""'); 
		},
		set: function(path, value) { 
			localStorage[path] = JSON.stringify(value), cache[path] = value; 
			return store;
		},
	};
})();

var loggedIn = function() {
	return store.get('my/login/id') && 
		store.get('my/login/authedUntil') > Date.now();
};
var loggedInAs = function(userId) {
	return store.get('my/login/id') === userId && 
		store.get('my/login/authedUntil') > Date.now();
};
