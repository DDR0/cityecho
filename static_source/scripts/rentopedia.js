/* eslint-env browser */
/* global ce, Promise, google, moment, debounce, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, store, renderFromTemplate, parseQueryUrl, getJsonPromise, toggleNaturalHeight, Pikaday, parseJsonOrElse, getImageUrl, userPosition:true */
"use strict";

var nearbyProperties = []; //Eventually populated with the properties known to us, in a ~1km radius.
var searchCenter = null;
var minNearbyRent = 0;
var maxNearbyRent = 2000;

var googleMap;
var _userPosition = { lat:49.2827, lng:-123.1207 }; //Vancouver
Object.defineProperty(window, 'userPosition', {
	get: function() { return _userPosition; },
	set: function(pos) { 
		if(pos.lat && pos.lng) {
			_userPosition = pos;
			if(!otherPositionRequested) {
				googleMap && googleMap.panTo && googleMap.panTo(_userPosition);
			}
		} else {
			console.error('tried to set lat/lng to null island');
		}
	},
});

var otherPositionRequested = false;


var rentMeter = { 
	context: null,
	color: '#e78382',
	title: 'your rent',
	subtitle: '',
	percentage: 0,
	barValue: '$0',
	minLabel: '',
	maxLabel: '',
};

function tweenAttr(cfg) { //{obj, attr, ms, dest[, ease]} → [timeout]: Make sure not to animate the same property twice at the same time. Call cancelTweenAttr([timeout]) to cancel an animation.
	if(!isFinite(cfg.dest)) { cfg.dest = 0; } //Don't tween to infinity, things get stuck as NaNs.
	if(cfg.obj[cfg.attr] === Math.max(0, Math.min(cfg.dest, 1))) { return []; } //Keep the arrow still when returning from step 4 to step 3, the 1.0 mark on the scale, on the rent-o-pedia step guage.
	cfg.ms = Math.max(cfg.ms, 1000/60); //Animate at least one frame; otherwise, the target value is never set.
	var steps = cfg.ms/(1000/60);
	var start = cfg.obj[cfg.attr];
	var attrStep = (cfg.dest - start) / steps;
	
	cfg.ease = cfg.ease || function(t) { return t; };
	
	return [].map.call(new Float64Array(steps), function(_, step) {
		step++;
		return setTimeout(function() {
			cfg.obj[cfg.attr] = start + attrStep * cfg.ease(step/steps)*steps;
		}, cfg.ms/steps*step);
	});
}
function cancelTweenAttr(timeouts) { timeouts.forEach(clearTimeout); }

var ease = {
	linear: function(t) { return t; },
	outElastic: function(t) {
		if(t>=1) { return 1; }
		if(t<=0) { return 0; }
		
		var s = 0.3/(2*Math.PI) * Math.asin(1);
		return Math.pow(2, (-10*t)) * Math.sin((t-s) * (2*Math.PI)/0.3 ) + 1.0;
	},
};

DOMContentLoadedPromise.then(function() {
	rentMeter.context = document.querySelector('#rent-o-meter').getContext('2d'),
	requestAnimationFrame(function scheduleDrawMeter() {
		requestAnimationFrame(scheduleDrawMeter);
		drawMeter(rentMeter);
		//cycle++; (Math.sin(cycle/60)+1)/2;
	});
});

