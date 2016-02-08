/* jshint globalstrict:true, devel:true, browser:true */
/* global Promise */
"use strict";

var ceBestGeolocation = null;

window.addEventListener('DOMContentLoaded', function() {
	Array.prototype.slice.call(
		document.getElementsByClassName('main-fill-in-location')
	).forEach(function(button) { 
		button.addEventListener('click', function() { 
			navigator.geolocation.getCurrentPosition(function(pos) {
				document.getElementById('main-search-location')
					.value = 'lat '+Math.round(pos.coords.latitude)+'° long ' + Math.round(pos.coords.longitude)+'°';
				ceBestGeolocation = { lat:pos.coords.latitude, lng:pos.coords.longitude };
			});
		});
	});
	
	console.log('adding trigger');
	var mainSearchTrigger = document.getElementById('main-search-trigger');
	mainSearchTrigger.addEventListener('click', loadSearchResults);
	mainSearchTrigger.addEventListener('keydown', loadSearchResults);
	function loadSearchResults(event) {console.log('test');
		if((event.keyCode || event.which) === 9) { return; } //9 = key code for tab or mouse button 9.
		event.preventDefault();
			var searchLocation = document.getElementById('main-search-location');
			document.location = '/map-view.html?' +
				'location=' + encodeURIComponent(searchLocation.value || searchLocation.placeholder ) +
				(ceBestGeolocation ? '&lat='+ceBestGeolocation.lat+'&lng='+ceBestGeolocation.lng : '');
	}
	
});


//This fetch is rate-limited to 10k/hr.
//The code is relies on new features, and won't work in FF/IE. It currently fails silently.
if(window.fetch) {
	Promise.all([
		fetch('https://freegeoip.net/json/', { mode:'cors' })
			.then(function(resp) { return resp.json(); }),
		new Promise(window.addEventListener.bind(window, 'DOMContentLoaded')),
	]).then(function(args) { 
		if(ceBestGeolocation) { return; } //Don't override the more accurate browser geolocation if it has been set.
		var location = args[0];
		ceBestGeolocation = { lat:location.latitude, lng:location.longitude };
		document.getElementById('main-search-location').placeholder = location.city + ', ' + location.region_code;
	});
}
