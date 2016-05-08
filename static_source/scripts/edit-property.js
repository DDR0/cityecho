/* eslint-env browser */
/* global Promise, google, Pikaday, eventPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl, getJsonPromise */
"use strict";



var currentPlaceId = function() {
	return parseQueryUrl().id || 'new';
};



//Set header title.
DOMContentLoadedPromise.then(function() {
	var updateHeaderTitle = function() {
		var isOwned = store.get('property/'+currentPlaceId()+'/field/owner_account_id') === store.get('my/login/id');
		var titlebar = document.querySelector('#main-header-bar > .header-title');
		if(currentPlaceId() === 'new') {
			titlebar.textContent = 'Add New Place';
		} else if(isOwned) {
			titlebar.textContent = store.get('property/'+currentPlaceId()+'/field/listing_title');
		} else {
			titlebar.textContent = store.get('property/'+currentPlaceId()+'/field/listing_title');
		}
	};
	updateHeaderTitle();
	//document.addEventListener('ceCreatedListing', updateHeaderTitle);
	document.addEventListener('ceUpdateStore', function(e) {
		if(!/\/field\/listing_title/.test(e.path)) { return; }
		updateHeaderTitle();
	});
});



//Set image widget upload id.
//NOTE: Image widget does not support deferred creation. The listing must be created before photos are uploaded.
DOMContentLoadedPromise.then(function() {
	function setImageWidgetId() {
		[].forEach.call(document.querySelectorAll('.ce-photos'), function(widget) {
			widget.setAttribute('for-id', parseQueryUrl().id||'');
			widget.dispatchEvent(new Event('ceIdUpdate'));
		});
	}

	setImageWidgetId();
	document.addEventListener('ceGeneralUpdate', setImageWidgetId);
});


//Sync listing stage selection with other stages.
DOMContentLoadedPromise.then(function() {
	function activateStep(event) {
		var button = event.target;
		document.body.setAttribute('step', button.getAttribute('value'));
		document.getElementById('step-content').scrollTop = 0;
	}
	
	var stepButtons = document.querySelectorAll('input[name="step"]');
	[].forEach.call(stepButtons, function(button) {
		button.addEventListener('change', activateStep);
	});
	
	//Firefox saves form element values across page reloads. For example, if you had selected the Photos step and reloaded the page, the page would load with the Photos step selected but the actual step displayed would be Basics.
	activateStep({target: document.querySelector('input[name="step"]:checked')});
});


//Set up composite inputs before loading the server-stored values.
DOMContentLoadedPromise.then(function() {
	var checkboxListFields = ['near', 'showing_times', 'included_in_rent'];
	checkboxListFields.forEach(function(field) {
		Object.defineProperty(document.querySelector('[field="' + field + '"]'), 'value', {
			get: function() { 
				//This value is JSON because the server transforms actual objects into a Buffer.
				var checkboxList = this;
				return JSON.stringify(
					[].filter.call(
						checkboxList.querySelectorAll('input'), 
						function(checkbox) { return checkbox.checked; }
					).map(function(checkbox) { return checkbox.value; })
				); 
			},
			set: function(value) { 
				var near = [];
				var checkboxList = this;
				try { near = JSON.parse(value||'[]'); } catch(e) { console.error('Invalid JSON for near.'); }
				[].forEach.call(
					checkboxList.querySelectorAll('input'),
					function(checkbox) { checkbox.checked = near.indexOf(checkbox.value)+1; }
				);
			},
		});
	});
	
	Object.defineProperty(document.querySelector(['[field="address"]']), 'value', {
		get: function() {
			return this._value;
		},
		set: function(value) {
			this._value = value;
			document.getElementById('street-address-search').value = value;
		},
	});
});



