/* eslint-env browser */
/* global Promise, eventPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl, getJsonPromise, ceResizeImageForUpload, google, getPlaceComponent */
"use strict";

DOMContentLoadedPromise.then(function() {
	var streetAddressAutocomplete = new google.maps.places.Autocomplete(
		document.getElementById('street-address-search'), 
		{ types: ['address'] }
	);
	
	//streetAddressAutocomplete.addListener('place_changed', storeNewPlaceData);
	
	document.getElementById('create').addEventListener('click', function() {
		var data = {};
		
		data.type_of_rental = (document.querySelector('input[name="property-type"]:checked')||{}).value;
		if(!data.type_of_rental) { throw new Error('no property selected'); }
		
		data.type_of_space = (document.querySelector('input[name="space-type"]:checked')||{}).value;
		if(!data.type_of_space) { throw new Error('no space selected'); }
		
		data.monthly_rent = document.getElementById('rent').value;
		if(!data.monthly_rent) { throw new Error('no rent given'); }
		
		var gettingLocationData = new Promise(function(resolve, reject) {
			var placeAddress = streetAddressAutocomplete.getPlace();
			if(!placeAddress) { return reject(new Error('no address searched')); }
			
			var c;
			c = document.getElementById('street-address-search').value;
			if(c) { data.address = c; }
			
			data.location = {
				x: placeAddress.geometry.location.lat(), 
				y: placeAddress.geometry.location.lng(),
			};
			
			c = (getPlaceComponent(placeAddress, 'administrative_area_level_1')||{}).short_name;
			if(c) { data.province = c; }
			
			c = (getPlaceComponent(placeAddress, 'locality')||{}).short_name;
			if(c) { 
				data.city = c;
				data.listing_title = data.type_of_rental.slice(0,1).toLocaleUpperCase() + data.type_of_rental.slice(1) + ' in ' + data.city;
			}
			
			c = (getPlaceComponent(placeAddress, 'postal_code')||{}).long_name;
			if(c) { data.postal_code = c; }
			
			resolve();
		});
		
		var gettingImageUrl = new Promise(function loadImage(resolve, reject) {
			var image = document.getElementById('image').files[0];
			if(!image) { return reject(new Error('no image selected')); }
			var reader = new FileReader();
			reader.addEventListener('load', function() {
				var image = document.createElement('img');
				image.addEventListener('load', resolve.bind(0, image));
				image.src = reader.result;
			});
			reader.readAsDataURL(image);
		})
		.then(ceResizeImageForUpload)
		.then(function(dataUrl) { data.image = dataUrl; });
		
		Promise.all([
			gettingLocationData,
			gettingImageUrl,
		])
		.then(function() {
			return getJsonPromise('post', '/api/0.1/createListing', data);
		})
		.then(function(response) {
			if(!response.id) { throw new Error('Place could not be created.'); }
			document.location.href = '/edit-property?id=' + response.id;
		});
		
	});
});

window.addEventListener('error', function(error) {
	alert(error.message); 
});