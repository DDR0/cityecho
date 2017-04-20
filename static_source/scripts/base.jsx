/* eslint-env browser */
/* global window, Promise, ga */

"use strict";

var ce = {
	flags: { //In general, avoid behaviour flags like this. It's for hacks around bugs, and they should be fixed instead of worked around.
		pageHandlesLogout: false, //Set to true to not reload the page on logout. Some pages, mostly the property search pane, have some bugs that crop up when you log out. React.js should help solve these, but the page will have to be ported over first.
	},
	auth: {
		detokenizeJwt: detokenizeJwt,
		refreshLogin: refreshLogin,
		loggedIn: loggedIn,
		loggedInAs: loggedInAs,
		// fetchNewAccount
		// fetchLogin
		// fetchLogout
	},
	base: {
		eventPromise: eventPromise,
		debounce: debounce,
		wait: wait,
		parseQueryUrl: parseQueryUrl,
		getJsonPromise: getJsonPromise,
		renderFromTemplate: renderFromTemplate,
		setInputValue: setInputValue,
		getInputValue: getInputValue,
		toggleNaturalHeight: toggleNaturalHeight,
		getImageUrl: getImageUrl,
		resizeImageForUpload: ceResizeImageForUpload,
		getPlaceComponent: getPlaceComponent,
		parseJsonOrElse: parseJsonOrElse,
		// stopEvent
		// addEventHandlersOn
		// modal
		// formatAsCurrency
		// mergeArrays(array 1, array 2[, property string]) => array with no duplicates of the property
		// updateMap(map 1, key, value) => map 1. Adds the key/value pair to map 1, in place, and returns map 1.
		// mergeMaps(map 1, map 2) => map 1. Adds all key/value pairs to map 1, in place, and returns map 1.
		// arrayToMap([map], key) => map. Converts an array of objects to a map of objects. For example, ce.base.arrayToMap([{id:1}, {id:2}], 'id') → { 1:{id:1}, 2:{id:2} }.
		// sortBy(property string) => sorting function for [].sort
		// sortDescBy(property string) => sorting function for [].sort
		// reactifySubstate(reactObj) => obj. //Returns a React state object that "just works", ie, you don't have to have a reference to this.setState. Child objects, but not grandchild objects, "just work" as well.
		// notify({ title:'a', text:'foo'[, icon:'/images/temp-icon-black.svg'[, timeout:2000]] }) => Promise(notification)
		// inRange(min, value, max) => true if value is between min and max.
		// constrain(min, value, max) => Clamped to between min and max, or the average of both if max is less than min.
	},
	store: {}, //This has some pretty henious lookup penalties, it seems - use a proper webStorage solution, probably with service workers.
	socket: window.io?window.io():null,
	
	// bound(object, function property string) => function bound to object
	
	//Debugging functions should be easily accessible.
	dump: dump,
	pdump: pdump,
	//developmentMode: True if not deployed on cityecho.ca.
};



//Google Analytics
(function() {
	if(!window.ga) { window.ga = console.error.bind(console, 'ga not loaded, tried to execute'); }
	ga('set', 'transport', 'beacon');
	ga('create', 'UA-84270087-1', 'auto');
	ga('send', 'pageview');

	if(window.performance) {
		var msSincePageLoad = Math.round(performance.now());
		ga('send', 'timing', { timingCategory:'page startup', timingVar:'ce js execution', timingValue:msSincePageLoad });
	}

	window.addEventListener('DOMContentLoaded', function() {
		var msSincePageLoad = Math.round(performance.now());
		ga('send', 'timing', { timingCategory:'page startup', timingVar:'dom content loaded', timingValue:msSincePageLoad });
	});
})();



//Return a promise wrapper around an event. This still has all the issues with the event model, in that if the event doesn't happen during the promise's lifetime, the promise will never resolve.
function eventPromise(event) {
	return new Promise(window.addEventListener.bind(window, event));
}
//Initialise loading event promises now, before anything else is loaded. If the event does not fire because it already occurred the promise will never activate.
var DOMContentLoadedPromise = ce.base.DOMContentLoadedPromise =
	eventPromise('DOMContentLoaded');
var DocumentLoadPromise = ce.base.DocumentLoadPromise =
	eventPromise('load');
