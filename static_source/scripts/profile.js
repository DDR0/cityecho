/* eslint-env browser */
/* global Promise, google, eventPromise, getJsonPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl, renderFromTemplate */
"use strict";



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



var listingsId = parseQueryUrl(location.href).id;
Promise
.all([
	DOMContentLoadedPromise,
	getJsonPromise('/api/0.1/getListingsByAccount?id=' + listingsId),
	getJsonPromise('/api/0.1/getListingsByAccount?id=test-test')
])
.then(function(promised) {
	store.set('listings/byId/'+listingsId, promised[1]);
	document.dispatchEvent(new Event('ceGeneralUpdate'));
});



document.addEventListener('ceGeneralUpdate', function() {
	var rentalJson = store.get('listings/byId/'+listingsId);
	
	var propertyList = document.getElementById('property-header-count');
	propertyList.textContent = 'Properties ('+rentalJson.length+')';
	
	var rentalPane = renderFromTemplate('rental-listing-pane', rentalJson);
	initializeTextareaHeightEvents(rentalPane);
	initializeSaveEvents(rentalPane);
});