//Set up the rest of the logic.
DOMContentLoadedPromise.then(function() {
	var dateInputs = document.querySelectorAll('input[type=pikadate]');
	[].forEach.call(dateInputs, function(dateInput) {
		dateInput.pikaday = new Pikaday({ 
			field: dateInput, 
			minDate: new Date(), 
			numberOfMonths: 2+(innerWidth>1175),
		});
	});
	
	
	var listingTitleInput = document.querySelector('[field="listing_title"]');
	listingTitleInput.addEventListener('keydown', requestAnimationFrame.bind(window, function() { //Wait one frame for the key input to actually propagate to the input.
		store.set('property/'+currentPlaceId()+'/field/listing_title', listingTitleInput.value);
		document.dispatchEvent(new Event('ceChangedPlaceName'));
	}));
		
	
	//Load URL-parameter values into inputs. (May be set by add-new-listing-1.html.)
	var params = parseQueryUrl();
	var fields = document.querySelectorAll("[populated-by]");
	[].forEach.call(fields, function(field) {
		var urlValue = params[field.getAttribute('populated-by')];
		if(!field.value && urlValue) { 
			field.value = urlValue;
			saveDirectField(field);
		}
	});
	
	//Clear any URL params, used to set some field values from a previous page. Keep ID if available, though.
	var baseURL = (document.location.href.match(/.*?\?/)||['']).shift().slice(0,-1);
	if(Object.keys(params).length) {
		history.replaceState({}, '', 
			baseURL + (params.id ? '?id='+params.id : '') ); 
	}
	
	//Load cached values.
	store.glob('property/'+currentPlaceId()+'/field/').forEach(function(entry) {
		var field = entry.path.split('/').pop(); //Take care, we can't do this to ids because they contain / characters.
		var input = document.querySelector('[field="'+field+'"]');
		if(input) { 
			input.value = entry.value; 
		} else {
			console.info('No input to populate with ' + field + '.');
		}
	});
	
	
	
	var streetAddressSearchInput = document.getElementById('street-address-search');
	var streetAddressAutocomplete = new google.maps.places.Autocomplete(streetAddressSearchInput, { types: ['address'] });
	streetAddressAutocomplete.addListener('place_changed', storeNewPlaceData);
	
	
	
	function storeNewPlaceData() {
		var placeAddress = streetAddressAutocomplete.getPlace();
		var placeFeedback = document.getElementById('street-address-feedback');
		
		var elem = document.querySelector('[field="address"]');
		elem.value = streetAddressSearchInput.value;
		elem.dispatchEvent(new Event('change'));
		
		elem = document.querySelector('[field="location"]');
		elem.value = {x: placeAddress.geometry.location.lat(), y: placeAddress.geometry.location.lng()};
		elem.dispatchEvent(new Event('change'));
		
		elem = document.querySelector('[field="province"]');
		elem.value = (getPlaceComponent(placeAddress, 'administrative_area_level_1') || {short_name:''}).short_name;
		elem.dispatchEvent(new Event('change'));
		
		elem = document.querySelector('[field="city"]');
		elem.value = (getPlaceComponent(placeAddress, 'locality') || {short_name:''}).short_name;
		elem.dispatchEvent(new Event('change'));
		
		elem = document.querySelector('[field="postal_code"]');
		elem.value = (getPlaceComponent(placeAddress, 'postal_code') || getPlaceComponent(placeAddress, 'postal_code_prefix') || {long_name:''}).long_name;
		elem.dispatchEvent(new Event('change'));
		
		console.log(streetAddressSearchInput, streetAddressAutocomplete, placeAddress);
	}
	
	
	
	var requiredSimpleInputs = [];
	[].forEach.call(
		document.querySelectorAll('[key]'),
		function(input) {
			input.addEventListener('change', saveDirectField.bind(0, input, false));
			input.addEventListener('change', checkShouldCreateProperty);
			requiredSimpleInputs.push(input);
		}
	);
	
	function checkShouldCreateProperty() {
		if(parseQueryUrl().id) { return; }
		
		var simpleInputsFilled = requiredSimpleInputs.reduce(function(a,b) { return a && !!b.value; }, true);
		if(simpleInputsFilled && store.get('property/new/position')) {
			getJsonPromise('post', '/api/0.1/createListing', { 
				'listing_title': document.querySelector('[field="listing_title"]').value, 
				'monthly_rent': document.querySelector('[field="monthly_rent"]').value,
				'lat': store.get('property/new/position').lat,
				'lng': store.get('property/new/position').lng,
				'type_of_rental': document.querySelector('[field="type_of_rental"]').value,
			})
			.catch(function(e) {
				console.log('something went wrong saving the new property');
				throw e;
			})
			.then(function(r) {
				transitionToEditModeFromCreateMode(r.id);
			});
		}
	}
	
	
	
	function transitionToEditModeFromCreateMode(newId) {
		console.log('your new id is', newId);
		
		//Good-bye, existing query parameters. Push the "new" page url.
		history.replaceState({}, 
			document.title.replace(/^^\ +?/, 'Edit'),
			location.href.split('?')[0] + '?id=' + newId);
		
		//Copy over all the data from the 'new' property to the newly-created property.
		var existingDataPrefix = 'property/new/';
		var existingData = store.glob(existingDataPrefix).forEach(function(entry) {
			store.set(
				entry.path.replace(existingDataPrefix, 'property/'+newId+'/'), 
				entry.value );
		});
		store.clear(existingDataPrefix);
		document.dispatchEvent(new Event('listingCreated'));
	}
	
	

	//autocomplete, save the forms
	//Each form has 4 status states: untouched (null), unsaved, pending, and saved.
	[].forEach.call(
		document.querySelectorAll('[category][field]'),
		function(input) {
			if(input.getAttribute('key') !== null) { return; } //Required inputs are handled by a separate mechanism.
			
			input.addEventListener('change', saveDirectField.bind(0, input, false));
			document.addEventListener('listingCreated', saveDirectField.bind(0, input, true));
		}
	);
	
	//Takes an input element[, a flag to only save if the value is unsaved[, and a function to get the value of the element]] 
	function saveDirectField(input, onlyIfUnsaved) {
		store.set('property/'+currentPlaceId()+'/field/'+input.getAttribute('field'), input.value);
		if(currentPlaceId() === 'new') {
			input.setAttribute('status', 'unsaved');
		} else {
			if(onlyIfUnsaved && input.getAttribute('status') !== 'unsaved') { return; }
			
			var statusVersion = 1 + +input.getAttribute('status-version'); //In the case of a double-submit, only mark the field as saved after the last submitted save request has returned.
			input.setAttribute('status-version', statusVersion);
			
			input.setAttribute('status', 'pending');
			getJsonPromise('post', '/api/0.1/setSingleValue', {
				category: 'listing',
				field: input.getAttribute('field'),
				value: input.type === 'checkbox' ? input.checked : (+input.value) || input.value, //converts "10" to 10 but "10a" to "10a", which is different than parseFloat.
				id: currentPlaceId(),
			}).then(function() {
				if(statusVersion === +input.getAttribute('status-version')) {
					input.setAttribute('status', 'saved'); 
				}
			});
		}
	}
	
	
	
	//Set up "next" buttons.
	function nextSection() {
		var activeRadioButton = document.querySelector('#step-bar input:checked');
		var nextRadioButton = activeRadioButton.parentElement.nextElementSibling.querySelector('input');
		
		//The next step's selector may be hidden out of view if we click the 'next' button.
		nextRadioButton.parentElement.scrollIntoViewIfNeeded ? 
			nextRadioButton.parentElement.scrollIntoViewIfNeeded(true) :
			nextRadioButton.parentElement.scrollIntoView(false);
		
		nextRadioButton.checked = true;
		nextRadioButton.dispatchEvent(new Event('change'));
	}
	[].forEach.call(
		document.querySelectorAll('button.next-step'),
		function(nextButton) { nextButton.addEventListener('click', nextSection); }
	);
	
	
	
	//Set up the 'remaining characters' counters.
	[].forEach.call(
		document.querySelectorAll('.max-chars-display'),
		function(counter) {
			var target = document.querySelector(counter.getAttribute('for'));
			function countChars() {
				var maxChars = parseInt(target.getAttribute('ce-max-chars'), 10);
				counter.textContent = '' + (maxChars - target.value.length) + ' characters left';
				if(target.value.length > maxChars) {
					counter.setAttribute('too-long', '');
				} else {
					counter.removeAttribute('too-long');
				}
			}
			countChars();
			target.addEventListener('input', countChars);
			target.addEventListener('change', countChars);
		}
	);
	
	
	
	//Suggest listing lease month min is never more than max.
	var ll_min = document.querySelector('[category="listing"][field="lease_length_months_min"]');
	var ll_max = document.querySelector('[category="listing"][field="lease_length_months_max"]');
	ll_min.addEventListener('change', function() {
		if(parseInt(ll_min.value) > parseInt(ll_max.value)) {
			var tmp = ll_max.value;
			ll_max.value = ll_min.value;
			ll_min.value = tmp;
		}
	});
	ll_max.addEventListener('change', function() {
		if(parseInt(ll_max.value) < parseInt(ll_min.value)) {
			var tmp = ll_min.value;
			ll_min.value = ll_max.value;
			ll_max.value = tmp;
		}
	});
	
	
	
	//Make the 'all inclusive' checkbox stay in sync with its sub-checkboxes.
	var included_in_rent_subfields = document.querySelectorAll('[field="included_in_rent"] input:not([value="all inclusive"])');
	var included_in_rent_all_inclusive = document.querySelector('[field="included_in_rent"] input[value="all inclusive"]');
	included_in_rent_all_inclusive.addEventListener('change', function(event) {
		[].forEach.call(included_in_rent_subfields, function(subfield) {
			subfield.checked = event.target.checked;
		});
	});
	[].forEach.call(included_in_rent_subfields, function(subfield, _, subfields) {
		subfield.addEventListener('change', function() {
			included_in_rent_all_inclusive.checked = [].reduce.call(subfields, function(a,b) {
				return a && b.checked;
			}, true);
		});
	});
});