var GoogleMapLoadedPromise = ce.base.GoogleMapLoadedPromise =
	new Promise(function(resolve) { window.initGoogleMap = resolve; });


DOMContentLoadedPromise.then(function() {
	document.body.setAttribute('logged-in', loggedIn());
});
document.addEventListener('ceGeneralUpdate', function() {
	DOMContentLoadedPromise.then(function() {
		document.body.setAttribute('logged-in', loggedIn());
	});
});


// Returns a function, that, as long as it continues to be invoked, will not
// be triggered. The function will be called after it stops being called for
// N milliseconds. If `immediate` is passed, trigger the function on the
// leading edge, instead of the trailing. (Modified; from underscore.js.)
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



function wait(ms) {
	return new Promise(function(resolve) {
		window.setTimeout(resolve, ms);
	});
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



var store = ce.store = (function() {
	var cache = {};
	document.addEventListener('ceGeneralUpdate', function() {
		cache = {};
	});
	
	var accessors = {
		get: function(path) { 
			return cache[path] || JSON.parse(localStorage[path]||'""'); 
		},
		set: function(path, value) {
			var cachedValue = cache[path];
			if(value === null || value === undefined) {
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
				.filter(typeof pathBit === 'object'
					? pathBit.test.bind(pathBit) //regex
					: function(path) { return path.slice(0,pathBit.length) === pathBit; } )
				.map(function(path) { return {'path':path, 'value':accessors.get(path)}; });
		},
		find: function(pathBit) {
			var found = {};
			Object.keys(localStorage)
				.filter(function(path) { return path.slice(0,pathBit.length) === pathBit; })
				.forEach(function(path) { found[path.split('/').pop()] = accessors.get(path); });
			return found;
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

function loggedIn() {
	return store.get('my/login/id') && 
		store.get('my/login/authedUntil') > Date.now();
}
function loggedInAs(userId) {
	return store.get('my/login/id') === userId && 
		store.get('my/login/authedUntil') > Date.now();
}



function getJsonPromise(verb, url, body) {
	var config = {
		method: verb, 
		credentials: 'same-origin',
	};
	if(body) { config.body = JSON.stringify(body); }
	
	var callerErrorChain = new Error('async stack');
	
	return fetch(url, config)
	.then(function(response) {
		if(response.status < 200 || response.status >= 300) {
			return response.json()
			.then(function(msgObj) {
				var responseError = new Error(msgObj.reason || response.status);
				responseError.status = response.status;
				responseError.stack += callerErrorChain.stack.slice(5);
				responseError.obj = msgObj;
				
				console.warn('error:', responseError.message, 'for', url, 'with', config); //The response error has almost no traceback information included in it, so we'll grab an error from earlier which has useful information. Throwing an error is async in chrome, so we'll report both errors together.
				throw responseError;
			});
		}
		return response.json();
	});
}



function renderFromTemplate(options, data) {
	//options: {obj template || string templateId[, string targetId || node target]}: target gets the rendered template as it's innerHTML.
	//data: The object containing the data to populate the template with.
	//The template is a node (a script tag with type text/template) containing a valid javascript object. JSON is acceptable, but not required.
	
	var target;
	if(options.target) {
		target = options.target;
	} else if(options.targetId) {
		target = document.getElementById(options.targetId);
	} else {
		target = document.createElement('div');
	}
	
	var template;
	if(options.template) {
		template = options.template;
	}
	else if(options.templateId) {
		try {
			if(options.templateId) {
				var templateNode = document.getElementById(options.templateId);
				if (!templateNode) throw new Error('template node #'+options.templateId+' not found');
				template = templateNode.compiledTemplate || (templateNode.compiledTemplate = eval('0,'+templateNode.textContent)); //Add the '0,' because the object is interpreted as block otherwise. We could use JSON.parse here, but JSON is significantly less pleasant than JS object literals to work with. (eg; no comments)
			} else {
				if (!options.template) throw new Error('template must be an element');
				template = options.template.compiledTemplate || (options.template.compiledTemplate = eval('0,'+options.template.textContent));
			}
		} catch(e) {
			console.error('Template JS Parse Error', e); //Firefox reports this error as coming from this file, line 4, no stack trace. This logging statement reports the correct stack of the error itself.
			throw e;
		}
	}
	else {
		throw new Error('no template or templateId specified');
	}
	
	target.innerHTML = '';
	
	if (!(data instanceof Array)) { data = [data]; }
	data.forEach(function(datum) { 
		if (!template.forEach) { template = [template]; }
		template.forEach(function(elementTemplate) {
			target.appendChild(renderElement(elementTemplate, datum, '#'+(options.templateId||'«DOM Object»')+'>'));
		});
	});	
	
	if(options.targetId) {
		return target;
	} else if(target.children.length === 0) {
		throw new Error('no_rendered_elements');
	}  else if(target.children.length === 1) {
		return target.children[0];
	} else {
		return target.children;
	}
	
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
				elem.setAttribute('ce-id', datum.id); //DDR 2016-04-11: Previously set 'id', but that led to errors if the field occurred more than once.
				elem.setAttribute('ce-category', templateObj.attrs[key].category); //DDR 2016-04-11: added ce- prefix, which totally blows saving out of the water.
				elem.setAttribute('ce-field', templateObj.attrs[key].field);
				elem.setAttribute(key,
					(templateObj.attrs[key].prefix||'') + //Prefix and postfix are mostly useful for hrefs.
					datum[templateObj.attrs[key].field] +
					(templateObj.attrs[key].postfix||'')
				);
			}
		});
		
		if(templateObj.text) {
			elem.appendChild(document.createTextNode(datum[templateObj.text.field]));
		}
		
		if (templateObj.field || templateObj.category) {
			if (!templateObj.field) throw new Error('Template missing "field" for element at '+path+'.');
			if (!templateObj.category) throw new Error('Template missing "category" for element at '+path+'.');
			if (templateObj.children) throw new Error('Template element can\'t reflect a data field and have children. '+path);
			
			elem.setAttribute('ce-id', datum.id);
			elem.setAttribute('ce-category', templateObj.category);
			elem.setAttribute('ce-field', templateObj.field);
			elem.textContent = datum[templateObj.field];
		} else if (templateObj.children instanceof Array) {
			templateObj.children.forEach(function(child) {
				elem.appendChild(renderElement(child, datum, path+'>'));
			});
		}
		
		//if (templateObj.attrs && templateObj.attrs.field === 'bedrooms') debugger;
		
		//Prepopulate inputs with their values.
		if((templateObj.attrs||{}).field) {
			if(templateObj.attrs.type === 'checkbox' && datum[templateObj.attrs.field] !== undefined) {
				elem.checked = !!datum[templateObj.attrs.field];
			} else if(datum[templateObj.attrs.field] !== undefined) {
				setInputValue(elem, datum[templateObj.attrs.field]);
			}
		}
		
		return elem;
	}
}



function setInputValue(input, value) {
	switch(true) {
		case !!input.pikaday: input.pikaday.setDate(value); break;
		case input.type === 'checkbox': input.checked = value; break;
		default: input.value = value;
	}
}
function getInputValue(input, value) {
	var inputVal = input.pikaday;
	if(inputVal === undefined) { inputVal = input.checked; }
	if(inputVal === undefined) { inputVal = input.value; }
	return inputVal;
}



//Refresh session every 24 hours to keep people authenticated. (The session can be refreshed at any time up to 48 hours after initiation.)
refreshLogin(), setInterval(refreshLogin, 15*60*1000); //15 minutes
function refreshLogin() {
	var authedUntil = store.get('my/login/authedUntil');
	if(authedUntil) {
		if(authedUntil - Date.now() <= 0) {
			store
				.set('my/login/id', '')
				.set('my/login/name', '')
				.set('my/login/authedUntil', '');
			document.dispatchEvent(new Event('ceGeneralUpdate'));
		} else if(authedUntil - Date.now() <= 1*24*60*60*1000) { //one day before retry, always false if not logged in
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
}


function dump(data) {
	console.info(data);
	return data;
}

function pdump(tag) { //promise dump - takes a string tag and returns a promise which will log and return whatever is passed to it.
	return function(data) {
		console.info(tag+':', data);
		return data;
	};
}



function toggleNaturalHeight(element) {
	function setAutoHeight() { //Set height to auto so as to handle browser window resize.
		if(element.hasAttribute('ce-natural-height')) {
			element.style.height = 'auto'; }
		element.removeEventListener('transitionend', setAutoHeight);
	}
	if(!element.hasAttribute('ce-natural-height')) {
		element.setAttribute('ce-natural-height', '');
		element.style.height = element.scrollHeight + 'px';
		element.addEventListener('transitionend', setAutoHeight);
	} else {
		element.style.height = element.scrollHeight + 'px';
		requestAnimationFrame(function() { //Not only can an element not transition from auto, it cannot transition from a static value on the same frame as it was auto.
			element.style.height = '';
			element.removeAttribute('ce-natural-height');
		});
	}
}



//Get the url of an image. Account_id is the original uploader of the image.
function getImageUrl(account_id, image_id) {
	if(!account_id || !image_id) { return '/images/no-image.min.svg'; }
	var baseUrl = -1 === location.href.indexOf('https://') ? '/images/image_cache/' : 'https://s3-us-west-2.amazonaws.com/cityecho-pictures/';
	var url = baseUrl + account_id + '/' + image_id + '.jpeg';
	return url;
}



function ceResizeImageForUpload(image) { //Converts an image to an uploadable data url. (This shrinks large images, and pads smaller ones.)
	var ctx = document.createElement('canvas').getContext('2d');
	
	var ratio = image.width / image.height;
	var portrait = ratio > 1;
	if(portrait) { ratio = image.height / image.width; }
	var maxRatio = 2.4;
	var min_result_dimension = 1024;
	var max_result_dimension = min_result_dimension * maxRatio; //widescreen
	var scale = min_result_dimension / (portrait ? image.height : image.width);
	var max_image_dimension = Math.max(image.height, image.width);
	//if(max_result_dimension < max_image_dimension*scale) { //Scale down the image further if it's too tall or narrow.
	//	scale = max_result_dimension / (max_image_dimension*scale); }
	var canvas_width = Math.round(image.width * scale);
	var canvas_height = Math.round(image.height * scale);
	var image_width = Math.round(image.width * Math.min(scale, 4/3)); //Allow an image to be expanded 25%; 50% is too fuzzy.
	var image_height = Math.round(image.height * Math.min(scale, 4/3));
	
	ctx.canvas.width = Math.min(canvas_width, max_result_dimension),
	ctx.canvas.height = Math.min(canvas_height, max_result_dimension);
	
	var image_offset_x = (ctx.canvas.width - image_width) / 2; //center the image if it overflows
	var image_offset_y = (ctx.canvas.height - image_height) / 2;
	
	//debugger;
	
	ctx.fillStyle = "#4b4b4b"; //grey padding for the background of a small image
	ctx.fillRect(0,0, ctx.canvas.width,ctx.canvas.height);
	
	ctx.drawImage(image, image_offset_x,image_offset_y, image_width,image_height); //Convert image from whatever it was to jpeg.
	var dataUrl = ctx.canvas.toDataURL('image/jpeg', 0.85); //This will get resampled on the server.
	
	return dataUrl;
}



//Search a place's address_components for a matching primary type, and return the address_component.
function getPlaceComponent(googlePlace, type) {
	return googlePlace.address_components.filter(function(addr_obj) { return addr_obj.types[0] === type; }).pop(); 
}



//A version of JSON.parse that won't throw errors, instead falling back to a default value.
// eg, one bad record should not hose the entire search pane.
function parseJsonOrElse(json, fallback) {
	if(!json) { return fallback; }
	
	var result = fallback;
	try { result = JSON.parse(json); } catch(e) { console.error(e, 'on', json); }
	if(result === null) { result = fallback; } //Null values should use the fallback value. null == undefined, right? Anyway, you can just specify null as the fallback if you're really expecting it.
	
	return result;
}


//All the functions in this file should be scoped so they're not in window. Only the below are, since the above may be referenced anywhere.
//The scoped version should be used for all new code.
(function() {
	//Check login status - if no longer logged in, log out. This should trigger before the page is set up, so we don't have to reload.
	store.get('my/login/authedUntil') - Date.now() < 0 && localStorage.clear();
	
	
	
	ce.base.stopEvent = function(event) {
		event.stopPropagation(),
		event.preventDefault();
	};


	
	//Internal, checks response HTTP status is OK and response is valid JSON.
	function checkResponse(response) {
		if(response.status < 200 || response.status >= 300) { 
			throw new Error(response.statusText); }
		return response.json();
	}
	
	ce.auth.storeLogin = storeLogin;
	function storeLogin(response) {
		if(response.success) {
			store
				.set('my/login/id', response.id)
				.set('my/login/name', response.name)
				.set('my/login/authedUntil', Date.now() + 2*24*60*60*1000) //two days
				.set('my/login/email', response.email);
			ce.socket && ce.socket.disconnect();
			ce.socket && ce.socket.connect({ 'forceNew':true });
			document.dispatchEvent(new Event('ceGeneralUpdate'));
		}
		return response;
	}
	
	function storeLogout(response) {
		localStorage.clear(); //get rid of potentially sensitive session data, takes with it the cache though. :(
		ce.socket && ce.socket.disconnect();
		ce.socket && ce.socket.connect({ 'forceNew':true });
		document.dispatchEvent(new Event('ceGeneralUpdate'));
		return response;
	}
	
	ce.auth.fetchNewAccount = function(email, password) {
		return fetch('/api/0.1/createAccount', {
			method: 'POST',
			credentials: 'same-origin', //Allow the sending/setting of cookies for this request. (Defaults to 'don't set anything'.)
			body: JSON.stringify({
				email: email,
				password: password,
			}),
		})
		.then(checkResponse)
		.then(storeLogin);
	};

	ce.auth.fetchLogin = function(email, password) {
		return fetch('/api/0.1/login', {
			method: 'POST',
			credentials: 'same-origin',
			body: JSON.stringify({
				email: email,
				password: password,
			}),
		})
		.then(checkResponse)
		.then(storeLogin);
	};

	ce.auth.fetchLogout = function() {
		return fetch('/api/0.1/logout', { method:'POST', credentials:'same-origin' })
		.then(checkResponse)
		.then(storeLogout);
	};



	//Returns an Array of elements listened to. Chainable.
	ce.base.addEventHandlersOn = function(selector, eventName, eventHandler) {
		[].forEach.call(document.querySelectorAll(selector), function(targetElement) {
			targetElement.addEventListener(eventName, eventHandler);
		});
		return ce.base.addEventHandlersOn;
	};
	
	
	
	//Deduplicate the object chain when binding a function. For example, callbackFn(foo.bar.baz.myFunction.bind(foo.bar.baz)) -> ce.bound(foo.bar.baz, 'myFunction').
	ce.bound = function(object, key) {
		return object[key].bind(object);
	};
	
	
	
	//cfg: {title:string, [text:string, ][body:renderFromTemplate child, ][submitButton:string]} -> promise -> dom element of modal to be selected upon
	ce.base.modal = function(cfg) {
		return new Promise(function(resolve, reject) {
			var modal = ce.base.renderFromTemplate({template: 
				[{
					type: 'div',
					attrs: { class:'ce-modal-click-away' },
					children: [{
						type: 'div',
						attrs: { class:'ce-modal' },
						children: [].concat(
							{ type: 'div', attrs: { class:'header' }, children: [
								{ type:'h2', category:'-', field:'title' },
								{ type:'span', attrs:{class:'spacer'} },
								{ type:'button', attrs:{class:'close-button'}, children:['⨯'] },
							] },
							cfg.text ? { type:'p', category:'-', field:'text', attrs:{class:'default-text'} } : [],
							cfg.body || [],
							{ type: 'div', children: [
								{ type:'button', attrs:{class:'submit-button'}, children:[cfg.submitButton||'OK'] },
							] }
						),
					}]
				}]
			}, cfg);
			
			modal.addEventListener('click', function() {
				modal.parentNode.removeChild(modal);
				reject('closed');
			});
			
			modal.querySelector('.ce-modal').addEventListener('click', function(event) {
				event.stopPropagation();
			});
			
			modal.querySelector('.close-button').addEventListener('click', function() {
				modal.parentNode.removeChild(modal);
				reject('closed');
			});
			
			modal.querySelector('.submit-button').addEventListener('click', function() {
				modal.parentNode.removeChild(modal);
				resolve(modal);
			});
			
			document.body.appendChild(modal);
		});
	};
	
	//Return a numeric object - eg, ce.base.formatAsCurrency('2499.99') → { dollars:'2,499', cents:'99', both: '2,499.99' }
	ce.base.formatAsCurrency = function(num) {
		if(typeof(num) !== 'string') { throw new Error('num must be a string to avoid floating-point percision errors'); }
		
		var components = num.split('.');
		if(components.length > 2) { throw new Error('num has too many decimals to format'); }
		var out = {
			cents: components[1]||'',
			dollars: components[0].split('').reverse().join('').match(/.{1,3}/g).map(function(str) { return str.split('').reverse().join(''); }).reverse().join(','),	
		};
		out.full = out.cents + '.' + out.dollar;
		return out;
	};
	
	ce.base.mergeArrays = (array1, array2, key) => 
		[array1].concat(array2).reduce(
			(a,b) => (1+a.find(key?a=>a[key]===b[key]:a=>a===b)) ? a : a.concat(b), //remove duplicates
		[]);
		
	ce.base.updateMap = (map, key, value) => (map[key] = value, map);
	
	ce.base.mergeMaps = (a,b) => (Object.keys(b).forEach(k => a[k] = b[k]), a);
	
	ce.base.arrayToMap = (array, key) => {
		var r={};
		array.forEach(a => r[a[key]] = a);
		return r;
	};
		
	ce.base.sortBy = key => (a,b)=>(a[key]>b[key])*2-1;
	ce.base.sortDescBy = key => (a,b)=>(a[key]<b[key])*2-1;
	
	//Define some getters and setters so we can just use a react state object like a normal object.
	//Works *one* child deep.
	ce.base.reactifyState = (reactObj) => {
		var isMap = val => val && typeof val === 'object' && !Array.isArray(val) && !val._isAMomentObject;
		var writableState = Object.create(null);
		
		Object.keys(reactObj.state).forEach(key => {
			var substateObj = !isMap(reactObj.state[key]) ? null : _reactifySubstate(reactObj, key, reactObj.state[key]);
			Object.defineProperty(writableState, key, {
				get: substateObj ? ()=>substateObj : ()=>reactObj.state[key],
				set: val => {
					if(substateObj) { 
						if(!isMap(val)) { throw new TypeError("reactified state subobjects can't be set to non-objects"); }
						substateObj = _reactifySubstate(reactObj, key, val); 
					}
					var newState = {};
					newState[key] = val;
					reactObj.setState(newState);
				},
			});
		});
		return Object.freeze(writableState);
	};
	var _reactifySubstate = (reactObj, stateName, substateObj) => {
		var writableSubstate = {}; //include prototype this time
		Object.keys(substateObj).forEach(key => {
			Object.defineProperty(writableSubstate, key, {
				enumerable: true,
				get: ()=>substateObj[key],
				set: val => {
					substateObj[key] = val;
					var newState = {};
					newState[stateName] = reactObj.state[stateName];
					reactObj.setState(newState);
				},
			});
		});
		return writableSubstate;
	};
	
	//notify({ title:'a', text:'foo'[, icon:'/images/temp-icon-black.svg'[, timeout:2000]] }) => Promise(notification)
	ce.base.notify = opts => {
		(window.Notification && Notification.requestPermission() || {then:()=>{}})
		.then(()=>{
			if(!opts.title) { throw new Error('notify needs title'); }
			
			var notification = new Notification(opts.title, {
				body: opts.text || opts.body,
				icon: opts.icon || '/images/temp-icon-black.svg',
			});
			setTimeout(ce.bound(notification, 'close'), opts.timeout || 2000);
			notification.addEventListener('click', evt=>evt.target.close());
			
			return notification;
		});
	};
	
	ce.base.inRange = (min, x, max) => x >= min && x <= max;
	ce.base.constrain = (min, x, max) => 
		min > max
		? (min + max) / 2
		: Math.min(max, Math.max(min, x));
})();


ce.developmentMode = !ce.base.inRange(0, location.href.indexOf('cityecho.ca'), 10);