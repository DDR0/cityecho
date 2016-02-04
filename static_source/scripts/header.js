/* jshint globalstrict:true, browser:true, devel:true */
/* global Promise, eventPromise, DOMContentLoadedPromise, store, loggedIn*/

"use strict";

//Set up log in and sign up menus expand/contract click handlers.
DOMContentLoadedPromise.then(function() {
	var feedbackClass = 'feedback-text';
	
	var log = document.getElementById('header-log-in');
	var sign = document.getElementById('header-sign-up');	
	var logEmail = log.parentElement.getElementsByTagName('input')[0];
	var logPassword = log.parentElement.getElementsByTagName('input')[1];
	var signEmail = sign.parentElement.getElementsByTagName('input')[0];
	var signPassword = sign.parentElement.getElementsByTagName('input')[1];
	var logSubmit = log.parentElement.getElementsByTagName('button')[0];
	var signSubmit = sign.parentElement.getElementsByTagName('button')[0];
	var logFeedback = logSubmit.parentElement.getElementsByClassName(feedbackClass)[0];
	var signFeedback = signSubmit.parentElement.getElementsByClassName(feedbackClass)[0];
	
	
	log.addEventListener('click', function() {
		log.className = this.className ? '' : 'open';
		sign.className = '';
	});
	
	sign.addEventListener('click', function() {
		sign.className = this.className ? '' : 'open'; 
		log.className = '';
	});
	
	
	logEmail.addEventListener('change', function() { signEmail.value = logEmail.value; });
	logEmail.addEventListener('keydown', function(e) { if((e.which||e.keycode)===13) { logPassword.focus(); } });
	signEmail.addEventListener('change', function() { logEmail.value = signEmail.value; });
	signEmail.addEventListener('keydown', function(e) { if((e.which||e.keycode)===13) { signPassword.focus(); } });
	logPassword.addEventListener('change', function() { signPassword.value = ''; });
	logPassword.addEventListener('keydown', function(e) { if((e.which||e.keycode)===13) { logSubmit.dispatchEvent(new Event('click')); } });
	signPassword.addEventListener('change', function() { logPassword.value = ''; });
	signPassword.addEventListener('keydown', function(e) { if((e.which||e.keycode)===13) { signSubmit.dispatchEvent(new Event('click')); } });
	
	
	logSubmit.addEventListener('click', function() {
		logFeedback.textContent = 'Working…';
		logFeedback.className = feedbackClass;
		
		fetch('/api/0.1/login', {
			method: 'POST',
			credentials: 'same-origin', //Allow the setting of cookies for this request. (Defaults to 'don't set anything'.)
			body: JSON.stringify({
				email: logEmail.value,
				password: logPassword.value,
			}),
		})
		.then(function(response) {
			if(response.status < 200 || response.status >= 300) { 
				throw new Error(response.statusText); }
			return response.json();
		})
		.catch(function(e) {
			logFeedback.textContent = 'Error. Maybe check connection?';
			logFeedback.className = feedbackClass + ' negative';
			window.e = e;
			throw(e);
		})
		.then(function(response) {
			if(response.success) {
				logFeedback.textContent = 'You\'re in!';
				logFeedback.className = feedbackClass + ' positive'; //Unsets negative class.
				window.setTimeout(function() { 
					log.className = ''; 
					logFeedback.textContent = '';
					logFeedback.className = feedbackClass;
					logPassword.value = ''; //erase password
				}, 500);
				
				store
					.set('my/login/id', response.id)
					.set('my/login/name', response.name)
					.set('my/login/authedUntil', Date.now() + 1.728e8) //two days
					.set('my/login/email', logEmail.value);
				document.dispatchEvent(new Event('ceGeneralUpdate'));
			} else {
				logFeedback.textContent = 'Wrong email or password.';
				logFeedback.className = feedbackClass + ' negative'; //Unsets negative class.
			}
		});
	});
	
	signSubmit.addEventListener('click', function() {
		fetch('/api/0.1/create-account', {
			method: 'POST',
			credentials: 'same-origin',
			body: JSON.stringify({
				email: signEmail.value,
				password: signPassword.value,
			}),
		}).then(console.log.bind(console));
	});
	
	var updateLoginFields = function() {
		document.getElementById('header-login-panel').className = loggedIn() ? 'logged-in' : 'logged-out';
		document.getElementById('header-account-name').textContent = 'Welcome, ' + store.get('my/login/name') + '!';
		document.getElementById('header-account-name').setAttribute('href', '/profile?id=' + store.get('my/login/id'));
	};
	updateLoginFields();
	document.addEventListener('ceGeneralUpdate', updateLoginFields);
});