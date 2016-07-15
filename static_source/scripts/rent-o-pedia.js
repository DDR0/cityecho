/* eslint-env browser */
/* global Promise, google, moment, debounce, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, store, renderFromTemplate, parseQueryUrl, getJsonPromise, toggleNaturalHeight, Pikaday, parseJsonOrElse, getImageUrl */
"use strict";

var cycle = 0;

DOMContentLoadedPromise.then(function() {
	var rentMeter = { 
		context: document.querySelector('#rent-o-meter').getContext('2d'), 
		color: '#e78382',
		title: 'rent-o-pedia',
		subtitle: 'powered by cityecho',
		travel: 0.55,
		barValue: '$900',
	};
	var progressMeter = { 
		context: document.querySelector('#progress-o-meter').getContext('2d'), 
		color: '#f0ce98',
		title: 'progress',
		subtitle: '',
		travel: 0.25,
		barValue: '',
	};
	
	requestAnimationFrame(function scheduleDrawMeter() {
		requestAnimationFrame(scheduleDrawMeter);
		drawMeter(rentMeter);
		drawMeter(progressMeter);
		cycle++;
	});
});

var fontSize = /[\d\.]*?px/;
function drawMeter(cfg) {
	var c = cfg.context;
	var canvas = c.canvas;
	var boundingBox = canvas.getClientRects()[0];
	canvas.width = boundingBox.width*devicePixelRatio||2, canvas.height = boundingBox.height*devicePixelRatio||2; //for high-dpi screens
	var style = getComputedStyle(canvas);
	
	var s = Math.min(canvas.width, canvas.height)/100; //scale - using c.scale distorts the pen width, but we want a hairline
	var rating = (Math.sin(cycle/60)+1)/2;
	var $min = 400+100*Math.cos(cycle/100);
	var $max = $min + 2000;
	
	c.save();
	
	c.translate(canvas.width/2,canvas.height/2); //center 0,0
	c.scale(1,-1);
	
	//subtitle
	c.fillStyle = 'white';
	c.textAlign = 'center';
	c.font = 'bold ' + (s*4)+'px ' + style.fontFamily;
	
	c.scale(1,-1);
	c.fillText(cfg.subtitle, 0,-5*s);
	c.scale(1,-1);
	
	//title
	c.shadowColor = 'rgba(0, 0, 0, 0.4)';
	c.shadowOffsetY = 0.5*s;
	c.shadowBlur = 0.5*s;
	c.font = 'bold ' + (s*10)+'px ' + style.fontFamily;
	
	c.scale(1,-1);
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
	
	//needle text
	c.font = 'bold ' + (s*5)+'px ' + style.fontFamily;
	c.fillStyle = 'white';
	c.scale(1,-1);
	c.translate(0,7.5*s);
	c.rotate(-Math.PI*(3/5)*(rating*2-1));
	c.translate(0,-51*s);
	c.fillText(cfg.barValue, 0, 0);
	c.scale(1,-1);
	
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



//Set up listeners for automatic advancement of the step.
DOMContentLoadedPromise.then(function() {
	//For each row, when an input is defocussed, check if all inputs in the row are filled before advancing.
});