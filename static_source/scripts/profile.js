/* jshint globalstrict:true, browser:true, devel:true */
/* global Promise, google, eventPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl*/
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


function initializeTextareaHeightEvents(target) {
	[].forEach.call(target.getElementsByTagName('textarea'), function(textarea) {
		var recalculateSize = function() {
			//Clear any element style. Set the height to that specified via CSS, about one line height. Measure the scroll area, which is minimum that of the height of the element.
			textarea.style.height = null;
			textarea.style.height = Math.ceil(textarea.scrollHeight+0.1)+'px'; //add .1 to compensate for wonky calculations at high zooms
		};
		recalculateSize();
		textarea.addEventListener('input', recalculateSize);
		window.addEventListener('resize', recalculateSize);
	});
}

function initializeSaveEvents(target) {
	[].forEach.call(target.querySelectorAll('input, textarea'), function(input) {
		//TODO: Buffer this so it doesn't fire every character changed.
		//Is '?nocache='+Math.random().toString().slice(8)+ needed?
		input.addEventListener('input', function() {
			console.log(input, input.value);
			getJsonPromise('/api/0.1/setSingleValue'+
				'?category='+input.getAttribute('category')+
				'&field='+input.getAttribute('field')+
				'&value='+encodeURIComponent(input.value)+
				'&id='+encodeURIComponent(input.getAttribute('id'))
			);
		});
	});
}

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

Promise
.all([
	DOMContentLoadedPromise,
	getJsonPromise('/api/0.1/getAccountByEmail?email=dylanlin2008@gmail.com')
	.then(function(user) { 
		//var personalDetails = renderFromTemplate('personal-info', user);
		//initializeSaveEvents(personalDetails);
		return getJsonPromise('/api/0.1/getListingsByAccount?id=' + parseQueryUrl(location.href).id)
			.then(function(rentalJson) {
				return {
					id: user.id,
					json: rentalJson,
				};
			}); 
	})
])
.then(function(args) {
	var rentalData = args[1];
	store.set('listings/byId/'+parseQueryUrl(location.href).id, rentalData.json);
	document.dispatchEvent(new Event('ceGeneralUpdate'));
});

document.addEventListener('ceGeneralUpdate', function() {
	var rentalJson = store.get('listings/byId/'+parseQueryUrl(location.href).id);
	
	if(rentalJson.length <= 3) {
		document.getElementById('property-listings').classList.remove('expands');
		document.getElementById('property-header-prompt').classList.add('hidden');
	}
	
	var propertyList = document.getElementById('property-header-count');
	propertyList.textContent = ''+rentalJson.length+' Properties';
	
	var rentalPane = renderFromTemplate('rental-listing-pane', rentalJson);
	initializeTextareaHeightEvents(rentalPane);
	initializeSaveEvents(rentalPane);
});