/* eslint-env browser */
/* global window, Promise */

"use strict";

//Return a promise wrapper around an event. This still has all the issues with the event model, in that if the event doesn't happen during the promise's lifetime, the promise will never resolve.
function eventPromise(event) {
	return new Promise(window.addEventListener.bind(window, event));
}
//Initialise any loading event promises now; before anything's actually loaded. If the event does not fire; the promise will never suceed.
var DOMContentLoadedPromise = eventPromise('DOMContentLoaded');
var DocumentLoadPromise = eventPromise('load');
var GoogleMapLoadedPromise = new Promise(function(resolve) { window.initGoogleMap = resolve; });



// Returns a function, that, as long as it continues to be invoked, will not
// be triggered. The function will be called after it stops being called for
// N milliseconds. If `immediate` is passed, trigger the function on the
// leading edge, instead of the trailing. (From underscore.js; modified.)
function debounce(wait, func, immediate) {
	var timeout;
	return function() {
		var context = this, args = arguments;
		var later = function() {
			timeout = null;
			if (!immediate) func.apply(context, args);
		};
		var callNow = immediate && !timeout;
		clearTimeout(timeout);
		timeout = setTimeout(later, wait);
		if (callNow) func.apply(context, args);
	};
}



function parseQueryUrl(url) {
	url = url || location.href;
	var url_parts = url.split('?');
	
	var query_parts = Object.create(null);
	url_parts[1] && url_parts[1]
		.split('&')
		.map(function(p) { return p.split('='); })
		.forEach(function(p) { query_parts[p[0]] = decodeURIComponent(p[1]); });
	return query_parts;
}



//Get the JSON payload value of a JWT.
function detokenizeJwt(token) { 
	try { return JSON.parse(atob(token.split('.')[1])); }
	catch(e) { return undefined; }
}



var store = (function() {
	var cache = {};
	var accessors = {
		get: function(path) { 
			return cache[path] || JSON.parse(localStorage[path]||'""'); 
		},
		set: function(path, value) {
			var cachedValue = cache[path];
			if(value === '') {
				delete cache[path], delete localStorage[path];
			} else {
				localStorage[path] = JSON.stringify(value)||'', cache[path] = value; 
			}
			if(cachedValue !== cache[path]) {
				var evt = new Event('ceUpdateStore');
				Object.defineProperty(evt, 'path', {value: path}); //Path is a built-in with only a setter.
				Object.defineProperty(evt, 'value', {value: value});
				document.dispatchEvent(evt);
			}
			return store;
		},
		glob: function(pathBit) {
			return Object.keys(localStorage)
				.filter(function(path) { return path.slice(0,pathBit.length) === pathBit; })
				.map(function(path) { return {'path':path, 'value':accessors.get(path)}; });
		},
		clear: function(pathBit) {
			pathBit = new RegExp('^'+pathBit);
			Object.keys(localStorage)
				.filter(function(path) { return pathBit.test(path); })
				.forEach(function(path) { accessors.set(path, ''); });
			return store;
		},
	};
	return accessors;
})();

var loggedIn = function() {
	return store.get('my/login/id') && 
		store.get('my/login/authedUntil') > Date.now();
};
var loggedInAs = function(userId) {
	return store.get('my/login/id') === userId && 
		store.get('my/login/authedUntil') > Date.now();
};



function getJsonPromise(verb, url, body) {
	var config = {
		method: verb, 
		credentials: 'same-origin', 
	};
	if(body) { config.body = JSON.stringify(body); }
	
	return fetch(url, config)
	.then(function(response) {
		if(response.status < 200 || response.status >= 300) {
			try {
				var msg = response.json().msg;
			} catch (e) {}
			throw new Error(msg || response.status);
		} 
		return response.json();
	});
}



var renderTemplateCache = {};
function renderFromTemplate(options, data) {
	//options: {string templateId, string targetId || node target}: target gets the rendered template as it's innerHTML.
	//data: The object containing the data to populate the template with.
	//The template is a node (a script tag with type text/template) containing a valid javascript object. JSON is acceptable, but not required.
	var templateId = options.templateId;
	
	var target = options.target || document.getElementById(options.targetId);
	target.innerHTML = '';
	
	var template = renderTemplateCache[templateId] || (renderTemplateCache[templateId] = eval('0,'+document.getElementById(templateId).textContent)); //Add the '0,' because the object is interpreted as block otherwise. We could use JSON.parse here, but JSON is significantly less pleasant than JS object literals to work with. No comments, for one.
	
	if (!data.forEach) { data = [data]; }
	data.forEach(function(datum) { 
		if (!template.forEach) { template = [template]; }
		template.forEach(function(elementTemplate) {
			target.appendChild(renderElement(elementTemplate, datum, '#'+templateId+'>'));
		});
	});	
	
	return target;
	
	function renderElement(templateObj, datum, path) {
		if (typeof templateObj === 'string') { 
			return document.createTextNode(templateObj); 
		}
		
		if (!templateObj.type) throw new Error('Template missing "type" for a child of '+path+'. (eg; img, div, span…)');
		path += templateObj.type;
		
		var elem = document.createElement(templateObj.type);
		
		Object.keys(templateObj.attrs||{}).forEach(function(key) {
			if (typeof templateObj.attrs[key] === 'string') {
				elem.setAttribute(key, templateObj.attrs[key]);
			} else {
				//Set a few extra attributes so we can link the element back to our data.
				elem.setAttribute('id', datum.id);
				elem.setAttribute('category', templateObj.attrs[key].category);
				elem.setAttribute('field', templateObj.attrs[key].field);
				elem.setAttribute(key,
					(templateObj.attrs[key].prefix||'') + //Prefix and postfix are mostly useful for hrefs.
					datum[templateObj.attrs[key].field] +
					(templateObj.attrs[key].postfix||'')
				);
			}
		});
		
		if (templateObj.field || templateObj.category) {
			if (!templateObj.field) throw new Error('Template missing "field" for element at '+path+'.');
			if (!templateObj.category) throw new Error('Template missing "category" for element at '+path+'.');
			if (templateObj.children) throw new Error('Template element can\'t reflect a data field and have children. '+path);
			
			elem.setAttribute('id', datum.id);
			elem.setAttribute('category', templateObj.category);
			elem.setAttribute('field', templateObj.field);
			elem.textContent = datum[templateObj.field];
		} else if (templateObj.children instanceof Array) {
			templateObj.children.forEach(function(child) {
				elem.appendChild(renderElement(child, datum, path+'>'));
			});
		}
		
		return elem;
	}
}


//Refresh session every 24 hours to keep people authenticated. (The session can be refreshed at any time up to 48 hours after initiation.)
refreshLogin(), setInterval(refreshLogin, 15*60*1000); //15 minutes
function refreshLogin() {
	if(store.get('my/login/authedUntil') - Date.now() < 1*24*60*60*1000) { //one day, always false if not logged in
		fetch('/api/0.1/refreshLogin', {
			method: 'POST',
			credentials: 'same-origin',
		}).then(function(response) {
			if(response.status === 200) {
				console.info('Refreshed login token.');
				store.set('my/login/authedUntil', Date.now() + 2*24*60*60*1000); //two days
			} else {
				console.info('Failed to refresh login token.');
			}
		});
	}
	//TODO: Add logic here to log someone out if their token has expired.
}



function pdump(tag) { //promise dump - takes a string tag and returns a promise which will log and return whatever is passed to it.
	return function(data) {
		console.info(tag+':', data);
		return data;
	};
}