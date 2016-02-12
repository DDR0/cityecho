/* eslint-env browser */
/* global Promise, google, Pikaday, eventPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl*/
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
	}
	
	
	
	var createButton = document.getElementById('save-listing').addEventListener('click', function() {
		fetch('/api/0.1/createListing', { 
			method:'POST', 
			credentials:'same-origin',
			body: JSON.stringify({
				'listing_title': document.querySelector('[field="listing_title"]').value, 
				'monthly_rent': document.querySelector('[field="rent"]').value,
				'lat': store.get('new/property/position').lat,
				'lng': store.get('new/property/position').lng,
				'type_of_rental': document.querySelector('[field="type_of_rental"]').value,
			}),
		});
	});
});


//Search a place's address_components for a matching primary type, and return the address_component.
function getPlaceComponent(googlePlace, type) {
	return googlePlace.address_components.filter(function(addr_obj) { return addr_obj.types[0] === type; }).pop(); 
}