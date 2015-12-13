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



Promise.all([
	getJsonPromise('/api/nearby-rentals.json'),
	new Promise(window.addEventListener.bind(window, ('CEGoogleMapReady')))
]).then(function(args) {
	var nearbyRentals = args[0];
	nearbyRentals.forEach(function(rental) {
		var marker = new google.maps.Marker({ //Airbnb probably uses google.maps.OverlayView
			position: { 
				lat: +pageArgs.lat + rental.pos.lat,
				lng: +pageArgs.lng + rental.pos.lng,
			},
			map: googleMap,
			title: '«description here»',
			icon: 'images/test-custom-pin.png',
		});
	});
});



window.addEventListener('DOMContentLoaded', function() {
	document.getElementById('header-search').textContent = pageArgs.location;
});