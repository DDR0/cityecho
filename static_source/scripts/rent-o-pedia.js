/* eslint-env browser */
/* global ce, Promise, google, moment, debounce, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, store, renderFromTemplate, parseQueryUrl, getJsonPromise, toggleNaturalHeight, Pikaday, parseJsonOrElse, getImageUrl */
"use strict";

var nearbyProperties = []; //Eventually populated with the properties known to us, in a ~1km radius.
var searchCenter = null;
var minNearbyRent = 0;
var maxNearbyRent = 2000;

var rentMeter = { 
	context: null,
	color: '#e78382',
	title: 'rent-o-pedia',
	subtitle: 'by cityecho',
	percentage: 0,
	barValue: '$0',
	minLabel: '$0',
	maxLabel: '$0',
};

var progressMeter = { 
	context: null,
	color: '#f0ce98',
	title: 'step',
	subtitle: '',
	percentage: 1/2.5 - 0.2,
	barValue: '',
	minLabel: '',
	maxLabel: '',
};

function tweenAttr(cfg) { //{obj, attr, ms, dest[, ease]} → [timeout]: Make sure not to animate the same property twice at the same time. Call cancelTweenAttr([timeout]) to cancel an animation.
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
	progressMeter.context = document.querySelector('#progress-o-meter').getContext('2d');
	
	requestAnimationFrame(function scheduleDrawMeter() {
		requestAnimationFrame(scheduleDrawMeter);
		drawMeter(rentMeter);
		drawMeter(progressMeter);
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
	c.shadowColor = 'rgba(0, 0, 0, 0.4)';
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
	
	document.querySelector('#progress-counter').textContent = Math.min(step, 3)+'/3';
	cancelTweenAttr(progressCounterFrames);
	progressCounterFrames = tweenAttr({
		obj: progressMeter, 
		attr: 'percentage', 
		ms: instant?0:400, //Eh, who's going to click the next button more than twice a second?
		dest: step/2.5 - 0.2, //Don't start from the bottom of the meter, it looks daunting.
		ease: ease.outElastic,
	});
	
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
	
	document.querySelector('[name="rent"]').addEventListener('change', function(evt) {
		var rent = +evt.target.value;
		setRentDisplay(rent);
	});
	
	var streetAddressSearchInput = document.querySelector('#address');
	var streetAddressAutocomplete = new google.maps.places.Autocomplete(streetAddressSearchInput, { types: ['address'] });
	streetAddressAutocomplete.addListener('place_changed', function() {
		var loc = streetAddressAutocomplete.getPlace().geometry.location; //TODO: Error handling.
		loadNearbyProperties({x:loc.lng(), y:loc.lat()})
		.then(recomputeMeter);
	});
});



DOMContentLoadedPromise.then(function() {
	document.querySelector('#use-my-location').addEventListener('click', function() {
		navigator.geolocation.getCurrentPosition(function loadCurrentLocation(pos) { 
			loadNearbyProperties({x:pos.coords.longitude, y:pos.coords.latitude})
			.then(function() { 
				recomputeMeter();
				var addressInput = document.querySelector('#address');
				addressInput.value = "my current location";
				setTimeout(addressInput.dispatchEvent.bind(addressInput, new Event('change')), 750);
			});
		});
	});
});


Promise.all([
	DOMContentLoadedPromise,
	loadNearbyProperties({x:-123.1207, y:49.2827}),
]).then(recomputeMeter);


function loadNearbyProperties(point) {
	searchCenter = point;
	return getJsonPromise('get', '/api/0.1/areaRent?around='+encodeURIComponent(JSON.stringify(point)))
	.then(function(data) { 
		nearbyProperties = data; 
	});
}



function recomputeMeter() {
	if(!nearbyProperties.length) { return; }
	
	var averageStep = 50;
	var weightedPrices = computeWeightedAverageRent();
	
	var minMaxWindow = 100 - Math.min(10, document.querySelectorAll('[cehaschanged]').length)*7;
	minNearbyRent = Math.min.apply(0, 
		weightedPrices
			.slice(0,minMaxWindow)
			.map(function(prop) { return parseInt(prop.value); })
	);
	rentMeter.minLabel = formatAsDollar(minNearbyRent);
	
	maxNearbyRent = Math.max.apply(0, 
		weightedPrices
			.slice(0,minMaxWindow)
			.map(function(prop) { return parseInt(prop.value); })
	);
	rentMeter.maxLabel = formatAsDollar(maxNearbyRent);
	
	var average = '' + averageStep*Math.round(1/averageStep * getWeightedAverage(weightedPrices));
	document.querySelector('#average-rent .rent').textContent = formatAsDollar(average);
}
function computeWeightedAverageRent() { //Gets property monthly rent and a weighting. Sorted from highest to lowest weight.
	return nearbyProperties
	.map(function(prop) {
		var weight = 1000/prop.distance; //Closer properties count more. One that's twice as close counts twice as much.
		var factors = 1;
		
		var bedrooms = parseInt(document.querySelector('[name="bedrooms"]').value);
		if(prop.bedrooms !== null && isFinite(bedrooms)) {
			weight /= Math.abs(prop.bedrooms - bedrooms) + 1;
			factors++;
		}
		
		var full_bath = parseInt(document.querySelector('[name="full bathrooms"]').value);
		if(prop.full_bathrooms !== null && isFinite(full_bath)) {
			weight /= Math.abs(prop.full_bathrooms - full_bath) + 1;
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
			value: parseInt(prop.monthly_rent), 
			weight: weight,
			factors: factors,
		};
	})
	.sort(function(a,b) { return b.weight - a.weight; });
}
function getWeightedAverage(weightedValues) {
	if(!weightedValues.length) { return 0; }
	var valueAccum = 0, weightAccum = 0;
	weightedValues.forEach(function(weightedValue) {
		valueAccum += weightedValue.value * weightedValue.weight;
		weightAccum += weightedValue.weight;
	});
	return valueAccum / weightAccum;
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
		ms: 600,
		dest: (rent - minNearbyRent) / (maxNearbyRent - minNearbyRent),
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