var fontSize = /[\d\.]*?px/;
function drawMeter(cfg) {
	var c = cfg.context;
	var canvas = c.canvas;
	var boundingBox = canvas.getClientRects()[0];
	canvas.width = boundingBox.width*(window.devicePixelRatio||1), canvas.height = boundingBox.height*(window.devicePixelRatio||1); //for high-dpi screens
	var vmin = Math.min(window.innerHeight, window.innerWidth)*(window.devicePixelRatio||1)/100;
	var style = getComputedStyle(canvas);
	
	var s = Math.min(canvas.width, canvas.height)/100; //scale - using c.scale distorts the pen width, but we want a hairline
	var rating = Math.max(0, Math.min(1-cfg.percentage, 1)); //Counter the initial scale(1,-1).
	
	//In case canvas2d is disabled, try setting any attributes found inside as a fallback. Hopefully works for screenreaders.
	Object.keys(cfg).forEach(function(key) {
		var elem = canvas.querySelector('.'+key);
		if(elem) { elem.textContent = cfg[key]; }
	});
	
	c.save();
	
	c.translate(canvas.width/2,canvas.height/2); //center 0,0
	
	//end labels
	c.fillStyle = 'white';
	c.font = 'bold '+(1.5*(window.devicePixelRatio||1)+0.2*s)+'vmin ' + style.fontFamily;
	c.textAlign = 'left';
	c.fillText(cfg.minLabel, -(55*s), 40*s + 1*vmin);
	c.textAlign = 'right';
	c.fillText(cfg.maxLabel, +(55*s), 40*s + 1*vmin);
	
	//subtitle
	c.textAlign = 'center';
	c.font = 'bold ' + (s*4)+'px ' + style.fontFamily;
	c.fillText(cfg.subtitle, 0,-5*s);
	
	//title
	c.shadowColor = 'rgba(0, 0, 0, 0.6)';
	c.shadowOffsetY = 0.5*s;
	c.shadowBlur = 0.5*s;
	c.font = 'bold ' + (s*10)+'px ' + style.fontFamily;
	
	c.fillText(cfg.title, 0,-12*s);
	
	
	c.scale(1,-1);
	//outer rim
	c.beginPath();
	c.arc( 0,-7.5*s, 57*s, 0-0.5, Math.PI+0.5);
	c.arc( 0,-7.5*s, 49*s, Math.PI+0.5, 0-0.5, true);
	c.closePath();
	//inner circle
	c.moveTo(14*s,-30*s);
	c.arc(0,-30*s, 14*s, 0, Math.PI*2);
	//needle
	c.save();
	c.translate(0,-30*s);
	c.rotate(Math.PI*(2.3/5)*(rating*2-1));
	c.translate(0,30*s);
	c.moveTo(8.5*s, -30*s);
	c.lineTo(0,20*s);
	c.lineTo(-8.5*s, -30*s);
	c.restore();
	
	c.fillStyle = style.color;
	c.fill();
	c.scale(1,-1);
	
	//needle text
	c.font = 'bold ' + (s*5)+'px ' + style.fontFamily;
	c.fillStyle = 'white';
	c.translate(0,7.5*s);
	c.rotate(-Math.PI*(3/5)*(rating*2-1));
	c.translate(0,-51*s);
	c.fillText(cfg.barValue, 0, 0);
	
	c.restore();
}



//Use this to set the current step. Triggers a hashchange event, which does the dirty work of actually bringing the step into view.
function setStep(step) {
	window.location.hash = step;
	document.querySelector('#step-dots').setAttribute('step', step);
}

DOMContentLoadedPromise.then(function() {
	_goToStep.bind(0, true, 1);
	setStep(1);
});

window.addEventListener('hashchange', function(event) {
	_goToStep(false, parseInt(window.location.hash.slice(1)));
});

var progressCounterFrames = [];
function _goToStep(instant, step) {
	if(!isFinite(step)) { return; } //no location hash; take no action
	
	document.querySelector('#previous-step').classList[step<=1?'add':'remove']('disabled');
	document.querySelector('#next-step').classList[step>=4?'add':'remove']('disabled');
	
	var rows = document.querySelector('#criteria').querySelectorAll('.row');
	for (var i = 1; i <= rows.length; i++) {
		var row = rows[i - 1];
		row.classList[instant?'add':'remove']('no-transition');
		if(i < step) { 
			row.classList.remove('hidden-below');
			row.classList.add('hidden-above');
		}
		if(i === step) { 
			row.classList.remove('hidden-below');
			row.classList.remove('hidden-above');
		}
		if(i > step) { 
			row.classList.add('hidden-below');
			row.classList.remove('hidden-above');
		}
	}
}

