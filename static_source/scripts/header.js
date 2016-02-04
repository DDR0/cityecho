/* jshint globalstrict:true, browser:true, devel:true */
/* global Promise, eventPromise, DOMContentLoadedPromise, store, loggedIn, loggedInAs, parseQueryUrl*/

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
	
	
	function handleLoginWith(feedback, fetchPromise) {
		return fetchPromise
		.then(function(response) {
			if(response.status < 200 || response.status >= 300) { 
				throw new Error(response.statusText); }
			return response.json();
		})
		.catch(function(e) {
			feedback.textContent = 'Sorry, an error happened.';
			feedback.className = feedbackClass + ' negative';
			throw(e);
		})
		.then(function(response) {
			if(response.success) {
				feedback.textContent = 'You\'re in!';
				feedback.className = feedbackClass + ' positive'; //Unsets negative class.
				window.setTimeout(function() { 
					log.className = ''; 
					feedback.textContent = '';
					feedback.className = feedbackClass;
					logPassword.value = ''; //erase password
				}, 500);
				
				store
				.set('my/login/id', response.id)
				.set('my/login/name', response.name)
				.set('my/login/authedUntil', Date.now() + 1.728e8) //two days
				.set('my/login/email', logEmail.value);
				document.dispatchEvent(new Event('ceGeneralUpdate'));
			} else {
				feedback.textContent = 'Unknown email or password.';
				feedback.className = feedbackClass + ' negative'; //Unsets negative class.
			}
		});
	}
	
	logSubmit.addEventListener('click', function() {
		logFeedback.textContent = 'Working…';
		logFeedback.className = feedbackClass;
		
		handleLoginWith(
			logFeedback,
			fetch('/api/0.1/login', {
				method: 'POST',
				credentials: 'same-origin', //Allow the setting of cookies for this request. (Defaults to 'don't set anything'.)
				body: JSON.stringify({
					email: logEmail.value,
					password: logPassword.value,
				}),
			})
		);
		
	});
	
	signSubmit.addEventListener('click', function() {
		signFeedback.textContent = 'Working…';
		signFeedback.className = feedbackClass;
		
		handleLoginWith(
			signFeedback,
			fetch('/api/0.1/createAccount', {
				method: 'POST',
				credentials: 'same-origin',
				body: JSON.stringify({
					email: signEmail.value,
					password: signPassword.value,
				}),
			})
			.then(function(val) { console.log(val); return val; })
		);
	});
	
		
	
	document.getElementById('header-log-out').addEventListener('click', function() {
		var logOutElement = this;
		logOutElement.className = "clicked";
		fetch('/api/0.1/logout', { credentials:'same-origin' })
		.then(function(response) {
			if(response.status < 200 || response.status >= 300) { 
				throw new Error(response.statusText); }
		})
		.then(function() {
			store
			.set('my/login/id', '')
			.set('my/login/name', '');
			document.dispatchEvent(new Event('ceGeneralUpdate'));
		});
	});
	
	
	
	var updateLoginFields = function() {
		document.getElementById('header-login-panel').className = loggedIn() ? 'logged-in' : 'logged-out';
		document.getElementById('header-account-name').textContent = 'Welcome, ' + store.get('my/login/name') + '!';
		document.getElementById('header-account-name').setAttribute('href', '/profile?id=' + store.get('my/login/id'));
		logEmail.value = store.get('my/login/email');
		signEmail.value = store.get('my/login/email');
	};
	updateLoginFields();
	document.addEventListener('ceGeneralUpdate', updateLoginFields);
	
	
	
	var updateHeaderTitle = function() {
		var myProfile = loggedInAs(parseQueryUrl(location.href).id);
		document.querySelector('#main-header-bar > .header-title')
			.textContent = myProfile ? 'My Profile' : 'All Properties by Owner';
	};
	updateHeaderTitle();
	document.addEventListener('ceGeneralUpdate', updateHeaderTitle);
});