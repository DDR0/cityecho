/* jshint globalstrict:true, devel:true */
/* global Promise, google*/
"use strict";

//Map of url parameters such that ?a=b -> {a:b}.
var pageArgs = function() {
	var url = window.location.toString();
	var paramsMap = Object.create(null);
	var params = url
		.slice(url.indexOf('?')+1)
		.split('&')
		.map(function(paramStr) { return paramStr.split('='); })
		.forEach(function(param) { 
			paramsMap[param[0]] = decodeURIComponent(param[1]); 
		});
	return paramsMap;
}();

pageArgs.lat = pageArgs.lat || 49.2827; //default to vancouver
pageArgs.lng = pageArgs.lng || -123.1207;



var googleMap;
var initGoogleMap = function() {
	//Use the native grab cursor if available.
	var nativeGrab = function() {
		var a = document.createElement('a');
		a.style.cursor = 'grabbing';
		return a.style.cursor === 'grabbing';
	}();
	
	googleMap = new google.maps.Map(document.getElementById('google-map'), {
		center: { lat:+pageArgs.lat, lng:+pageArgs.lng },
		zoom: 15,
		draggableCursor: nativeGrab?'grab':undefined, //The default cursor is really tiny here.
		draggingCursor: nativeGrab?'grabbing':undefined,
	});
	
	var event = document.createEvent('Event');
	event.initEvent('CEGoogleMapReady', true, true);
	window.dispatchEvent(event);
};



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


var mapMarkers = [];
Promise.all([
	getJsonPromise('/api/0.1/open_listings'),
	new Promise(window.addEventListener.bind(window, ('CEGoogleMapReady')))
]).then(function(args) {
	var nearbyRentals = args[0];
	nearbyRentals.forEach(function(rental) {
		var marker = new google.maps.Marker({ //Airbnb probably uses google.maps.OverlayView
			position: { 
				lat: +rental.lat,
				lng: +rental.lng,
			},
			map: null, //assigned later, by filterMapMarkers
			title: rental.title,
			icon: 'images/test-custom-pin.png',
			ceMarkerData: rental,
		});
		mapMarkers.push(marker);
	});
	filterMapMarkers();
});

//Update map markers based on filter preferences.
function filterMapMarkers() {
	var min_value = document.querySelector('#filter_min_price').value;
	
	mapMarkers.forEach(function(marker) {
		var desiredMap = marker.ceMarkerData.monthly_rent > +min_value ? googleMap : null;
		if(marker.map != desiredMap) {
			marker.setMap(desiredMap);
		}
	});
	console.log(mapMarkers.map(function(marker) { return marker.map; }));
}


window.addEventListener('DOMContentLoaded', function() {
	document.getElementById('header-search').textContent = pageArgs.location;
	
	function update_display_min_price($) { 
		document.querySelector('#display_min_price').textContent = '$'+$+'.00';
		filterMapMarkers();
	}
	update_display_min_price(document.querySelector('#filter_min_price').value);
	document.querySelector('#filter_min_price').addEventListener('input', function(e) {
		update_display_min_price(e.target.value);
	});
});