DOMContentLoadedPromise.then(function() {
	document.querySelector('#previous-step').addEventListener('click', function() {
		setStep(Math.max(+window.location.hash.slice(1)-1, 1));
	});

	document.querySelector('#next-step').addEventListener('click', function() {
		setStep(Math.min(+window.location.hash.slice(1)+1, 4));
	});
	
	[].forEach.call(document.querySelectorAll('#criteria > .row'), function(row) {
		[].forEach.call(row.querySelectorAll('input'), function(input, _, inputCollection) {
			input.addEventListener('change', function() {
				recomputeMeter();
				if(!row.hasAttribute('ceHasAdvanced')) {
					if(input.type !== 'radio') { //Radio inputs are special. Every radio input of the same name will need to be marked as 'changed' even if it hasn't been, because they collectively represent one 'decision'.
						input.setAttribute('ceHasChanged', '');
					} else {
						[].filter.call(inputCollection, function(otherInput) {
							return otherInput.name === input.name;
						}).map(function(input) {
							input.setAttribute('ceHasChanged', '');
						});
					}
					
					var allInputsHaveChanged = [].map.call(inputCollection, function(input) { 
						return input.hasAttribute('ceHasChanged'); 
					}).reduce(function(a,b) { 
						return a && b; 
					}, true);
					
					if(allInputsHaveChanged) {
						row.setAttribute('ceHasAdvanced', '');
						setStep(Math.min(+window.location.hash.slice(1)+1, 4));
					}
				}
			});
		});
	});
	
	[].forEach.call(document.querySelectorAll('#step-dots > *'), function(dot, step) {
		dot.addEventListener('click', setStep.bind(0,step+1));
	});
});



Promise.all([
	DOMContentLoadedPromise,
	GoogleMapLoadedPromise,
]).then(function() {
	var streetAddressSearchInput = document.querySelector('#address');
	var streetAddressAutocomplete = new google.maps.places.Autocomplete(streetAddressSearchInput, { 
		types: ['address'], 
		componentRestrictions: {country: 'ca'},
		bounds: new google.maps.LatLngBounds(
			new google.maps.LatLng(-33.8902, 151.1759),
			new google.maps.LatLng(-33.8474, 151.2631) ),
	});
	streetAddressAutocomplete.addListener('place_changed', function() {
		otherPositionRequested = true;
		
		var loc = streetAddressAutocomplete.getPlace().geometry.location; //TODO: Error handling.
		googleMap.panTo({ lat:loc.lat(), lng:loc.lng() });
		
		loadNearbyProperties({ x:loc.lng(), y:loc.lat() })
		.then(recomputeMeter);
	});
});



DOMContentLoadedPromise.then(function() {
	document.querySelector('#use-my-location').addEventListener('click', function() {
		otherPositionRequested = false;
		googleMap.panTo(userPosition);
		
		document.querySelector('#address').value = "my location";
		
		var loadCurrentLocationData = function() {
			return loadNearbyProperties({ x:userPosition.lng, y:userPosition.lat })
				.then(function() { 
					recomputeMeter();
					var addressInput = document.querySelector('#address');
					addressInput.value = "my current location";
					setTimeout(addressInput.dispatchEvent.bind(addressInput, new Event('change')), 750);
				});
		};
		
		navigator.geolocation.getCurrentPosition(
			function loadCurrentLocation(pos) { 
				userPosition = { lng:pos.coords.longitude, lat:pos.coords.latitude };
				loadCurrentLocationData();
				
			},
			function loadCurrentLocationFail(err) { 
				document.querySelector('#address').value = "my location (old)";
				loadCurrentLocationData();
			},
			{ timeout:1000, enableHighAccuracy:true }
		);
	});
});


Promise.all([
	DOMContentLoadedPromise,
	loadNearbyProperties({x:-123.1207, y:49.2827}),
]).then(recomputeMeter);


