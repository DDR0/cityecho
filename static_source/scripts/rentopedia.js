/* eslint-env browser */
/* global ce, Promise, google, ga, moment, debounce, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, store, renderFromTemplate, parseQueryUrl, getJsonPromise, toggleNaturalHeight, Pikaday, parseJsonOrElse, getImageUrl, userPosition:true */
"use strict";

var nearbyProperties = []; //Eventually populated with the properties known to us, in a ~1km radius.
var searchCenter = null;
var minNearbyRent = 0;
var maxNearbyRent = 2000;
var activeFilterPane = 1; //1-indexed
var debugPriceWeights = false;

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
			console.error("can't to set lat or lng to 0");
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
	minLabel: 'low',
	maxLabel: 'high',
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
	if(!boundingBox) { return; } //Don't try drawing when the radar is hidden.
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
	
	//subtitle
	c.fillStyle = 'white';
	c.textAlign = 'center';
	c.font = 'bold ' + (s*4)+'px ' + style.fontFamily;
	c.fillText(cfg.subtitle, 0,-5*s);
	
	//title
	c.shadowColor = 'rgba(0, 0, 0, 0.6)';
	c.shadowOffsetY = 0.5*s;
	c.shadowBlur = 0.5*s;
	c.font = 'bold ' + (s*10)+'px ' + style.fontFamily;
	
	c.fillText(cfg.title, 0,-12*s);
	
	//end labels
	c.font = 'bold '+(1.5*(window.devicePixelRatio||1)+0.2*s)+'vmin ' + style.fontFamily;
	c.textAlign = 'left';
	c.fillText(cfg.minLabel, -(55*s), 40*s + 1*vmin);
	c.textAlign = 'right';
	c.fillText(cfg.maxLabel, +(55*s), 40*s + 1*vmin);
	
	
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
	c.translate(c.measureText(cfg.barValue).width/2,-51*s);
	c.fillText(cfg.barValue, 0, 0);
	
	c.restore();
}



//Use this to set the current step. Triggers a hashchange event, which does the dirty work of actually bringing the step into view.
function setStep(step) {
	activeFilterPane = step;
	document.querySelector('#step-dots').setAttribute('step', step);
	_goToStep(false, step);
}

DOMContentLoadedPromise.then(function() {
	setStep(1);
});

