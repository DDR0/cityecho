/* jshint globalstrict:true, devel:true */

"use strict";
window.addEventListener('DOMContentLoaded', function() {
	Array.prototype.slice.call(
		document.getElementsByClassName('main-fill-in-location')
	).forEach(function(button) { 
		button.addEventListener('click', function() { 
			navigator.geolocation.getCurrentPosition(function(pos) {
				document.getElementById('main-search-location')
					.value = 'lat '+Math.round(pos.coords.latitude)+'° long ' + Math.round(pos.coords.longitude)+'°';
			});
		});
	});
	
	var mainSearchTrigger = document.getElementById('main-search-trigger');
	mainSearchTrigger.addEventListener('click', loadSearchResults);
	mainSearchTrigger.addEventListener('keydown', loadSearchResults);
	var loadSearchResultsTriggered = false;
	function loadSearchResults(e) {
		if(loadSearchResultsTriggered) { return; } 
		if((event.keyCode || event.which) === 9) { return; } //9 = key code for tab or mouse button 9.
		e.preventDefault();
		loadSearchResultsTriggered = true;
		document.location = '/buyers-search.html'; //As opposed to '/owners-search.html'.
	}
	
	// 
	// window.fetch && fetch('https://freegeoip.net/json/', { mode:'cors' })
	// 	.then(function(resp) { return resp.json(); })
	// 	
	
});

//This fetch is rate-limited to 10k/hr.
//The code is highly experimental, and won't work in IE. Fails silently.
if(window.Promise && window.fetch) {
	Promise.all([
		fetch('https://freegeoip.net/json/', { mode:'cors' })
			.then(function(resp) { return resp.json(); }),
		window.addEventListener.bind(window, 'DOMContentLoaded'),
	]).then(function(args) { 
		var location = args[0]; 
		document.getElementById('main-search-location').placeholder = location.city + ', ' + location.region_code;
	});
}