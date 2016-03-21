/* eslint-env browser */
/* global Promise, eventPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl, getJsonPromise */
"use strict";

DOMContentLoadedPromise.then(function() {
	document.querySelector('#continue-button').addEventListener('click', function() {
		var loc = this.getAttribute('href');
		
		loc += '?city=' + document.querySelector('#city').value;
		
		var opts = document.querySelectorAll('input[type="radio"]:checked');
		for (var i = 0; i < opts.length; i++) {
			loc += '&' + opts[i].getAttribute('name') + '=' + opts[i].getAttribute('value');
		}
		
		document.location.href = loc;
	});
});