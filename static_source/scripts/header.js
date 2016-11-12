/* eslint-env browser */
/* global ce, Promise, eventPromise, DOMContentLoadedPromise, store, loggedIn, loggedInAs, parseQueryUrl*/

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
	
	logSubmit.addEventListener('click', submitLogIn);
	logSubmit.parentElement.addEventListener('submit', submitLogIn);
	
	signSubmit.addEventListener('click', submitSignUp);
	signSubmit.parentElement.addEventListener('submit', submitSignUp);
	
	function submitLogIn(event) {
		handleLoginWith(
			logFeedback,
			ce.auth.fetchLogin(logEmail.value, logPassword.value) );
		
		return ce.base.stopEvent(event);
	}
	
	function submitSignUp(event) {
		handleLoginWith(
			signFeedback,
			ce.auth.fetchNewAccount(signEmail.value, signPassword.value) );
		
		return ce.base.stopEvent(event);
	}
	
	
	//Takes DOM element feedback, fetch promise.
	function handleLoginWith(feedback, fetchPromise) {
		feedback.textContent = 'Working…';
		feedback.className = feedbackClass;
		
		return fetchPromise
		.catch(function(e) {
			feedback.textContent = 'Sorry, an error happened.';
			feedback.className = feedbackClass + ' negative';
			throw(e);
		})
		.then(function(response) {
			if(response.success) {
				feedback.textContent = 'We\'re in!';
				feedback.className = feedbackClass + ' positive'; //Unsets negative class.
				window.setTimeout(function() { 
					log.className = ''; 
					feedback.textContent = '';
					feedback.className = feedbackClass;
				}, 500);
			} else {
				feedback.textContent = 'Unknown email or password.';
				feedback.className = feedbackClass + ' negative'; //Unsets negative class.
			}
		});
	}
	
	
	document.getElementById('header-log-out').addEventListener('click', function submitLogout(event) {
		var logOutElement = this;
		logOutElement.className = "clicked";
		
		var gettingLogout = ce.auth.fetchLogout();
		if(!ce.flags.pageHandlesLogout) { 
			gettingLogout.then(ce.bound(window.location, 'reload')); 
		}
		
		return ce.base.stopEvent(event);
	});
	
	
	
	updateLoginFields();
	document.addEventListener('ceGeneralUpdate', updateLoginFields);
	function updateLoginFields() {
		document.body.setAttribute('logged-in', loggedIn());
		document.getElementById('header-account-name').textContent = 'Welcome, ' + store.get('my/login/name') + '!';
		document.getElementById('header-account-name').setAttribute('href', '/profile?id=' + store.get('my/login/id'));
		logEmail.value = store.get('my/login/email');
		signEmail.value = store.get('my/login/email');
	}
});