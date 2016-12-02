/* eslint-env browser */
/* global ce */
"use strict";

//Reload the page on SIGUSR2. Style live reloading is not working. >:(
function listenForReload() {
	ce.base.getJsonPromise('get', '/api/0.1/shouldReload')
		.then(ce.bound(location, 'reload'));
}

listenForReload();
setInterval(listenForReload, 2*60*1000); //re-listen every two minutes