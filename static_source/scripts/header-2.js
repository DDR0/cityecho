/* eslint-env browser */
/* global ce, Promise, eventPromise, DOMContentLoadedPromise, store, loggedIn, loggedInAs, parseQueryUrl*/

"use strict";

//Drop-down menu
DOMContentLoadedPromise.then(function() {
	ce.base.addEventHandlersOn
	
	('.toggle-menu', 'click', function(event) { 
		event.target.classList.toggle('expanded'); 
	})
	
	('.toggle-menu-click-away', 'click', function(event) {
		document.querySelector('.toggle-menu.expanded').classList.remove('expanded');
	})
	
	('.create-account', 'click', function(event) {
		event.preventDefault();
		document.querySelector('.toggle-menu.expanded').classList.remove('expanded');
		ce.base.modal({
			title: 'Create New Account',
			body: [
				{ type: 'input', attrs: { class:'email', type:'email', placeholder:'email' } },
				{ type: 'input', attrs: { class:'password', type:'password', placeholder:'password' } },
			]
		}).then(function(modal) {
			ce.auth.fetchNewAccount(
				modal.querySelector('.email').value, 
				modal.querySelector('.password').value
			);
		});
	})
	
	('.log-in', 'click', function(event) {
		event.preventDefault();
		document.querySelector('.toggle-menu.expanded').classList.remove('expanded');
		ce.base.modal({
			title: 'Log In',
			body: [
				{ type: 'input', attrs: { class:'email', type:'email', placeholder:'email' } },
				{ type: 'input', attrs: { class:'password', type:'password', placeholder:'password' } },
			]
		}).then(function(modal) {
			ce.auth.fetchLogin(
				modal.querySelector('.email').value, 
				modal.querySelector('.password').value
			);
		});
	})
	
	('.log-out', 'click', function(event) {
		event.preventDefault();
		document.querySelector('.toggle-menu.expanded').classList.remove('expanded');
		ce.auth.fetchLogout();
	});
});