/* eslint-env browser */
/* global ce, Promise, google, DOMContentLoadedPromise, loggedIn, loggedInAs */
"use strict";

document.querySelector('#start-now button').addEventListener('click', function() {
	document.querySelector('#start-now').classList.add('display-choices');
});