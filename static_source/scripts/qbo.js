/* eslint-env browser, es6*/
/* global getJsonPromise, intuit */
"use strict";

getJsonPromise('get', 'api/0.1/qboAppCenterBaseUrl')
.then(appCenterBase=>new Promise(resolve=>{
	const intuitScript = document.createElement('script');
	intuitScript.addEventListener('load', resolve);
	intuitScript.setAttribute('src', `${appCenterBase}/Content/IA/intuit.ipp.anywhere-1.3.1.js`);
	document.body.appendChild(intuitScript);
}))
.then(()=>document.getElementById('key').addEventListener('blur', 
	()=>intuit.ipp.anywhere.setup({
		grantUrl: `${document.location.origin}/api/0.1/qboRequestToken?key=${encodeURIComponent(document.getElementById('key').value)}`,
		datasources: {
			quickbooks : true, //true if using Quickbooks API
			payments : false,  //true if using Payments API
		}
	})
));