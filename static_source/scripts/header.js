/* jshint globalstrict:true, browser:true, devel:true */
/* global Promise, eventPromise, DOMContentLoadedPromise*/

"use strict";

//Set up log in and sign up menus expand/contract click handlers.
DOMContentLoadedPromise.then(function() {
	var log = document.getElementById('header-log-in');
	var sign = document.getElementById('header-sign-up');
	log.addEventListener('click', function() {
		log.className = this.className ? '' : 'open';
		sign.className = '';
	});
	sign.addEventListener('click', function() {
		sign.className = this.className ? '' : 'open'; 
		log.className = '';
	});
	
	var logSubmit = log.parentElement.getElementsByTagName('button')[0];
	var logValues = log.parentElement.getElementsByTagName('input');
	var signSubmit = sign.parentElement.getElementsByTagName('button')[0];
	var signValues = sign.parentElement.getElementsByTagName('input');
	var logEmail = logValues[0];
	var signEmail = signValues[0];
	logSubmit.addEventListener('click', function() {
		fetch('/api/0.1/login', {
			method: 'POST',
			credentials: 'same-origin', //Allow the setting of cookies for this request. (Defaults to 'don't set anything'.)
			body: JSON.stringify({
				email: logEmail.value,
				password: logValues[1].value,
			}),
		}).then(console.log.bind(console));
	});
	signSubmit.addEventListener('click', function() {
		fetch('/api/0.1/create-account', {
			method: 'POST',
			credentials: 'same-origin',
			body: JSON.stringify({
				email: signEmail.value,
				password: signValues[1].value,
			}),
		}).then(console.log.bind(console));
	});
	logEmail.addEventListener('change', function() { 
		signEmail.value = logEmail.value; });
	signEmail.addEventListener('change', function() { 
		logEmail.value = signEmail.value; });
});