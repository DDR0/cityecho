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
function detokenize(token) { 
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



var _sub_html_escape_helper = document.createElement('span');
var _sub_escape_node_attribute = function(str) {
	_sub_html_escape_helper.setAttribute('escaper', str);
	return _sub_html_escape_helper.getAttribute('escaper');
};
var _sub_escape_node_content = function(str) {
	_sub_html_escape_helper.textContent = str;
	return _sub_html_escape_helper.innerHTML;
};
function sub(template_id, data) {
	var template;
	try {
		template = document.getElementById(template_id).textContent;
	} catch(e) {
		console.error(e);
		throw new Error('unknown element #'+template_id);
	}
	var output = '';
	
	//Record the first and last character positions of each substitution in the template.
	var substitutionStarts = []; //A substitution here, being the #{foo} part of a template.
	for (var i = 0; i < template.length; i++) {
		if(template[i] === '«') { substitutionStarts.push(i); }
	}
	
	var substitutionEnds = substitutionStarts.map(function(subStart, subIndex) {
		var maxIndex = substitutionStarts[subIndex+1] || template.length;
		for(var subEnd = subStart; subEnd < maxIndex; subEnd++) {
			if(template[subEnd] === '»') { return subEnd; } 
		}
		throw new Error('Template parsing for '+template_id+' failed at character '+subStart+': ' + template.slice(subStart, subEnd));
	});
	
	//Perform the substitution.
	var previousSubEnd = 0;
	var templateBits = substitutionStarts.map(function(_,i) {
		var subStart = substitutionStarts[i];
		var subEnd = substitutionEnds[i];
		
		var templateOpts;
		try {
			templateOpts = JSON.parse(template.slice(subStart + 1, subEnd));
		} catch(e) {
			console.error(template_id + ' JSON data:', template.slice(subStart + 1, subEnd));
			throw e;
		}
		
		var substitutionValue;
		function addRequiredIdFields() {
			substitutionValue += ' category="' + templateOpts.category + '" id="' + _sub_escape_node_attribute(data.id) + '"';
			substitutionValue += ' field="' + templateOpts.field + '"';
		}
		
		var content, tag;
		var loggedIn = loggedInAs(data.owner_account_id);
		if(templateOpts.inputType && loggedIn) { //Input types must be handled separately because they're structured with content as attributes, not as normal between-the-tags *content*.
			substitutionValue = '<input value="' + _sub_escape_node_attribute(data[templateOpts.field]||'') + '"';
			substitutionValue += ' type="' + templateOpts.inputType + '"';
			if(templateOpts.step) { substitutionValue += ' step="' + templateOpts.step + '"'; }
			addRequiredIdFields();
			substitutionValue += '></input>';
		} else if(templateOpts.textType || templateOpts.inputType) {
			tag = loggedIn || !templateOpts.notLogged ? 
				templateOpts.textType||'span' : templateOpts.notLogged;
			content = (_sub_escape_node_content(data[templateOpts.field]||''));
			substitutionValue = '<'+tag;
			addRequiredIdFields();
			substitutionValue += '>' + content + '</'+tag+'>'; 
		} else if(templateOpts.context === 'attribute') { //non-editable
			substitutionValue = _sub_escape_node_attribute(data[templateOpts.field]||'');
		} else if(templateOpts.context === 'uri component') { //non-editable
			try {
				substitutionValue = encodeURIComponent(data[templateOpts.field]||'');
			} catch (e) { 
				console.error(e), 
				substitutionValue = ''; 
			}
		} else if(templateOpts.context === 'uri') { //non-editable
			try {
				substitutionValue = encodeURI(data[templateOpts.field]||'');
			} catch (e) { 
				console.error(e), 
				substitutionValue = ''; 
			}
		} else {
			console.error(data); throw new Error('bad substitution: Unknown template type (eg, "text_type":"span" in the template json).');
		}
		
		if(substitutionValue === undefined) { console.error(data); throw new Error('bad substitution: No value produced.'); }
		var templateBit = template.slice(previousSubEnd, subStart) + substitutionValue;
		previousSubEnd = subEnd + 1;
		return templateBit;
	});
	templateBits.push(template.slice(previousSubEnd));
	
	return templateBits.join('');
}

function renderFromTemplate(target_id, data) {
	var target = document.getElementById(target_id);
	if(data) {
		if(!data.forEach) { data = [data]; }
		target.innerHTML = data.map(sub.bind(0,target_id+'-template')).join('');
	}
	return target;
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
}