var progressCounterFrames = [];
function _goToStep(instant, step) {
	if(!isFinite(step)) { return; } //no location hash; take no action
	
	document.querySelector('#previous-step').classList[step<=1?'add':'remove']('disabled');
	document.querySelector('#next-step').classList[step>=4?'add':'remove']('disabled');
	if(step === 4) {
		var dialsPageClasses = document.querySelector('#dials-page').classList;
		if(!dialsPageClasses.contains('last-step-reached')) { 
			var distance = document.querySelector('#signup-prompt').getBoundingClientRect().top - innerWidth/100*4;
			scrollTo(0, scrollY + distance);
			requestAnimationFrame(function() {
				dispatchEvent(new Event('resize')); //draw google maps
				recomputeMeter();
			});
		}
		dialsPageClasses.add('last-step-reached');
	}
	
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
		setStep(Math.max(activeFilterPane-1, 1));
	});

	document.querySelector('#next-step').addEventListener('click', function() {
		setStep(Math.min(activeFilterPane+1, 4));
	});
	
	[].forEach.call(document.querySelectorAll('#criteria > .row'), function(row) {
		[].forEach.call(row.querySelectorAll('input, radio, select'), function(input) {
			input.addEventListener('change', recomputeMeter);
			input.addEventListener('change', saveSearchCriteriaForRentopedia.bind(0,false));
			input.addEventListener('change', function(evt) { ga('send', 'event', { eventCategory:'Search', eventAction:'edit', eventLabel:evt.target.getAttribute('name'), eventValue:Math.round(performance.now()) }); });
			
			//Make sure the focused element is in view. Focus can be changed out-of-view with tab.
			input.addEventListener('focus', function(event) {
				for(var el = event.target; !el.classList.contains('row'); el = el.parentElement);
				if(el.classList.contains('hidden-above') || el.classList.contains('hidden-below')) {
					for(var step = 0; el.parentElement.children.item(step) !== el; step++);
					setStep(step+1);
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
		
		saveSearchCriteriaForRentopedia(false);
	});
});



DOMContentLoadedPromise.then(function() {
	document.querySelector('#use-my-location').addEventListener('click', function() {
		var addressInput = document.querySelector('#address');
		
		otherPositionRequested = false;
		googleMap.panTo(userPosition);
		
		addressInput.value = "getting your location…";
		
		navigator.geolocation.getCurrentPosition(
			function loadCurrentLocation(pos) { 
				addressInput.value = "my location";
				
				userPosition = { lng:pos.coords.longitude, lat:pos.coords.latitude };
				
				loadNearbyProperties({ x:userPosition.lng, y:userPosition.lat })
				.then(function() { 
					recomputeMeter();
					
					setTimeout(addressInput.dispatchEvent.bind(addressInput, new Event('change')), 750);
				});
				
			},
			function loadCurrentLocationFail(err) { 
				addressInput.value = "location unknown";
			},
			{ timeout:2000, enableHighAccuracy:true }
		);
	});
});


Promise.all([
	DOMContentLoadedPromise,
	loadNearbyProperties({x:userPosition.lng, y:userPosition.lat}),
]).then(recomputeMeter);



var _markerIconImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAB3RJTUUH4AodDxQAF6G2qQAAAUFJREFUOMtjYBjygBGb4OP2Zofff/9VMDEyWjAyMrL8/fvvAjMT4yT56rpVBA2409xYzMbM1I1N7tffv7NVahvScBpwp6nWmpWF7TAjDpcxMDAwfPv9O0WjvmkujM+EIvnrTw0+zQwMDAz//v+rROajGMDKzGJCKNB42NiV7jc0cGA14O//f0yEDPj//z/jqnPnWLEa8PT9h6eEDHjz5cur8k2bfmA1YN3Fixv///+P14DtV6/vZWBg+A3jMyNLnn346LmckJCapoS4MiMjZlgev3//XN7qtU3//v17jNUABgaGdzuvXX/x/tu3P3JCggI8HBzc/xkY/j/98OH5kpOndhesXjv9379/+xkYGP7iS4msDAwM+gwMDFoMDAwCUDWfGRgYbjMwMJxhYGD4TjApw2IMihkZGBi+Qg35T/XMBACIEG7/2AN7CAAAAABJRU5ErkJggg==';
function loadNearbyProperties(point) {
	searchCenter = point;
	return Promise.all([
		getJsonPromise('get', '/api/0.1/areaRent?around='+encodeURIComponent(JSON.stringify(point))),
		GoogleMapLoadedPromise,
	])
	.then(function(values) {
		var data = values[0]; 
		var markerIcon = {
			url: _markerIconImage,
			scaledSize: new google.maps.Size(8, 8), //Scale for high-dpi monitors. Works on FF but not Chromium.
		};
		
		nearbyProperties.map(function(property) {
			property.googleMarker.setMap(null);
		});
		
		nearbyProperties = data.map(function(dat) {
			var googleMarker = new google.maps.Marker({ 
				map: googleMap,
				optimized: false, //Markers sometimes have faint lines through them if optimization is enabled. I guess the browser is rendering the icons to tiles, and then displaying the tiles on the map. On high-dpi screens, this fails at the seams where the tiles meet because the browsers interpolate between the tile pixel (a solid colour, where our markers have been rendered) and transparent, the off-tile color.
				position: { 
					lng: +dat.location.x,
					lat: +dat.location.y,
				},
				icon: markerIcon,
				ceMarkerData: dat,
			});
			dat.googleMarker = googleMarker;
			
			googleMarker.addListener('mouseover', function() {
				drawMapMarker(googleMarker);
				googleMarker.setIcon(googleMarker.icon);
				if(debugPriceWeights) { console.info('marker data', googleMarker.ceMarkerData); }
			});
			googleMarker.addListener('mouseout', function() {
				googleMarker.setIcon(markerIcon);
			});
			
			return dat;
		}); 
	});
}



function drawMapMarker(marker) {
	var showImportantIcon = false;
	var highlight = false;
	
	var height = 50;
	var margin = 2;
	var numberFont = "bold 24px sans";
	
	var newState = false;
	if(showImportantIcon !== undefined && marker.ceShowImportantIcon !== showImportantIcon) {
		newState = true;
		marker.ceShowImportantIcon = showImportantIcon;
	}
	if(highlight !== undefined && marker.ceHighlight !== highlight) {
		newState = true;
		marker.ceHighlight = highlight;
	}
	
	var displayString = 'Rented@$'+Math.round(marker.ceMarkerData.monthly_rent/25)*25;
	
	var c = document.createElement('canvas').getContext('2d');
	
	c.font = numberFont; //12px sans, explicitly scaled for the high dpi canvas.
	c.canvas.width = c.measureText(displayString).width + marker.ceShowImportantIcon*15 + 15*2;
	c.canvas.height = height + height/5 + 3; //+3 to roughly center the pin on the dot it's replacing
	
	//Pin Background
	c.beginPath();
	c.moveTo(0+margin, 0+margin);
	c.lineTo(c.canvas.width-margin, 0+margin);
	c.lineTo(c.canvas.width-margin, height-margin);
	c.lineTo(c.canvas.width/2+height/5, height-margin);
	c.lineTo(c.canvas.width/2, height+height/5-margin);
	c.lineTo(c.canvas.width/2-height/5, height-margin);
	c.lineTo(0+margin, height-margin);
	c.lineTo(0+margin, 0+margin);
	c.shadowBlur = 2;
	c.shadowColor = 'black';
	c.fillStyle = marker.ceHighlight ? '#f67' : '#e78382';
	c.fill();
	c.shadowBlur = 0;
	
	//Pin Text
	c.fillStyle = '#fff';
	c.font = numberFont;
	c.fillText(displayString, 15, 35);
	
	//Pin "Zap" Icon
	if(marker.ceShowImportantIcon) {
		c.translate(c.canvas.width-17,26);
		c.rotate(0.1);
		c.scale(3,3*2.5);
		
		c.beginPath();
		c.moveTo(0,0);
		c.lineTo(1,0);
		c.lineTo(0,1);
		c.lineTo(0,0);
		c.lineTo(-1,0);
		c.lineTo(0,-1);
		c.lineTo(0,0);
		c.fillStyle = '#FCD97F';
		c.strokeStyle = '#FCD97F';
		c.lineWidth = 0.4;
		c.fill();
		c.stroke();
	}
	
	marker.icon = {
		url: c.canvas.toDataURL(),
		scaledSize: new google.maps.Size(c.canvas.width/2, c.canvas.height/2), //Scale for high-dpi monitors. Works on FF but not Chromium.
	};
}



function recomputeMeter() {
	var averageStep = 1;
	var allWeightedPrices = computeWeightedAverageRent()
		.filter(function(prop) { return prop.value; });
	var weightedPrices = allWeightedPrices
		.filter(function(prop) { return prop.weight; });
	var averageRent = getWeightedAverage(weightedPrices);
	
	if(window.debugPriceWeights) { //print out price weights so we can check and debug the formula
		console.log('property weights on current filter:');
		allWeightedPrices.forEach(function(price, i) {
			console.log(JSON.stringify({
				ranking: i,
				bedrooms: price.prop.bedrooms, 
				distance: price.prop.distance, 
				full_bathrooms: price.prop.full_bathrooms, 
				furnishings: price.prop.furnishings, 
				half_bathrooms: price.prop.half_bathrooms, 
				listing_condition: price.prop.listing_condition, 
				location_lng: price.prop.location.x, 
				location_lat: price.prop.location.y, 
				type_of_rental: price.prop.type_of_rental,
				value: price.value,
				weight: price.weight, 
				factors: price.factors,
			}));
		});
		console.log(' ');
	}
	
	var minMaxWindow = 100 - Math.min(10, document.querySelectorAll('[cehaschanged]').length)*7;
	
	minNearbyRent = 0;
	maxNearbyRent = averageRent*2;
	
	var average = '' + averageStep*Math.round(1/averageStep * averageRent);
	document.querySelector('#average-rent').textContent = formatAsDollar(average) + ' /mo';
	
	allWeightedPrices.slice(0,minMaxWindow).forEach(function(weighted) {
		weighted.prop.googleMarker.setMap(weighted.weight?googleMap:null);
	});
	allWeightedPrices.slice(minMaxWindow).forEach(function(weighted) {
		weighted.prop.googleMarker.setMap(null);
	});
	
	var numberOfRentals = Math.min(minMaxWindow, weightedPrices.length);
	document.querySelector('#number-of-similar-rentals').innerHTML = numberOfRentals === 1 ? 
		'1 <span id="similar-rentals-label">similar rental</span>' :
		(numberOfRentals || 'no') + ' <span id="similar-rentals-label">similar rentals</span>';
	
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
		if(prop.bedrooms !== bedrooms && isFinite(bedrooms)) {
			weight = 0;
			factors++;
		}
		
		var full_bath = parseInt(document.querySelector('[name="bathrooms"]').value);
		full_bath += 0|(parseFloat(document.querySelector('[name="bathrooms"]').value) % 1 / 0.5); //Temporarily count half baths as full baths.
		if(prop.full_bathrooms !== full_bath && isFinite(full_bath)) {
			weight = 0; //We use to discount differently bathed houses with the formula weight /= Math.abs(prop.full_bathrooms - full_bath) + 1, but it turned out to be a lot more accurate to simply discard differently bathed houses.
			factors++;
		}
		
		//Temporarily count half baths as full baths until we've actually got half baths in our database.
		//var half_bath = parseFloat(document.querySelector('[name="bathrooms"]').value) % 1 / 0.5;
		//if(prop.half_bathrooms !== null && isFinite(half_bath)) {
		//	weight /= Math.abs(prop.half_bathrooms - half_bath)/4 + 1;
		//	factors++;
		//}
		var half_bath = 0;
		
		var isUnfurnished = document.querySelector('[value="unfurnished"]').checked;
		if(((prop.furnishings||'').toLowerCase() === 'fully' || (prop.furnishings||'').toLowerCase() === 'partly') && isUnfurnished) {
			weight = 0;
			factors++;
		}
		
		var isFurnished = document.querySelector('[value="furnished"]').checked;
		if((!prop.furnishings || (prop.furnishings||'').toLowerCase() === 'minimum' || (prop.furnishings||'').toLowerCase() === 'unfurnished') && isFurnished) {
			weight = 0;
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
	val = val.split('.')[0]; //remove cents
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



//Set up the email sign-up button.
function saveSearchCriteriaForRentopedia(isSignup) {
	isSignup
		? ga('send', 'event', { eventCategory:'Search', eventAction:'signup', eventLabel:'Rentopedia', eventValue:Math.round(performance.now()) })
		: ga('send', 'event', { eventCategory:'Search', eventAction:'refine', eventLabel:'Rentopedia', eventValue:Math.round(performance.now()) });
	
	var email = document.querySelector('#prompt-email').value;
	if(isSignup && !email) { return; }
	
	var rent = parseInt(document.querySelector('[name="rent"]').value);
	var address = document.querySelector('[name="address"]').value;
	var location = userPosition;
	var bedrooms = parseInt(document.querySelector('[name="bedrooms"]').value);
	var full_bathrooms = parseInt(document.querySelector('[name="bathrooms"]').value);
	var half_bathrooms = parseFloat(document.querySelector('[name="bathrooms"]').value) % 1 / 0.5;
	var isFurnished = document.querySelector('[value="furnished"]').checked;
	var isUnfurnished = document.querySelector('[value="unfurnished"]').checked;
	var targetLandlord = document.querySelector('[value="landlord"]').checked;
	var targetTenant = document.querySelector('[value="tenant"]').checked;
	
	var sessionId = store.get('my/login/id') || sessionStorage.sessionId;
	if(!sessionId) { sessionStorage.sessionId = sessionId = btoa(Math.random()).slice(-22,-2); }
	
	getJsonPromise('post', isSignup?'/api/0.1/signUpForRentopediaEmail':'/api/0.1/saveSearchCriteriaForRentopedia', {
		user_id: sessionId !== undefined ? sessionId : null,
		email: email !== undefined ? email : null,
		
		rent: rent !== undefined ? rent : null,
		address: address !== undefined ? address : null,
		location: location !== undefined ? location : null,
		bedrooms: bedrooms !== undefined ? bedrooms : null,
		full_bathrooms: full_bathrooms !== undefined ? full_bathrooms : null,
		half_bathrooms: half_bathrooms !== undefined ? half_bathrooms : null,
		//type_of_rental: isApartment ? 'apartment' : isHouse ? 'house' : null,
		furnishings: isFurnished ? 'furnished' : isUnfurnished ? 'unfurnished' : null,
		targeted_at: targetLandlord ? 'landlord' : targetTenant ? 'tenant' : null,
	}).then(function(resp) {
		isSignup && alert(!resp.emailed?"You have been subscribed to this search.":"Thanks for signing up! We've sent a confirmation email to you at " + email + ".");
	}).catch(function(e) {
		isSignup && alert("Drat, email registration seems to be broken. You should probably just email us directly at info@cityecho.ca. (The error message just says, rather unhelpfully, " + e.message + ".)");
		throw e;
	});
}

DOMContentLoadedPromise.then(function() {
	document.querySelector('#email-sign-up-button')
		.addEventListener('click', saveSearchCriteriaForRentopedia.bind(0,true)); //todo: move this over so it's triggered on input, and change the search to do something more account-create-y.
});



//Drop-down menu
DOMContentLoadedPromise.then(function() {
	ce.base.addEventHandlersOn
	
	('.toggle-menu', 'click', function(event) { 
		event.target.classList.toggle('expanded'); 
	})
	
	('.toggle-menu-click-away', 'click', function(event) {
		document.querySelector('.toggle-menu.expanded').classList.remove('expanded');
	})
	
	('.create-account', 'click', function(elem) {
		document.querySelector('.toggle-menu.expanded').classList.remove('expanded');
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
	})
	
	('.log-in', 'click', function(elem) {
		document.querySelector('.toggle-menu.expanded').classList.remove('expanded');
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
	})
	
	('.log-out', 'click', function(elem) {
		document.querySelector('.toggle-menu.expanded').classList.remove('expanded');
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
		disableDoubleClickZoom: true,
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
	
	//fitBounds seems to have a margin of about 5cm about it - not good when the map is 12cm wide. It's an ugly solution, but just hack around it for now.
	if(document.querySelector('#radar-map').getBoundingClientRect().width < 150) {
		setTimeout(function() { googleMap.setZoom(googleMap.getZoom() + 1); }, 100);
	}
	if(document.querySelector('#radar-map').getBoundingClientRect().width < 120) {
		setTimeout(function() { googleMap.setZoom(googleMap.getZoom() + 1); }, 100);
	}
}

var minSize = Math.min(innerWidth, innerHeight);
window.addEventListener('resize', function() {
	var newMin = Math.min(innerWidth, innerHeight);
	if(minSize !== newMin) {
		minSize = newMin;
		google.maps.event.trigger(googleMap, 'resize');
		//Explicitly pan to center first, because recomputeMeter will not reset the center and zoom of the map if there are no found results.
		googleMap.panTo({ lng:searchCenter.x, lat:searchCenter.y });
		recomputeMeter();
	}
});



//Make header menu change visibility and colours as we scroll.
DOMContentLoadedPromise.then(function() {
	var reportPagePosition = ce.base.debounce(1000, function(section) { //Report only pages we've been on for one second.
		if(section.getAttribute('id') === 'dials-page') { return; } //We're not interested in the dials page.
		ga('send', 'event', { eventCategory:'Search', eventAction:'page at the top', eventLabel:section.getAttribute('id'), eventValue:Math.round(performance.now()), nonInteraction:true });
	});
	
	var header = document.querySelector('#scrolling-menu-bar');
	var menuButton = header.querySelector('.toggle-menu');
	
	window.addEventListener('scroll', styleHeaderBar); 
	window.addEventListener('resize', styleHeaderBar); 
	styleHeaderBar();
	
	var previousActiveSection;
	function styleHeaderBar() {
		var headerHeight = header.getBoundingClientRect().bottom;
		
		var sections = document.querySelectorAll('#dials-page, #intro-banner, #property-listing-page, #text-page, .feature-page');
		sections = [].slice.call(sections).reverse();
		var activeSection = sections.find(function(elem, i) { 
			return elem.getBoundingClientRect().top <= headerHeight; 
		});
		
		var dropdownMenus = document.querySelectorAll('.main-dropdown-menu');
		function setDropdownMenus(backgroundColor, color) {
			[].forEach.call(dropdownMenus, function(menu) {
				menu.style.backgroundColor = backgroundColor;
				menu.style.color = color;
			});
		}
		
		if(!activeSection) { return; } //I'm not sure how Safari et al handle the bounce when you hit the top of the page at speed. We could, conceivably, be above the entire page and thus below no section.
		if(previousActiveSection === activeSection) { return; }
		previousActiveSection = activeSection;
		reportPagePosition(activeSection);
		
		
		switch(activeSection.id) {
			case 'dials-page': 
				header.style.color = header.style.borderColor = '#1e305d';
				header.style.backgroundColor = getComputedStyle(activeSection).backgroundColor;
				header.style.opacity = 0;
				header.style.pointerEvents = 'none';
				menuButton.style.backgroundColor = '#1e305d';
				setDropdownMenus('#76CDC0', 'white');
			break;
			case 'intro-banner': 
			case 'property-listing-page': 
				header.style.color = header.style.borderColor = '#1e305d';
				header.style.backgroundColor = 'white';
				header.style.opacity = 1;
				header.style.pointerEvents = 'auto';
				menuButton.style.backgroundColor = '#1e305d';
				setDropdownMenus('white', '#1e305d');
			break;
			default:
				header.style.color = header.style.borderColor = 'white';
				header.style.backgroundColor = getComputedStyle(activeSection).backgroundColor;
				header.style.opacity = 1;
				header.style.pointerEvents = 'auto';
				menuButton.style.backgroundColor = getComputedStyle(activeSection).backgroundColor; //If set to 'transparent', the icon is blurry in Chromium 53.
				setDropdownMenus(menuButton.style.backgroundColor, 'white');
		}
	}
});



DOMContentLoadedPromise.then(function() {
	var signUp = document.querySelector('#scrolling-menu-bar .email-sign-up'); //registerNewsletterEmail
	var email = document.querySelector('#scrolling-menu-bar input[type="email"]');
	email.removeAttribute('disabled');
	email.setAttribute('type', 'email');
	
	signUp.addEventListener('click', registerEmail);
	email.addEventListener('keydown', function(event) { event.keyCode === 13 && registerEmail(); });
	
	var hasRegisteredEmail = false;
	function registerEmail() {
		if(hasRegisteredEmail) { return; }
		
		if(!email.value) { 
			email.setAttribute('placeholder', "you@example.com");
			email.focus();
			return;
		}
		
		hasRegisteredEmail = true;
		email.style.borderWidth = 0;
		signUp.style.opacity = 0;
		
		getJsonPromise('post', '/api/0.1/signUpForNewsletterEmail', {email: email.value})
		.then(function() {
			email.value = 'Thank you!';
		})
		.catch(function() {
			email.value = 'Something went badly wrong.';
		});
		email.setAttribute('disabled', '');
		email.setAttribute('type', 'text');
		email.value = 'working…';
	}
});



DOMContentLoadedPromise.then(function() {
	var scrollToTarget = ce.base.debounce(500, function(pane) {
		var distance = document.querySelector(pane.getAttribute('href')).getBoundingClientRect().top;
		var start = scrollY;
		var frames = (100+distance/10) / (1000/60);
		for (var frame = 0; frame < frames; frame++) {
			setTimeout(function(frame) {
				scrollTo(0, start+distance*Math.sin(frame/frames*Math.PI/2));
			}.bind(0,frame), frame*(1000/60));
		}
	}, true);
	
	ce.base.addEventHandlersOn('a[href^="#"]', 'click', function(event) {
		scrollToTarget(this);
		ce.base.stopEvent(event);
	});
});