//Search a place's address_components for a matching primary type, and return the address_component.
function getPlaceComponent(googlePlace, type) {
	return googlePlace.address_components.filter(function(addr_obj) { return addr_obj.types[0] === type; }).pop(); 
}



//Finally, now that all the logic is set up, load the server-stored values.
if(currentPlaceId() !== 'new') {
	Promise.all([
		DOMContentLoadedPromise,
		getJsonPromise('get', '/api/0.1/getListingById?id=' + currentPlaceId())
	])
	.then(function(values) {
		console.log(values[1]);
		var listingData = values[1];
		
		document.body.setAttribute('edit-mode', 
			loggedInAs(listingData.owner_account_id));
		
		Object.keys(listingData).forEach(function(key) {
			var input = document.querySelector('[field="'+key+'"]');
			if(!input) { return; }
			
			if(input.getAttribute('status') === 'unsaved' || input.getAttribute('status') === 'pending') { return; }
			
			store.set('property/'+currentPlaceId()+'/field/'+key, listingData[key]);
			if(input.type === 'checkbox') {
				input.checked = !!listingData[key];
			} else {
				input.value = listingData[key];
			}
			input.setAttribute('status', 'saved');
			
			//input.setAttribute('null-record', listingData[key] === null); //This lets us hide CSS if the view is 'read'.
		});
		
		store.set('property/'+currentPlaceId()+'/field/owner_account_id', listingData['owner_account_id']);
		
		document.dispatchEvent(new Event('ceCreatedListing'));
	});
}