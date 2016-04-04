/* eslint-env browser */
/* global Promise, google, Pikaday, eventPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl, getJsonPromise */
"use strict";

var accountId = parseQueryUrl().id;
Promise.all([
	DOMContentLoadedPromise,
	getJsonPromise('get', '/api/0.1/getListingById?id=' + 'w66tqj-6jkz38-5lsoiu') //temporary value
])
.then(function(promised) {
	var listing = promised[1];
	return getJsonPromise('get', '/api/0.1/getAccountById?id=' + listing.owner_account_id)
	.catch(function() {
		console.error('Could not load account; recovering with demo data.');
		return {
			id: listing.owner_account_id,
			profile_picture: 'r09htd0gnk6ornfhpf',
		};
	})
	.then(function(account) {
		return [listing, account];
	});
})
.then(function(promised) {
	var listing = promised[0];
	var account = promised[1];
	
	console.log(listing, account);
});