function loadNearbyProperties(point) {
	searchCenter = point;
	return Promise.all([
		getJsonPromise('get', '/api/0.1/areaRent?around='+encodeURIComponent(JSON.stringify(point))),
		GoogleMapLoadedPromise,
	])
	.then(function(values) {
		var data = values[0]; 
		
		nearbyProperties.map(function(property) {
			property.googleMarker.setMap(null); });
		
		nearbyProperties = data.map(function(dat) {
			dat.googleMarker = new google.maps.Marker({ 
				map: googleMap,
				optimized: true, //Markers sometimes have faint lines through them if optimization is enabled. I guess the browser is rendering the icons to tiles, and then displaying the tiles on the map. On high-dpi screens, this fails at the seams where the tiles meet because the browsers interpolate between the tile pixel (a solid colour, where our markers have been rendered) and transparent, the off-tile color.
				position: { 
					lng: +dat.location.x,
					lat: +dat.location.y,
				},
				icon: '/images/radar-widget/marker.min.svg',
			});
			return dat;
		}); 
	});
}



function recomputeMeter() {
	var averageStep = 1;
	var allWeightedPrices = computeWeightedAverageRent()
		.filter(function(prop) { return prop.value; });
	var weightedPrices = allWeightedPrices
		.filter(function(prop) { return prop.weight; });
	var averageRent = getWeightedAverage(weightedPrices);
	
	var minMaxWindow = 100 - Math.min(10, document.querySelectorAll('[cehaschanged]').length)*7;
	
	minNearbyRent = 0;
	maxNearbyRent = averageRent*2;
	
	var average = '' + averageStep*Math.round(1/averageStep * averageRent);
	document.querySelector('#average-rent .rent').textContent = formatAsDollar(average);
	
	allWeightedPrices.slice(0,minMaxWindow).forEach(function(weighted) {
		weighted.prop.googleMarker.setMap(weighted.weight?googleMap:null);
	});
	allWeightedPrices.slice(minMaxWindow).forEach(function(weighted) {
		weighted.prop.googleMarker.setMap(null);
	});
	
	var numberOfRentals = Math.min(minMaxWindow, weightedPrices.length);
	document.querySelector('#number-of-similar-rentals').textContent = numberOfRentals === 1 ? 
		'1 similar rented' :
		(numberOfRentals || 'no') + ' similar rented';
	
	document.querySelector('#search-radius').textContent =
		(Math.round(weightedPrices.slice(0,minMaxWindow).reduce(function(a,weighted) {
			return Math.max(a, weighted.prop.distance/1000);
		}, 0)*10)/10 || 2.5) + 'km radius';
		
	setRentDisplay(+document.querySelector('[name="rent"]').value);
	
	setMapZoom(weightedPrices.map(function(weightedPrice) { return weightedPrice.prop; }));
}
function computeWeightedAverageRent() { //Gets property monthly rent and a weighting. Sorted from highest to lowest weight.
	return nearbyProperties
	.map(function(prop) {
		var weight = 1000/prop.distance; //Closer properties count more. One that's twice as close counts twice as much.
		var factors = 1;
		
		var bedrooms = parseInt(document.querySelector('[name="bedrooms"]').value);
		if(prop.bedrooms !== null && isFinite(bedrooms)) {
			if(prop.bedrooms !== bedrooms) {
				weight = 0;
			}
			//weight /= Math.abs(prop.bedrooms - bedrooms) + 1;
			factors++;
		}
		
		var full_bath = parseInt(document.querySelector('[name="full bathrooms"]').value);
		if(prop.full_bathrooms !== null && isFinite(full_bath)) {
			if(prop.full_bathrooms !== full_bath) {
				weight = 0;
			}
			//weight /= Math.abs(prop.full_bathrooms - full_bath) + 1;
			factors++;
		}
		
		var half_bath = parseInt(document.querySelector('[name="half bathrooms"]').value);
		if(prop.half_bathrooms !== null && isFinite(half_bath)) {
			weight /= Math.abs(prop.half_bathrooms - half_bath)/4 + 1;
			factors++;
		}
		
		var isApartment = document.querySelector('[value="apartment"]').checked;
		if((prop.type_of_rental||'').toLowerCase() === 'apartment' && isApartment) {
			weight *= 4;
			factors++;
		}
		
		var isHouse = document.querySelector('[value="house"]').checked;
		if(((prop.type_of_rental||'').toLowerCase() === 'house' || (prop.type_of_rental||'').toLowerCase() === 'townhouse') && isHouse) {
			weight *= 4;
			factors++;
		}
		
		var isFurnished = document.querySelector('[value="furnished"]').checked;
		if(((prop.furnishings||'').toLowerCase() === 'fully' || (prop.furnishings||'').toLowerCase() === 'partly') && isFurnished) {
			weight *= 2;
			factors++;
		}
		
		var isUnfurnished = document.querySelector('[value="unfurnished"]').checked;
		if(((prop.furnishings||'').toLowerCase() === 'minimum' || (prop.furnishings||'').toLowerCase() === 'unfurnished') && isUnfurnished) {
			weight *= 2;
			factors++;
		}
		
		//new, decent, or livable
		var isNew = document.querySelector('[value="new"]').checked;
		if(((prop.listing_condition||'').toLowerCase() === 'new' || (prop.listing_condition||'').toLowerCase() === 'decent') && isNew) {
			weight *= 2;
			factors++;
		}
		
		//new, decent, or livable
		var isOld = document.querySelector('[value="old"]').checked;
		if((prop.listing_condition||'').toLowerCase() === 'livable' && isOld) {
			weight *= 2;
			factors++;
		}
		
		return { 
			prop: prop,
			value: parseInt(prop.monthly_rent), 
			weight: weight,
			factors: factors,
		};
	})
	.sort(function(a,b) { return b.weight - a.weight; });
}
function getWeightedAverage(weightedValues) {
	var valueAccum = 0, weightAccum = 0;
	weightedValues.forEach(function(weightedValue) {
		valueAccum += weightedValue.value * weightedValue.weight;
		weightAccum += weightedValue.weight;
	});
	return valueAccum / weightAccum || 0;
}



