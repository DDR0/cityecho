/* eslint-env browser */
/* global Promise, google, Pikaday, eventPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl, getJsonPromise */
"use strict";

//Set up the date picker.
DOMContentLoadedPromise.then(function() {
	var dateInputs = document.querySelectorAll('input[type=pikadate]');
	[].forEach.call(dateInputs, function(dateInput) {
		dateInput.pikaday = new Pikaday({ 
			field: dateInput, 
			minDate: new Date(), 
			numberOfMonths: 2, //TODO: Make this always fit to window.
		});
	});
	
	
	
	var streetAddressSearchInput = document.getElementById('street-address-search');
	var autocomplete = new google.maps.places.Autocomplete(streetAddressSearchInput, { types: ['address'] });
	autocomplete.addListener('place_changed', storeNewPlaceData);
	function storeNewPlaceData() {
		var placeAddress = autocomplete.getPlace();
		var placeFeedback = document.getElementById('street-address-feedback');
		
		if(!placeAddress.types) {
			store.set('new/property/address', '');
			store.set('new/property/position', '');
			placeFeedback.setAttribute('error', '');
			placeFeedback.innerHTML = 'Unknown address.';
			throw new Error('unknown place'); //TODO: Add fallback for manual entry.
		}
		
		if(0 > placeAddress.types[0].indexOf('street_address')) {
			store.set('new/property/address', '');
			store.set('new/property/position', '');
			placeFeedback.setAttribute('error', '');
			placeFeedback.innerHTML = 'The address does not seem to be a specific property.';
			throw new Error('bad place type');
		}
		
		var comp = getPlaceComponent.bind(0, placeAddress);
		store.set('new/property/address', {
			street_number: comp('street_number').long_name,
			street_name: comp('route').short_name,
			city: comp('locality').long_name,
			province: comp('administrative_area_level_1').short_name,
			country: comp('country').long_name,
			postal_code: comp('postal_code').long_name,
			string: streetAddressSearchInput.value,
		});
		store.set('new/property/position', placeAddress.geometry.location.toJSON());
		
		placeFeedback.removeAttribute('error');
		
		checkKeyInputsFilled();
	}
	
	
	
	//var createButton = document.getElementById('save-listing').addEventListener('click', function() {
	//	fetch('/api/0.1/createListing', { 
	//		method:'POST', 
	//		credentials:'same-origin',
	//		body: JSON.stringify({
	//			'listing_title': document.querySelector('[field="listing_title"]').value, 
	//			'monthly_rent': document.querySelector('[field="rent"]').value,
	//			'lat': store.get('new/property/position').lat,
	//			'lng': store.get('new/property/position').lng,
	//			'type_of_rental': document.querySelector('[field="type_of_rental"]').value,
	//		}),
	//	});
	//});
	
	
	var requiredSimpleInputs = [];
	[].forEach.call(
		document.querySelectorAll('[key]'),
		function(input) {
			input.addEventListener('change', function() { 
				store.set('new/property/by-field/'+input.getAttribute('field'), input.value); 
				checkKeyInputsFilled();
			});
			requiredSimpleInputs.push(input);
		}
	);
	function checkKeyInputsFilled() {
		var simpleInputsFilled = requiredSimpleInputs.reduce(function(a,b) { return a && !!b.value; }, true);
		var postPosition = simpleInputsFilled && store.get('new/property/position');
		console.log('checking inputs', postPosition, requiredSimpleInputs);
		if(postPosition) {
			getJsonPromise('post', '/api/0.1/createListing', { 
				'listing_title': document.querySelector('[field="listing_title"]').value, 
				'monthly_rent': document.querySelector('[field="rent"]').value,
				'lat': store.get('new/property/position').lat,
				'lng': store.get('new/property/position').lng,
				'type_of_rental': document.querySelector('[field="type_of_rental"]').value,
			})
			.then(function(r) {
				if(r.success) {
					store.set('new/property/id', r.id);
				} else {
					console.log('something went wrong with creating the property');
				}
			});
		}
	}

	//autocomplete, save the forms
	//Each form has 4 status states: untouched, unsaved, pending, and saved.
	[].forEach.call(
		document.querySelectorAll('input[field], textarea[field], select[field]'),
		function(input) {
			if(input.getAttribute('category') !== 'listing') { throw new Error('On the listing creation page, all inputs must save to listing. ' + input.getAttribute('field')); } //Redundant, but seems like we might generalize some day and need the category.
			
			if(input.getAttribute('key') !== null) { return; } //Required inputs are handled by a separate mechanism.
			
			input.addEventListener('change', function saveDirectField() {
				store.set('new/property/by-field/'+input.getAttribute('field'), input.value);
				var propertyId = store.get('new/property/id');
				if(!propertyId) {
					input.setAttribute('status', 'unsaved');
				} else {
					getJsonPromise('post', '/api/0.1/setSingleValue?category=listing'+
						'&field='+input.getAttribute('field')+
						'&value='+encodeURIComponent(input.value)+
						'&id='+encodeURIComponent(propertyId)
					);
				}
			});
		}
	);
});



//Search a place's address_components for a matching primary type, and return the address_component.
function getPlaceComponent(googlePlace, type) {
	return googlePlace.address_components.filter(function(addr_obj) { return addr_obj.types[0] === type; }).pop(); 
}