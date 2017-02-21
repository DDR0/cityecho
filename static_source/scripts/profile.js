/* eslint-env browser */
/* global Promise, google, eventPromise, getJsonPromise, loggedInAs, store, parseQueryUrl, renderFromTemplate, Pikaday, getImageUrl*/
"use strict";


var updateHeaderTitle = function() {
	var myProfile = loggedInAs(parseQueryUrl(location.href).id);
	document.querySelector('#main-header-bar > .header-title')
		.innerHTML = '<input type="text" placeholder="Where do you want to live?" style="width:100%;">';
};
updateHeaderTitle();
document.addEventListener('ceGeneralUpdate', updateHeaderTitle);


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
		input.addEventListener('input', 
			input.hasAttribute('add-tenant')
				? function() {}
				: saveSimpleField
		);
	});
}


function saveSimpleField(event) {
	var input = event.target;
	getJsonPromise('post', '/api/0.1/setSingleValue'+
		'?category='+input.getAttribute('ce-category')+
		'&field='+input.getAttribute('ce-field')+
		'&value='+encodeURIComponent(input.value)+
		'&id='+encodeURIComponent(input.getAttribute('ce-id'))
	).then(function() {
		var listingPath = 'listings/id/'+input.getAttribute('ce-id');
		var listing = store.get(listingPath);
		listing[input.getAttribute('ce-field')] = input.value;
		store.set(listingPath, listing);
	});
}


function initializeRentalStatusButtons(target) {
	[].forEach.call(target.getElementsByTagName('button'), function(statusButton) {
		statusButton.addEventListener('click', function() {
			if(statusButton.hasAttribute('add-tenant')) {
				return sendRentopediaInvitationEmail(statusButton);
			}
			
			var dpRoot = document.createElement('div');
			dpRoot.setAttribute('class', 'status-calendar');
			
			//Set up elements for datepicker.
			var dpClose = document.createElement('div');
			dpClose.className = "status-calendar-close";
			document.body.appendChild(dpClose); //TO DO: Make this take up the full window, absolutely, and then make click close everything.
			
			var dpDelistButton = document.createElement('button');
			dpDelistButton.textContent = "Delist";
			dpDelistButton.className = "status-calendar-delist-button";
			
			var dpHeader = document.createElement('div');
			dpHeader.textContent = "This property will be available as of:";
			dpHeader.className = "status-calendar-header";
			dpHeader.appendChild(dpDelistButton);
			dpRoot.appendChild(dpHeader);
						
			var calendar = new Pikaday({
				numberOfMonths: 2,
				onSelect: function(date) {
					console.log(date, calendar.toString());
					setTimeout(function() {
						dpRoot.parentNode.removeChild(dpRoot);
						dpClose.parentNode.removeChild(dpClose);
					}, 100);
				}
			});
			dpRoot.appendChild(calendar.el);
			
			var buttonRect = statusButton.getBoundingClientRect();
			document.body.appendChild(dpRoot);
			var dpRect = dpRoot.getBoundingClientRect();
			var dpLeft = Math.max(0, Math.floor(Math.min(document.body.clientWidth - dpRect.width, buttonRect.left))) + document.body.scrollLeft; //keep calendars in window to avoid unneeded scrolling
			var dpTop = Math.max(0, Math.floor(Math.min(window.innerHeight - dpRect.height, buttonRect.bottom))) + document.body.scrollTop;
			dpRoot.setAttribute('style',
				 'left: '+dpLeft+'px; '
				+'top: '+dpTop+'px; '
			);
			
			dpClose.addEventListener('click', function() {
				dpRoot.parentNode.removeChild(dpRoot);
				dpClose.parentNode.removeChild(dpClose);
			});
		});
	});
}



function sendRentopediaInvitationEmail(input) {
	input.disabled = true;
	getJsonPromise('post', '/api/0.1/inviteTenantToPayForProperty', {
		tenantEmail: input.parentElement.querySelector('input[add-tenant]').value,
		propertyId: input.getAttribute('for-property'),
	})
	.then(function() {
		input.disabled = false;
	})
	.catch(function() {
		input.disabled = false;
	});
}



var accountId = parseQueryUrl().id;
getJsonPromise('get', '/api/0.1/getListingsByAccount?id=' + accountId)
.then(function(listings) {
	store.set('listings/by-owner/'+accountId, listings.map(function(l) { return l.id; }));
	listings.forEach(function(listing) { 
		store.set('listings/id/'+listing.id, listing); 
	});
	document.dispatchEvent(new Event('ceGeneralUpdate'));
});



(function() {
	var mainTabs = document.querySelectorAll('.main-tab');
	[].forEach.call(mainTabs, function(tab) {
		tab.addEventListener('click', function() {
			[].forEach.call(mainTabs, function(tab) {
				tab.removeAttribute('selected'); });
			tab.setAttribute('selected', '');
		});
	});
})();



document.addEventListener('ceGeneralUpdate', updatePropertyDisplay);
document.addEventListener('DOMContentLoaded', updatePropertyDisplay);
function updatePropertyDisplay() {
	var rentalIds = store.get('listings/by-owner/'+accountId);
	
	if(!rentalIds) { return; }
	
	var rentals = rentalIds
		.map(function(id) { return store.get('listings/id/'+id); })
		.filter(function(rentalData) {
			switch (document.querySelector('[name="property-filter"]:checked').value) {
				case 'all': return true;
				case 'available': return !!rentalData.available_not_taken;
				case 'rented': return !rentalData.available_not_taken;
				case 'unlisted': return !!rentalData.unlisted;
			}
		});
	
	rentals.forEach(function(rentalData) {
		var img_url = getImageUrl(rentalData.owner_account_id, rentalData.picture_id);
		rentalData.img_url = 'background-image: url(\'' + img_url + '\');';
		rentalData.status_description = rentalData.available_not_taken ? 'Available' : 'Rented';
	});
	
	var propertyList = document.getElementById('property-tab');
	propertyList.textContent = 'Properties ('+rentals.length+')';
	
	var rentalPane = renderFromTemplate({targetId: 'rental-listing-pane', templateId: 'rental-listing-pane-template-editable'}, rentals);
	initializeTextareaHeightEvents(rentalPane);
	initializeSaveEvents(rentalPane);
	initializeRentalStatusButtons(rentalPane);
}

[].forEach.call(document.querySelectorAll('[name="property-filter"]'), function(filter) {
	filter.addEventListener('change', updatePropertyDisplay);
});



document.addEventListener('ceGeneralUpdate', updatePersonalDisplay);
document.addEventListener('DOMContentLoaded', updatePersonalDisplay);
function updatePersonalDisplay() {
	var accountInfo = {
		name: store.get('my/login/name'),
		email: store.get('my/login/email'),
	};
	
	var rentalPane = renderFromTemplate({targetId:'personal-info', templateId:'personal-info-template'}, accountInfo);
	initializeTextareaHeightEvents(rentalPane);
	initializeSaveEvents(rentalPane);
}

document.querySelector('#verifyEmailButton').addEventListener('click', function() {
	getJsonPromise('get', '/api/0.1/verifyEmail')
	.then(function() { 
		document.querySelector('#sentEmailMessage').innerHTML = 'Verification email sent…'; 
	});
});