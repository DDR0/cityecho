/* jshint globalstrict:true, browser:true, devel:true */
/* global Promise, google*/
"use strict";

function getJsonPromise(url) {
	return new Promise(function(resolve, reject) {
		var request = new XMLHttpRequest();
		request.open('GET', url, true); //could be cached?
		request.onreadystatechange = function(e) {
			if(request.readyState != 4) { return; }
			
			if(request.status !== 200) { 
				reject('http'); 
			} else {
				var data;
				try { data = JSON.parse(request.responseText); }
				catch(err) {
					console.error('invalid json', data);
					reject('json');
				}
				resolve(data);
			}
		};
		request.send();
	});
}

function sub(template_id, data) {
	var template = document.getElementById(template_id).textContent;
	var output = '';
	var escape_helper = document.createElement('span');
	
	//Record the first and last character positions of each substitution in the template.
	var substitutionStarts = []; //A substitution here, being the #{foo} part of a template.
	for (var i = 0; i < template.length; i++) {
		if(template[i] === '#' && template[i+1] === '{') { substitutionStarts.push(i); }
	}
	
	var substitutionEnds = substitutionStarts.map(function(subStart, subIndex) {
		var maxIndex = substitutionStarts[subIndex+1] || template.length;
		for(var subEnd = subStart; subEnd < maxIndex; subEnd++) {
			if(template[subEnd] === '}') { return subEnd; } 
		}
		throw new Error('Template parsing for '+template_id+' failed at character '+subStart+': ' + template.slice(subStart, subEnd));
	});
	
	//Perform the substitution.
	var previousSubEnd = 0;
	var templateBits = substitutionStarts.map(function(_,i) {
		var subStart = substitutionStarts[i];
		var subEnd = substitutionEnds[i];
		
		escape_helper.textContent = data[template.slice(subStart + 2, subEnd)];
		var substitutionValue = escape_helper.innerHTML;
		
		var templateBit = template.slice(previousSubEnd, subStart) + substitutionValue;
		previousSubEnd = subEnd + 1;
		return templateBit;
	});
	templateBits.push(template.slice(previousSubEnd));
	
	return templateBits.join('');
}

function renderFromTemplate(target_id, data) {
	if(!data.forEach) { data = [data]; }
	data.forEach(function(datum) {
		document.getElementById(target_id).innerHTML += sub(target_id+'-template', datum);
	});
}

function eventPromise(event) {
	return new Promise(window.addEventListener.bind(window, event));
}

//Start any 'load' event promises now; before anything's actually loaded. If the event does not fire; the promise will never suceed.
var DOMContentLoadedPromise = eventPromise('DOMContentLoaded');

DOMContentLoadedPromise
.then(function() {
	[].forEach.call(
		document.getElementsByClassName('expands'), 
		function(panel) {
			var toggle = panel.getElementsByTagName('div')[0];
			if(!toggle) { console.error('no handle', panel); return; }

			toggle.addEventListener('click', function() {
				if(panel.hasAttribute('reveal')) {
					panel.removeAttribute('reveal');
				} else {
					panel.setAttribute('reveal', '');
				}
			});
		}
	);
});

Promise.all([
	DOMContentLoadedPromise,
	getJsonPromise('/api/0.1/getUserByEmail?email=dylanlin2008@gmail.com')
	.then(function(user) { 
		renderFromTemplate('personal-info', user);
		return getJsonPromise('/api/0.1/getListingsByUser?account_id=' + encodeURIComponent(user.account_id)); 
	})
])
.then(function(args) {
	var rentalJson = args[1];

	if(rentalJson.length <= 3) {
		document.getElementById('property-listings').classList.remove('expands');
		document.getElementById('property-header-prompt').classList.add('hidden');
	}
	
	document.getElementById('property-header-count').textContent = ''+rentalJson.length+' Properties';
	renderFromTemplate('rental-listing-pane', rentalJson);

});