/* eslint-env browser */
/* global ce, Promise, eventPromise, DOMContentLoadedPromise, detokenizeJwt, loggedInAs, store, parseQueryUrl, getJsonPromise, ceResizeImageForUpload, google, getPlaceComponent */
"use strict";
ce.flags.devRefresh = false;

DOMContentLoadedPromise.then(function() {
	var output = document.querySelector('#output');
	var params = parseQueryUrl();
	var callback = (detokenizeJwt(params.token)||{}).callback;
	if(!callback) {
		output.innerHTML = '<span>Sorry, something\'s wrong - there is nothing to confirm here. If this problem keeps happening, please email us at <a href="mailto:info@cityecho.ca">info@cityecho.ca</a>.</span>';
		throw new Error('missing callback param');
	}
	if(!(1+[
		'verifyEchopayPayment',
	].indexOf(callback))) {
		output.innerHTML = '<span>This verification link is unknown, and won\'t work. If this keeps happening, please email us at <a href="mailto:info@cityecho.ca">info@cityecho.ca</a>.</span>';
		throw new Error('invalid callback param \''+callback+'\'');
	}
	
	getJsonPromise('post', '/api/0.1/'+callback, params)
	.then(function(resp) {
		if(typeof resp === 'object' && resp.action === 'login') {
			ce.auth.storeLogin(resp);
		}
		return resp;
	})
	.then(function(resp) {
		output.innerHTML = '<span>Payment confirmed. <a href="/echopay">See all payments.</a></span>';
	})
	.catch(function(resp) {
		output.innerHTML = '<span>Error: Sorry, we could not confirm your payment due to an unknown server error. If this problem keeps happening, please email us at <a href="mailto:info@cityecho.ca">info@cityecho.ca</a>.</span>';
	});
});