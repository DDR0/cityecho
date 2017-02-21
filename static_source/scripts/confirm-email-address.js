/* eslint-env browser */
/* global Promise, eventPromise, DOMContentLoadedPromise, detokenizeJwt, loggedInAs, store, parseQueryUrl, getJsonPromise, ceResizeImageForUpload, google, getPlaceComponent */
"use strict";

DOMContentLoadedPromise.then(function() {
	var output = document.querySelector('#output');
	var params = parseQueryUrl();
	var callback = (detokenizeJwt(params.token)||{}).callback;
	if(!callback) {
		output.innerHTML = 'Sorry, something\'s wrong - there is nothing to confirm here. If this problem keeps happening, please email us at <a href="mailto:info@cityecho.ca">info@cityecho.ca</a>.';
		throw new Error('missing callback param');
	}
	if(!(1+[
		'verifyEmail',
		'verifyRentopediaSubscription',
		'verifyRentopediaSubscriptionAndCreateAccount',
		'verifyNewsletterSubscription',
		'verifyNewsletterSubscriptionAndCreateAccount',
		'verifyEchopayPayment',
	].indexOf(callback))) {
		output.innerHTML = 'Someone has tampered with this verification link and broke it. If this keeps happening, please email us at <a href="mailto:info@cityecho.ca">info@cityecho.ca</a>.';
		throw new Error('invalid callback param \''+callback+'\'');
	}
	
	getJsonPromise('post', '/api/0.1/'+callback, params)
	.then(function(resp) {
		output.innerHTML = 'Email verified. Have a nice day.';
	})
	.catch(function(resp) {
		output.innerHTML = 'Sorry, your email could not be verified. If this problem keeps happening, please email us at <a href="mailto:info@cityecho.ca">info@cityecho.ca</a>.';
	});
});