function formatAsDollar(val) {
	val = ''+val;
	if(val.length > 3) {
		val = val.slice(0,-3) + ',' + val.slice(-3);
	}
	val = '$' + val;
	return val;
}



var rentMeterFrames = [];
function setRentDisplay(rent) {
	rentMeter.barValue = formatAsDollar(rent);
	cancelTweenAttr(rentMeterFrames);
	rentMeterFrames = tweenAttr({
		obj: rentMeter, 
		attr: 'percentage', 
		ms: 1200,
		dest: (rent - minNearbyRent) / (maxNearbyRent - minNearbyRent) || 0,
		ease: ease.outElastic,
	});
}



DOMContentLoadedPromise.then(function() {
	document.querySelector('#email-sign-up-button').addEventListener('click', registerEmail);
	function registerEmail(event) {
		var email = document.querySelector('#prompt-email').value;
		var bedrooms = parseInt(document.querySelector('[name="bedrooms"]').value);
		var full_bathrooms = parseInt(document.querySelector('[name="full bathrooms"]').value);
		var half_bathrooms = parseInt(document.querySelector('[name="half bathrooms"]').value);
		var isApartment = document.querySelector('[value="apartment"]').checked;
		var isHouse = document.querySelector('[value="house"]').checked;
		var isFurnished = document.querySelector('[value="furnished"]').checked;
		var isUnfurnished = document.querySelector('[value="unfurnished"]').checked;
		var isNew = document.querySelector('[value="new"]').checked;
		var isOld = document.querySelector('[value="old"]').checked;
		
		if(!email) { return; }
		
		getJsonPromise('post', '/api/0.1/registerRentOPediaEmail', {
			user_id: store.get('my/login/id') || null,
			email: email,
			bedrooms: bedrooms,
			full_bathrooms: full_bathrooms,
			half_bathrooms: half_bathrooms,
			type_of_rental: isApartment ? 'apartment' : isHouse ? 'house' : null,
			furnishings: isFurnished ? 'furnished' : isUnfurnished ? 'unfurnished' : null,
			listing_condition: isNew ? 'new' : isOld ? 'livable' : null,
		}).then(function() {
			alert("Thank you for signing up! We'll email you a confirmation in the next few days.");
		}).catch(function(e) {
			alert("Drat, email registration seems to be broken. You should probably just email us directly at info@cityecho.ca. (The error message just says, rather unhelpfully, " + e.message + ".)");
		});
	}
});



