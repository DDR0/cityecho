/* eslint-env browser */
/* global Promise, google, moment, debounce, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, store, renderFromTemplate, parseQueryUrl, getJsonPromise, toggleNaturalHeight, Pikaday, parseJsonOrElse, getImageUrl */
"use strict";

var rentMeter = { 
	context: null,
	color: '#e78382',
	title: 'rent-o-pedia',
	subtitle: 'powered by cityecho',
	percentage: 0,
	barValue: '$0',
	minLabel: '$0',
	maxLabel: '$5,000',
};

var progressMeter = { 
	context: null,
	color: '#f0ce98',
	title: 'accuracy',
	subtitle: '',
	percentage: 1/2.5 - 0.2,
	barValue: '',
	minLabel: 'low',
	maxLabel: 'high',
};

function tweenAttr(cfg) { //{obj, attr, ms, dest[, ease]} - Make sure not to animate the same property twice at the same time.
	if(cfg.obj[cfg.attr] === Math.max(0, Math.min(cfg.dest, 1))) { return; } //Keep the arrow still when returning from step 4 to step 3, the 1.0 mark on the scale, on the rent-o-pedia step guage.
	cfg.ms = Math.max(cfg.ms, 1000/60); //Animate at least one frame; otherwise, the target value is never set.
	var steps = cfg.ms/(1000/60);
	var start = cfg.obj[cfg.attr];
	var attrStep = (cfg.dest - start) / steps;
	
	cfg.ease = cfg.ease || function(t) { return t; };
	for(var step = 1; step <= steps; step++) {
		window.setTimeout(function(step) {
			cfg.obj[cfg.attr] = start + attrStep * cfg.ease(step/steps)*steps;
		}.bind(0,step), cfg.ms/steps*step);
	}
}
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

DOMContentLoadedPromise.then(_goToStep.bind(0, true, parseInt(window.location.hash.slice(1))));

window.addEventListener('hashchange', function(event) {
	_goToStep(false, parseInt(window.location.hash.slice(1)));
});

function _goToStep(instant, step) {
	if(!isFinite(step)) { return; } //no location hash; take no action
	
	document.querySelector('#progress-counter').textContent = Math.min(step, 3)+'/3';
	tweenAttr({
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
		tweenAttr({
			obj: rentMeter, 
			attr: 'percentage', 
			ms: 600, //TODO: Debounce this.
			dest: rent / 5000,
			ease: ease.outElastic,
		});
		rentMeter.barValue = '$'+rent;
	});
	
	var streetAddressSearchInput = document.querySelector('#address');
	var streetAddressAutocomplete = new google.maps.places.Autocomplete(streetAddressSearchInput, { types: ['address'] });
	//streetAddressAutocomplete.addListener('place_changed', storeNewPlaceData);
});

//Set up listeners for automatic advancement of the step.
DOMContentLoadedPromise.then(function() {
	//For each row, when an input is defocussed, check if all inputs in the row are filled before advancing.
});