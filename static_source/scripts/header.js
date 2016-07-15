/* eslint-env browser */
/* global Promise, eventPromise, DOMContentLoadedPromise, store, loggedIn, loggedInAs, parseQueryUrl*/

"use strict";

//Set up log in and sign up menus expand/contract click handlers.
DOMContentLoadedPromise.then(function() {
	if(!document.querySelector('#main-header-bar')) { return; }
	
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
		store.get('my/login/email') ? logPassword.focus() : logEmail.focus();
	});
	
	sign.addEventListener('click', function() {
		sign.className = this.className ? '' : 'open'; 
		log.className = '';
		signEmail.focus();
	});
	
	
	logEmail.addEventListener('change', function() { signEmail.value = logEmail.value; });
	logEmail.addEventListener('keydown', function(e) { if((e.which||e.keycode)===13) { logPassword.focus(); } });
	signEmail.addEventListener('change', function() { logEmail.value = signEmail.value; });
	signEmail.addEventListener('keydown', function(e) { if((e.which||e.keycode)===13) { signPassword.focus(); } });
	logPassword.addEventListener('keydown', function(e) { if((e.which||e.keycode)===13) { logSubmit.dispatchEvent(new Event('click')); } });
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
				}, 500);
				
				store
				.set('my/login/id', response.id)
				.set('my/login/name', response.name)
				.set('my/login/authedUntil', Date.now() + 2*24*60*60*1000) //two days
				.set('my/login/email', logEmail.value);
				document.dispatchEvent(new Event('ceGeneralUpdate'));
			} else {
				feedback.textContent = 'Unknown email or password.';
				feedback.className = feedbackClass + ' negative'; //Unsets negative class.
			}
		});
	}
	
	
	
	logSubmit.addEventListener('click', submitLogIn);
	logSubmit.parentElement.addEventListener('submit', submitLogIn);
	
	signSubmit.addEventListener('click', submitSignUp);
	signSubmit.parentElement.addEventListener('submit', submitSignUp);
	
	function submitLogIn(event) {
		logFeedback.textContent = 'Working…';
		logFeedback.className = feedbackClass;
		
		handleLoginWith(
			logFeedback,
			fetch('/api/0.1/login', {
				method: 'POST',
				credentials: 'same-origin', //Allow the sending/setting of cookies for this request. (Defaults to 'don't set anything'.)
				body: JSON.stringify({
					email: logEmail.value,
					password: logPassword.value,
				}),
			})
		);
		
		event.stopPropagation();
		event.preventDefault();
		return false;
	}
	
	function submitSignUp(event) {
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
			.then(function(val) { return val; })
		);
		
		event.stopPropagation();
		event.preventDefault();
		return false;
	}
	
		
	
	document.getElementById('header-log-out').addEventListener('click', function(event) {
		var logOutElement = this;
		logOutElement.className = "clicked";
		fetch('/api/0.1/logout', { method:'POST', credentials:'same-origin' })
		.then(function(response) {
			if(response.status < 200 || response.status >= 300) { 
				throw new Error(response.statusText); }
		})
		.then(function() {
			localStorage.clear(); //get rid of potentially sensitive session data, takes with it the cache though. :(
			location.reload();
			//document.dispatchEvent(new Event('ceGeneralUpdate')); no reason to; we just refreshed the page
		});
		
		event.preventDefault();
		event.stopPropagation();
		return false;
	});
	
	
	
	var updateLoginFields = function() {
		//document.getElementById('header-login-panel').className = loggedIn() ? 'logged-in' : 'logged-out';
		document.body.setAttribute('logged-in', loggedIn());
		document.getElementById('header-account-name').textContent = 'Welcome, ' + store.get('my/login/name') + '!';
		document.getElementById('header-account-name').setAttribute('href', '/profile?id=' + store.get('my/login/id'));
		logEmail.value = store.get('my/login/email');
		signEmail.value = store.get('my/login/email');
	};
	updateLoginFields();
	document.addEventListener('ceGeneralUpdate', updateLoginFields);
});