DOMContentLoadedPromise.then(function() {
	document.querySelector('#toggle-menu').addEventListener('click', function() { 
		this.classList.toggle('expanded'); 
	});
	
	document.querySelector('#toggle-menu-click-away').addEventListener('click', function(event) {
		document.querySelector('#toggle-menu').classList.remove('expanded');
	});
	
	ce.base.addEventHandlersOn('.create-account', 'click', function(elem) {
		document.querySelector('#toggle-menu').classList.remove('expanded');
		ce.base.modal({
			title: 'Create New Account',
			body: [
				{ type: 'input', attrs: { class:'email', type:'email', placeholder:'email' } },
				{ type: 'input', attrs: { class:'password', type:'password', placeholder:'password' } },
			]
		}).then(function(modal) {
			ce.auth.fetchNewAccount(
				modal.querySelector('.email').value, 
				modal.querySelector('.password').value
			);
		});
	});
	
	ce.base.addEventHandlersOn('.log-in', 'click', function(elem) {
		document.querySelector('#toggle-menu').classList.remove('expanded');
		ce.base.modal({
			title: 'Log In',
			body: [
				{ type: 'input', attrs: { class:'email', type:'email', placeholder:'email' } },
				{ type: 'input', attrs: { class:'password', type:'password', placeholder:'password' } },
			]
		}).then(function(modal) {
			ce.auth.fetchLogin(
				modal.querySelector('.email').value, 
				modal.querySelector('.password').value
			);
		});
	});
	
	ce.base.addEventHandlersOn('.log-out', 'click', function(elem) {
		document.querySelector('#toggle-menu').classList.remove('expanded');
		ce.auth.fetchLogout();
	});
});



GoogleMapLoadedPromise.then(function() {
	//Use the native grab cursor if available.
	var nativeGrab = function() {
		var a = document.createElement('a');
		a.style.cursor = 'grabbing';
		return a.style.cursor === 'grabbing';
	}();
	
	googleMap = new google.maps.Map(document.querySelector('#radar-map'), {
		zoom: 14,
		center: userPosition,
		disableDefaultUI: true,
		draggable: false,
		scrollwheel: false,
		styles: [{
			featureType: 'all',
			stylers: [
				{ saturation: -80 }
			]
		},{
			featureType: 'road.arterial',
			elementType: 'geometry',
			stylers: [
				{ hue: '#00ffee' },
				{ saturation: 50 }
			]
		},{
			featureType: 'poi.business',
			elementType: 'labels',
			stylers: [
				{ visibility: 'off' }
			]
		}]
	});
	
	document.dispatchEvent(new Event('googleMapsStarted'));
});



if(navigator.geolocation) {
	navigator.geolocation.watchPosition(
		function(pos) {
			if(!otherPositionRequested) {
				userPosition = {
					lat: pos.coords.latitude,
					lng: pos.coords.longitude,
				};
				
				loadNearbyProperties({x:-123.1207, y:49.2827})
				.then(recomputeMeter);
			}
		}, 
		function(error) {}, 
		{ enableHighAccuracy: true }
	);
}

function setMapZoom(properties) { 
	if(!properties.length) { return; }
	var bounds = new google.maps.LatLngBounds();
	properties.forEach(function(prop) { 
		bounds.extend(prop.googleMarker.position); 
		bounds.extend({ //Mirror each position around the search center, so we don't end up recentering the map away from it.
			lng: prop.googleMarker.position.lng() + (searchCenter.x - prop.googleMarker.position.lng())*2, 
			lat: prop.googleMarker.position.lat() + (searchCenter.y - prop.googleMarker.position.lat())*2,
		});
	});
	googleMap.fitBounds(bounds);
}

window.addEventListener('resize', function() {
	//Explicitly pan to center first, because recomputeMeter will not reset the center and zoom of the map if there are no found results.
	googleMap.panTo({ lng:searchCenter.x, lat:searchCenter.y });
	recomputeMeter();
});