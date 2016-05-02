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


//Load server-stored values.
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
			input.value = listingData[key];
			input.setAttribute('status', 'saved');
			
			//input.setAttribute('null-record', listingData[key] === null); //This lets us hide CSS if the view is 'read'.
		});
		
		store.set('property/'+currentPlaceId()+'/field/owner_account_id', listingData['owner_account_id']);
		
		document.dispatchEvent(new Event('ceCreatedListing'));
	});
}



//Set up the date picker.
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
	var baseURL = document.location.href.match(/.*?\?/).shift().slice(0,-1);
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
	var autocomplete = new google.maps.places.Autocomplete(streetAddressSearchInput, { types: ['address'] });
	autocomplete.addListener('place_changed', storeNewPlaceData);
	function storeNewPlaceData() {
		var placeAddress = autocomplete.getPlace();
		var placeFeedback = document.getElementById('street-address-feedback');
		
		if(!placeAddress.types) {
			store.set('property/'+currentPlaceId()+'/address', '');
			store.set('property/'+currentPlaceId()+'/position', '');
			placeFeedback.setAttribute('error', '');
			placeFeedback.innerHTML = 'Unknown address.';
			throw new Error('unknown place'); //TODO: Add fallback for manual entry.
		}
		
		if(0 > placeAddress.types[0].indexOf('street_address')) {
			store.set('property/'+currentPlaceId()+'/address', '');
			store.set('property/'+currentPlaceId()+'/position', '');
			placeFeedback.setAttribute('error', '');
			placeFeedback.innerHTML = 'The address does not seem to be a specific property.';
			throw new Error('bad place type');
		}
		
		var comp = getPlaceComponent.bind(0, placeAddress);
		store.set('property/'+currentPlaceId()+'/address', {
			street_number: comp('street_number').long_name,
			street_name: comp('route').short_name,
			city: comp('locality').long_name,
			province: comp('administrative_area_level_1').short_name,
			country: comp('country').long_name,
			postal_code: comp('postal_code').long_name,
			string: streetAddressSearchInput.value,
		});
		store.set('property/'+currentPlaceId()+'/position', placeAddress.geometry.location.toJSON());
		
		placeFeedback.removeAttribute('error');
		
		checkShouldCreateProperty();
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
		document.querySelectorAll('input[field], textarea[field], select[field]'),
		function(input) {
			if(input.getAttribute('key') !== null) { return; } //Required inputs are handled by a separate mechanism.
			
			input.addEventListener('change', saveDirectField.bind(0, input, false));
			document.addEventListener('listingCreated', saveDirectField.bind(0, input, true));
		}
	);
	
	//Takes an input element[, a flag to only save if the value is unsaved[, and a function to get the value of the element]] 
	function saveDirectField(input, onlyIfUnsaved, value) {
		value = value === undefined ? input.value : value;
		store.set('property/'+currentPlaceId()+'/field/'+input.getAttribute('field'), value);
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
				value: (+value) || value, //converts "10" to 10 but "10a" to "10a", which is different than parseFloat.
				id: currentPlaceId(),
			}).then(function() {
				if(statusVersion === +input.getAttribute('status-version')) {
					input.setAttribute('status', 'saved'); 
				}
			});
		}
	}
	
	[].forEach.call(document.querySelectorAll('[field="near"] input'), function(input, index, checkboxes) {
		input.addEventListener('change', function saveNearOptions(event) {
			saveDirectField(
				document.querySelector('[field="near"]'), 
				false, 
				[].filter.call(checkboxes, function(c) { return c.checked; }).map(function(c) { return c.value; })
			);
		});
	});
	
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
});



//Search a place's address_components for a matching primary type, and return the address_component.
function getPlaceComponent(googlePlace, type) {
	return googlePlace.address_components.filter(function(addr_obj) { return addr_obj.types[0] === type; }).pop(); 
}