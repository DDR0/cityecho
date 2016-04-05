/* eslint-env browser */
/* global Promise, google, Pikaday, eventPromise, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedInAs, store, parseQueryUrl, getJsonPromise */
"use strict";

var togglePanelDeadZone = 20; //px. When you click the more… button on an expanding box, you should get at least one new line of results. Revealing the rest of the last line isn't useful.

Promise.all([
	DOMContentLoadedPromise,
	getJsonPromise('get', '/api/0.1/getListingById?id=' + 'w66tqj-6jkz38-5lsoiu') //temporary value
])
.then(function(promised) {
	var listing = promised[1];
	return getJsonPromise('get', '/api/0.1/getAccountById?id=' + listing.owner_account_id)
	.catch(function() {
		console.error('Could not load account; recovering with demo data.');
		return {
			id: listing.owner_account_id,
			profile_picture: 'r09htd0gnk6ornfhpf',
		};
	})
	.then(function(account) {
		return [listing, account];
	});
})
.then(function(promised) {
	var listing = promised[0];
	var account = promised[1];
	
	console.log(listing, account);
});



DOMContentLoadedPromise.then(function() {
	var expandingPanes = document.querySelectorAll('.property-attribute-pane>*:last-child');
	[].forEach.call(expandingPanes, function setUpHeightToggle(expandingPane, num) {
		window.addEventListener('resize', function recheckScrollHeight() {
			window.removeEventListener('resize', recheckScrollHeight);
			setUpHeightToggle(expandingPane, num);
		});
		
		console.log('num', num);
		
		var actualExpandyBit = expandingPane.children[0];
		
		var canBeExpanded;
		expandingPane.removeAttribute('content-fits');
		if(expandingPane.hasAttribute('expanded')) {
			expandingPane.removeAttribute('expanded');
			canBeExpanded = actualExpandyBit.clientHeight < actualExpandyBit.scrollHeight - togglePanelDeadZone;
			expandingPane.setAttribute('expanded', '');
		} else {
			canBeExpanded = actualExpandyBit.clientHeight < actualExpandyBit.scrollHeight - togglePanelDeadZone;
		}
		
		if(!canBeExpanded) {
			expandingPane.removeAttribute('expanded');
			expandingPane.setAttribute('content-fits', '');
			return;
		}
		
		if(expandingPane.hasAttribute('expanded')) {
			actualExpandyBit.style.height = actualExpandyBit.scrollHeight + 'px';
		}
		
		expandingPane.addEventListener('click', toggleHeight);
		window.addEventListener('resize', function resetHeightToggle() {
			window.removeEventListener('resize', resetHeightToggle);
			expandingPane.removeEventListener('click', toggleHeight);
		});
		
		function toggleHeight(event) {
			//Abort if click event is not on the bar where the more/less content-after is.
			//We can't compare event.screenY and expandingPane.getClientRects()[0].bottom because - although they are the right measurements - one seems to be in display pixels while one is in CSS pixels.
			var mouseOffsetFromBottom = event.pageY - (expandingPane.offsetTop + expandingPane.offsetHeight);
			if(mouseOffsetFromBottom < -22) return;
			
			if (!expandingPane.hasAttribute('expanded')) {
				actualExpandyBit.style.height = actualExpandyBit.scrollHeight + 'px';
				expandingPane.setAttribute('expanded', '');
			} else {
				expandingPane.removeAttribute('expanded');
				actualExpandyBit.style.height = '';
			}
			
			event.stopPropagation();
			event.preventDefault();
		}
	});
});


var googleMap;
GoogleMapLoadedPromise.then(function() {
	//Use the native grab cursor if available.
	var nativeGrab = function() {
		var a = document.createElement('a');
		a.style.cursor = 'grabbing';
		return a.style.cursor === 'grabbing';
	}();
	
	googleMap = new google.maps.Map(document.getElementById('area-map'), {
		center: { lat:43.6532, lng:-79.3832 },
		zoom: 14,
		draggableCursor: nativeGrab?'grab':undefined, //The default cursor is really tiny here.
		draggingCursor: nativeGrab?'grabbing':undefined,
		scrollwheel: false,
	});
	
	document.dispatchEvent(new Event('googleMapsStarted'));
});