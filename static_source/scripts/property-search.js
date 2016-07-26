/* eslint-env browser */
/* global Promise, google, moment, debounce, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, store, renderFromTemplate, parseQueryUrl, getJsonPromise, toggleNaturalHeight, Pikaday, parseJsonOrElse, getImageUrl */
"use strict";

var googleMap;
var availableMapMarkers = [];
var currentTabId = '';

var currentSearchId = function() {
	return parseQueryUrl().tab || 'new';
};

var myLoginId = function() {
	return store.get('my/login/id') || 'anonymous';
};


//Promise.resolve([{id:'unsaved-search-'+Math.random(), name:'Property Search'}]);
Promise.all([
	DOMContentLoadedPromise,
	getJsonPromise('get', '/api/0.1/myPropertySearches')
])
.then(loadTabs);
function loadTabs(promised) {
	var propertySearches = promised[1];
	
	store.set(
		'property-searches/by-owner/'+myLoginId(), 
		propertySearches.map(function(ps) { return ps.id; })
	);
	
	propertySearches.forEach(function(search) { 
		Object.keys(search).forEach(function(key) {
			store.set('property-search/'+search.id+/field/+key, search[key]);
		});
	});
	
	document.dispatchEvent(new Event('ceTabDataUpdated'));
}

document.addEventListener('ceTabDataUpdated', renderOrAddTabs);
function renderOrAddTabs() {
	if((store.get('property-searches/by-owner/'+myLoginId())||[]).length < 1) { addNewTab(); }
	renderTabBar();
}



//=============//
//   TAB BAR   //
//=============//

function renderTabBar() {
	var searchIds = store.get('property-searches/by-owner/'+myLoginId())||[];
	if(!searchIds.length) { return console.error('No properties listed, this UI can\'t ever be empty either! Aborting…'); } //Add new tab should have been called by now.
	
	var tabData = searchIds
		.map(function(id) { return store.find('property-search/'+id); })
		.filter(function(search) { return search; });
	console.log(tabData);
	if(searchIds.length != tabData.length) { console.error('Data Integrety Error: Some saved searches are missing.'); }
	
	var tabList = renderFromTemplate({targetId:'tab-list', templateId:'tab-list-template'}, tabData);
	
	var newTabLi = document.createElement('li');
	var newTabButton = document.createElement('button');
	newTabButton.textContent = '+';
	newTabLi.appendChild(newTabButton);
	tabList.appendChild(newTabLi);
	
	[].forEach.call(tabList.children, attachEventsToTab);
	newTabLi.addEventListener('click', addNewTab);
	
	//Initial selection of tab.
	var desiredTab = parseInt(parseQueryUrl(location.href).tab, 10) - 1 || 0;
	if(desiredTab < 0 || desiredTab >= tabList.children.length - 1) { desiredTab = 0; }
	tabList.children[desiredTab].setAttribute('selected', '');
	document.dispatchEvent(new Event('ceTabChange'));
}

function addNewTab() {
	var addNewTabButton = document.querySelector('#tab-list > li:last-child');
	var temporarySearchId = 'unsaved-search-'+Math.random();
	
	if(document.querySelector('[ce-id="new-search"]')) { return; } //Only create one new tab at a time.
	
	var newTab = renderFromTemplate(
		{templateId:'tab-list-template'}, 
		{id:loggedIn()?'new-search':temporarySearchId, name:'New Search'}
	);
	attachEventsToTab(newTab);
	
	(document.querySelector('[selected]')||{removeAttribute:function(){}}).removeAttribute('selected');
	newTab.setAttribute('selected', '');
	document.querySelector('#tab-list').insertBefore(newTab, addNewTabButton);
	
	var nameInput = newTab.querySelector('input');
	//The following is disabled until we make data with the new-tab search ID save to the tab ID as returned by propertySearch.
	//nameInput.focus(), nameInput.setSelectionRange(0, nameInput.value.length);
	//document.dispatchEvent(new Event('ceTabChange'));
	
	if(!loggedIn()) {
		store.set(
			'property-searches/by-owner/'+myLoginId(),
			(store.get('property-searches/by-owner/'+myLoginId())||[])
				.concat(temporarySearchId)
		);
		store.set('property-search/'+temporarySearchId+'/field/id', temporarySearchId);
		store.set('property-search/'+temporarySearchId+'/field/name', 'New Search');
		readyTab();
	} else {
		getJsonPromise('post', '/api/0.1/propertySearch', {}).then(readyTab);
	}
	
	function readyTab(r) {
		var element = document.querySelector('[ce-id="new-search"]');
		r && element.setAttribute('ce-id', r.id);
		document.dispatchEvent(new Event('ceTabChange'));
		nameInput.focus(), nameInput.setSelectionRange(0, nameInput.value.length);
	}
}

function attachEventsToTab(li) {
	var name = li.querySelector('input');
	var close = li.querySelector('button');
	
	if(!name) { return; } //Last li is the '+' button, which is handled elsewhere.
	
	li.addEventListener('mousedown', function(event) {
		if(li.hasAttribute('selected')) { return true; }
		
		li.parentElement.querySelector('[selected]').removeAttribute('selected');
		li.setAttribute('selected', '');
		document.dispatchEvent(new Event('ceTabChange'));
		
		event.stopPropagation();
		event.preventDefault();
		return false;
	});
	
	close.addEventListener('click', function(event) {
		event.stopPropagation();
		event.preventDefault();
		
		if(li.getAttribute('ce-id') === 'new-search') { return false; } //Don't close a new tab, in the process of being created.
		
		if(li.hasAttribute('selected')) {
			var nextTabToSelect = li.nextSibling;
			if(nextTabToSelect && nextTabToSelect.children.length < 2) { //Test if + button. I should have put this node somewhere else.
				nextTabToSelect = li.previousSibling;
			}
			if(nextTabToSelect && nextTabToSelect.children.length < 2) {
				nextTabToSelect = null;
			}
			if(!nextTabToSelect) {
				addNewTab();
			} else {
				nextTabToSelect.setAttribute('selected', '');
				document.dispatchEvent(new Event('ceTabChange'));
			}
		}
		li.remove();
		
		store.set(
			'property-searches/by-owner/'+myLoginId(),
			(store.get('property-searches/by-owner/'+myLoginId())||[])
				.filter(function(id) { return id != li.getAttribute('ce-id'); })
		);
		
		loggedIn() && getJsonPromise('delete', '/api/0.1/propertySearch?id='+li.getAttribute('ce-id'));
		
		return false;
	});
	
	close.addEventListener('mousedown', function(e) { e.stopPropagation(); }); //Prevent focus on click of close button.
	
	document.addEventListener('ceTabChange', name.blur.bind(name));
	
	name.addEventListener('mousedown', function(event) {
		if(!li.hasAttribute('selected')) { return true; }
		
		event.stopPropagation();
		return false;
	});
	
	name.addEventListener('change', saveDirectField.bind(0, name, false));
	
}



//===========//
//   PANES   //
//===========//

document.addEventListener('ceTabChange', updateFilterPane);
function updateFilterPane() {
	currentTabId = document.querySelector('#tab-list > [selected]').getAttribute('ce-id');
	
	filter();
	
	
	var currentTabData = store.find('property-search/'+currentTabId);
	//TODO: This isn't updated by changes made to the tab while the page is loaded, so tabbing away always appears to reset the tab until the page is updated.
	
	[].forEach.call(document.querySelectorAll('.input-row'), function(inputRow) {
		if(inputRow.querySelector('script')) {
			var pane = renderFromTemplate({
				target: inputRow.querySelector('.inputs'), 
				template: inputRow.querySelector('script'),
			}, currentTabData);
			[].forEach.call(pane, function(child) {
				
				var dateInputs = child.querySelectorAll('input[type=pikadate]');
				[].forEach.call(dateInputs, function(dateInput) {
					dateInput.pikaday = new Pikaday({ 
						field: dateInput, 
						minDate: new Date(), 
						numberOfMonths: 2,//+(innerWidth>1175),
					});
					dateInput.pikaday.setDate(dateInput.value);
				});	
				
				[].forEach.call(child.querySelectorAll('[category][field]'),
				function(input) {
					input.addEventListener('change', saveDirectField.bind(0, input, false));
					input.addEventListener('change', filter);
				});
			});
		}
	});
	
	rentRange.set({selected: {
		min: +currentTabData.min_monthly_rent || rentRange.state.range.min, 
		max: +currentTabData.max_monthly_rent || rentRange.state.range.max,
	}});	
}

//Takes an input element[, a flag to only save if the value is unsaved[, and a function to get the value of the element]] 
function saveDirectField(input, onlyIfUnsaved) {
	store.set('property-search/'+currentTabId+'/field/'+(input.getAttribute('field') || input.getAttribute('ce-field')), input.value);
	if(currentTabId === 'new') {
		input.setAttribute('status', 'unsaved');
	} else {
		if(onlyIfUnsaved && input.getAttribute('status') !== 'unsaved') { return; }
		if(!loggedIn()) { return; }
		
		var statusVersion = 1 + +input.getAttribute('status-version'); //In the case of a double-submit, only mark the field as saved after the last submitted save request has returned.
		input.setAttribute('status-version', statusVersion);
		
		input.setAttribute('status', 'pending');
		getJsonPromise('post', '/api/0.1/setSingleValue', {
			category: input.getAttribute('category') || input.getAttribute('ce-category'),
			field: input.getAttribute('field') || input.getAttribute('ce-field'),
			value: input.type === 'checkbox' ? input.checked : (+input.value) || input.value, //converts "10" to 10 but "10a" to "10a", which is different than parseFloat.
			id: currentTabId,
		}).then(function() {
			if(statusVersion === +input.getAttribute('status-version')) {
				input.setAttribute('status', 'saved'); 
			}
		});
	}
}

document.addEventListener('cePropertyDataUpdated', function loadMapMarkers() {	
	availableMapMarkers = (store.get('openListings')||[])
		.map(function(listingId) { return store.find('property/'+listingId+'/'); })
		.map(function(rental) {
			var marker = { //Airbnb probably uses google.maps.OverlayView
				map: null, //Filled in later if the marker is to be displayed on the map.
				optimized: false, //Markers sometimes have faint lines through them if optimization is enabled. I guess the browser is rendering the icons to tiles, and then displaying the tiles on the map. On high-dpi screens, this fails at the seams where the tiles meet because the browsers interpolate between the tile pixel (a solid colour, where our markers have been rendered) and transparent, the off-tile color.
				position: { 
					lat: +rental.location.x,
					lng: +rental.location.y,
				},
				ceMarkerData: rental,
				icon: null,
				ceShowImportantIcon: null,
				ceHighlight: null,
			};
			
			var googleMarker = new google.maps.Marker(marker);
			googleMarker.ceSetIcon = function(showImportantIcon, highlight) {
				drawMapMarker(marker, showImportantIcon, highlight);
				googleMarker.setIcon(marker.icon);
			};
			
			googleMarker.addListener('click', function() {
				window.location.href = '/property-details?id=' + rental.id;
			});
			googleMarker.addListener('mouseover', function() {
				googleMarker.ceSetIcon(undefined, true);
			});
			googleMarker.addListener('mouseout', function() {
				googleMarker.ceSetIcon(undefined, false);
			});
			
			googleMarker.ceSetMapIfChanged = function(newMap) {
				if(newMap !== marker.map) {
					marker.map = newMap;
					googleMarker.setMap(newMap);
				}
			};
			
			return googleMarker;
		});
		
	filter(); //Now that we've got map markers, run the initial filter on them. This usually displays everything.
});

var _mapsReady = false;
var _filterCalled = false;
document.addEventListener('googleMapsStarted', function() { //Delay filtering for google maps.
	_mapsReady = true;
	if(_filterCalled) { filter(); }
});
var filter = debounce(10, function filter() {
	_filterCalled = true;
	if(!_mapsReady) { return; }
	console.log('filtered data');
	
	var goal = [].reduce.call(document.querySelectorAll('#search-filter [field]'), function(accumulator, inputElement) {
		var inputVal = inputElement.pikaday;
		if(inputVal === undefined) { inputVal = inputElement.checked; }
		if(inputVal === undefined) { inputVal = inputElement.value; }
		accumulator[inputElement.getAttribute('field')] = inputVal;
		return accumulator;
	}, {});
	
	if(!goal.start_date) { return; }
	
	var ratings = availableMapMarkers.map(function getWeight(marker) {
		var weight = 0;
		var list = marker.ceMarkerData;
		
		//over/under: -10pt/day the range does not overlap by, save for the first day which is only -5.
		var list_available_on = moment(list.available_on, 'YYYY-MM-DD');
		if(!list_available_on.isValid()) { list_available_on = moment(); }
		var goal_start_date = goal.start_date.getDate() ? goal.start_date.getMoment() : moment(); //Order of moment creation is important, since it defaults to 'now'.
		var list_available_until = moment(list.available_on, 'YYYY-MM-DD');
		if(!list_available_until.isValid()) { list_available_until = moment(list_available_on).add(2, 'weeks'); }
		var missedTargetByDays = Math.min(
			0, 
			goal_start_date.diff(list_available_on, 'days'), 
			list_available_until.diff(goal_start_date, 'days')
		);
		if(goal.end_date.getDate() && missedTargetByDays < 0) {
			var goal_end_date = goal.end_date.getMoment();
			Math.min(
				missedTargetByDays,
				goal_end_date.diff(list_available_on, 'days'), 
				list_available_until.diff(goal_end_date, 'days')
			);
		}
		weight += missedTargetByDays*10;
		if(missedTargetByDays < 0) { weight += 5; }
		
		//under: -20pt/bedroom.
		weight += Math.min(list.bedrooms|0 - goal.bedrooms|0, 0) * 20;
		
		//under: -10pt/full_bathroom.
		weight += Math.min(list.full_bathrooms|0 - goal.full_bathrooms|0, 0) * 10;
		
		//under: -5pt/half_bathroom. Excess full_bathrooms count as half_bathrooms.
		weight += Math.min(list.half_bathrooms|0 - goal.half_bathrooms|0 + Math.max(list.full_bathrooms|0 - goal.full_bathrooms|0, 0), 0) * 5;
		
		//space type mismatch: -20pt.
		weight -= 20 * !!goal[{
			'entire place': 'space_house', 
			'private entrance': 'space_apartment', 
			'shared entrance': 'space_townhouse',
		}[list.type_of_space]];
		
		//over/under: Exponentiated function based on how far we're missing the target. For example, a $50 miss at $500 incurs ~15pt penalty, while the same miss at $3000 incurs less than 1pt - a $300 miss would be required to incur the same 15pt penalty.
		if(+list.monthly_rent < rentRange.state.selected.min) {
			weight -= Math.pow((rentRange.state.selected.min - +list.monthly_rent) / list.monthly_rent * 50, 1.75); } 
		if(+list.monthly_rent > rentRange.state.selected.max) {
			weight -= Math.pow((+list.monthly_rent - rentRange.state.selected.max) / list.monthly_rent * 50, 1.75); } 
		
		//home type mismatch: -20pt.
		weight -= 20 * !!goal[{
			'apartment': 'bldg_apartment', 
			'house': 'bldg_house', 
			'townhouse': 'bldg_townhouse',
		}[list.type_of_rental]];
		
		//home type mismatch: -10pt.
		weight -= 10 * !!goal[{
			'unfurnished': 'unfurnished', 
			'partly': 'partly_furnished', 
			'fully': 'fully_furnished',
		}[list.type_of_rental]];
		
		//+1pt for each surrounding that matches true.
		parseJsonOrElse(list.near, []).forEach(function(near) {
			weight += 1 * !!goal[near];
		});
		
		//+3pt if enough parking spots.
		weight += 3 * !!(goal.parking_spots.length && +goal.parking_spots >= +list.parking_spots);
		
		//+1pt on the off chance parking types match - this should probably be improved to an 'at least this secure' level sort of thing.
		weight += 1 * !!(goal.parking_type && goal.parking_type === list.parking_type);
		
		//+pts for matching amenities
		weight += 4 * !!(goal.laundry && goal.laundry === list.laundry);
		weight += 4 * !!(goal.dishwasher && goal.dishwasher === list.dishwasher);
		weight += 2 * !!(goal.yard && goal.yard === list.yard);
		weight += 3 * !!(goal.kitchen && goal.kitchen === list.kitchen);
		weight += 1 * !!(goal.fireplace && goal.fireplace === list.fireplace);
		weight += 1 * !!(goal.gym && goal.gym === list.gym);
		weight += 1 * !!(goal.pool && goal.pool === list.pool);
		weight += 1 * !!(goal.hot_tub && goal.hot_tub === list.hot_tub);
		weight += 2 * !!(goal.patio_or_balcony && goal.patio_or_balcony === list.patio_or_balcony);
		
		//+pts for matching lifestyle choices
		weight += 5 * !!(goal.pets_allowed && goal.pets_allowed === list.pets_allowed);
		weight += 3 * !!(goal.roommate_ok && goal.roommate_ok === list.roommate_ok);
		weight += 10 * !!(goal.smoking_allowed_inside && goal.smoking_allowed_inside === list.smoking_allowed_inside);
		weight += 1 * !!(goal.home_office && goal.home_office === list.home_office);
		weight += 10 * !!(goal.wheelchair_accessible && goal.wheelchair_accessible === list.wheelchair_accessible);
		weight += 1 * !!(goal.telecom_wifi && goal.telecom_wifi === list.telecom_wifi);
		weight += 1 * !!(goal.airbnb_ok && goal.airbnb_ok === list.airbnb_ok);
		weight += 3 * !!(goal.parties_ok && goal.parties_ok === list.parties_ok);
		weight += 1 * !!(goal.smart_home && goal.smart_home === list.smart_home);
		weight += 1 * !!(goal.green_building && goal.green_building === list.green_building);
		weight += 2 * !!(goal.professional_manager && goal.professional_manager === list.professional_manager);
		weight += 1 * !!(goal.professional_caretaker && goal.professional_caretaker === list.professional_caretaker);
		weight += 10 * !!(goal.seniors_only && goal.seniors_only === list.seniors_only);
		
		weight += 5 * !!(goal.lease_length_months && +goal.lease_length_months === +list.lease_length_months);
		weight += 1 * !!(goal.payment_mode && goal.payment_mode === list.payment_mode);
		
		//+1pt for each surrounding that matches true.
		parseJsonOrElse(list.included_in_rent, []).forEach(function(included, iteration, included_in_rent) {
			var all_inclusive = included_in_rent.indexOf('all inclusive') >= 0;
			weight += 1 * (all_inclusive || !!goal[{
				'wifi': 'rent_includes_wifi',
				'hot water': 'rent_includes_hot_water',
				'heating': 'rent_includes_heating',
				'gas': 'rent_includes_gas',
				'electricity': 'rent_includes_electricity',
			}[included]]);
		});
		
		return {marker:marker, weight:weight};
	}).sort(function(a,b) {
		switch(true) {
			case a.weight > b.weight: return -1;
			case a.weight===b.weight: return  0;
			case a.weight < b.weight: return +1;
		}
	});
	
	var minResultsToDisplay = 25;
	var resultsDisplayed = 0;
	ratings.forEach(function(rating, i) {
		if(i < minResultsToDisplay || rating.weight > -30) {
			resultsDisplayed++;
			rating.marker.ceSetIcon(i < 2);
			rating.marker.ceSetMapIfChanged(googleMap);
		} else {
			rating.marker.ceSetMapIfChanged(null);
		}
	});
	
	renderFromTemplate({
		targetId: 'property-tiles',
		templateId: 'property-tile-template',
	}, ratings
		.slice(0,resultsDisplayed)
		.map(function(rating) { 
			var dat = rating.marker.ceMarkerData;
			dat.ratingNumber = dat.rating === null ? 0 : dat.rating;
			dat.ratingText = dat.rating === null ? 'no rating' : dat.rating/2+' stars';
			dat.rentText = '$' + dat.monthly_rent.split('.')[0] + ' / Mo';
			dat.imgUrl = getImageUrl(dat.owner_account_id, dat.picture_id);
			return dat;
		})
	);
});

function drawMapMarker(marker, showImportantIcon, highlight) {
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
	if(!newState) { return; }
	
	var c = document.createElement('canvas').getContext('2d');
	
	c.font = numberFont; //12px sans, explicitly scaled for the high dpi canvas.
	c.canvas.width = c.measureText('$'+parseInt(marker.ceMarkerData.monthly_rent)).width + marker.ceShowImportantIcon*15 + 15*2;
	c.canvas.height = height + height/5;
	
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
	c.fillStyle = marker.ceHighlight ? '#f67' : '#e56';
	c.fill();
	c.shadowBlur = 0;
	
	//Pin Text
	c.fillStyle = '#fff';
	c.font = numberFont;
	c.fillText('$'+parseInt(marker.ceMarkerData.monthly_rent), 15, 35);
	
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



//======================//
//   RENT RANGE INPUT   //
//======================//

function maxOpenListing() {
	return (store.get('openListings')||[])
		.map(function(propertyId) { return parseFloat(
			store.get('property/'+propertyId+'/field/monthly_rent') 
		); })
		.reduce(function(maxSoFar, val) { 
			return maxSoFar < val ? val : maxSoFar; 
		}, 2500);
}
function minOpenListing() {
	return (store.get('openListings')||[])
		.map(function(propertyId) { return parseFloat(
			store.get('property/'+propertyId+'/field/monthly_rent') 
		); })
		.reduce(function(minSoFar, val) { 
			return minSoFar > val ? val : minSoFar; 
		}, 500);
}
function binOpenListings(cfg) {
	var listingRents = (store.get('openListings')||[])
		.map(function(propertyId) { return parseFloat(
			store.get('property/'+propertyId+'/field/monthly_rent') 
		); });
	var bins = new Array(cfg.bins);
	for(var i=0; i<cfg.bins; i++) { bins[i]=0; }
	var maxBin = 0;
		
	listingRents.forEach(function(rent) {
		var bin = Math.floor((rent-cfg.start)/(cfg.end-cfg.start)*cfg.bins);
		if(bin<0) { bin=0; }
		if(bin>=cfg.bins) { bin=cfg.bins-1; }
		++bins[bin];
		if(bins[bin]>maxBin) { maxBin=bins[bin]; }
	});
	
	return bins.map(function(bin) { return bin/maxBin; });
}

var rentRange = (function() {
	var baselineAtPercent = 0.60;
	var padding = 50;
	var barHeight = 35;
	
	var minRange = minOpenListing();
	var maxRange = maxOpenListing();
	
	var state = {
		range: {min:minRange, max:maxRange},
		selected: {min:minRange, max:maxRange}, //defineProperty here, so if they're changed they're propagated to the canvas element and the change event is fired.
		bars: binOpenListings({start:minRange, end:maxRange, bins:15}), //[0, 0, 0, 0, 14, 24, 32, 35, 32, 39, 34, 25, 16, 12, 0],
		context: null,
	};
	
	//Helper functions to get and set the slider positions in css pixel coordinates. They are actually based on state.selected value, so the math is a bit hairy.
	function getSliderPosition(key) {
		return ((state.selected[key] - state.range.min) / (state.range.max - state.range.min) * (state.context.canvas.clientWidth*2 - padding*2) + padding) / 2;
	}
	
	var saveRentRangeMin = debounce(500, function() { saveDirectField(document.getElementById('rent-range-min')); });
	var saveRentRangeMax = debounce(500, function() { saveDirectField(document.getElementById('rent-range-max')); });
	function setSliderPosition(key, cssPxOffset) {
		function $fromPx(px) {
			return (px*2 - padding) / (state.context.canvas.clientWidth*2 - padding*2) * (state.range.max - state.range.min) + state.range.min;
		}
		
		var originalMin = state.selected.min;
		var originalMax = state.selected.max;
		
		state.selected[key] = Math.round($fromPx(cssPxOffset)/50)*50;
		
		//rules
		if(key === 'max') {
			state.selected.min = Math.min(state.selected.min, state.selected.max-100);
			state.selected.max = Math.max(state.selected.min+100, state.selected.max);
		} else {
			state.selected.max = Math.max(state.selected.min+100, state.selected.max);
			state.selected.min = Math.min(state.selected.min, state.selected.max-100);
		}
		
		state.selected.min = Math.max(state.selected.min, state.range.min);
		state.selected.min = Math.min(state.selected.min, state.range.max-100);
		state.selected.max = Math.min(state.selected.max, state.range.max);
		state.selected.max = Math.max(state.selected.max, state.range.min+100);
		
		originalMin !== state.selected.min && saveRentRangeMin();
		originalMax !== state.selected.max && saveRentRangeMax();
		
		return originalMin !== state.selected.min || originalMax !== state.selected.max;
	}
	
	function set(values) {
		Object.keys(values).forEach(function(key) {
			if(!state.hasOwnProperty(key)) throw new Error('unknown state property: ' + key);
			state[key] = values[key];
		});
		render();
		filter();
	}
	
	function render() {
		if(state.context === null) return;
		var c = state.context;
		
		//DRAW BINNED GRAPH
		//Set the internal w/h double the measured w/h, to work with highDPI screens.
		var width = c.canvas.width = c.canvas.clientWidth*2;
		var height = c.canvas.height = c.canvas.clientHeight*2;
		
		var baseline = Math.round(height * baselineAtPercent) + 0.5;
		var numBars = state.bars.length;
		var barWidth = (width - padding*2) / numBars;
		
		c.beginPath();
		c.moveTo(padding, baseline);
		for(var bar = 0; bar < numBars; bar++) {
			c.lineTo(padding + Math.round(bar*barWidth) + 0.5, baseline - state.bars[bar]*barHeight),
			c.lineTo(padding + Math.round(bar*barWidth) + barWidth + 0.5, baseline - state.bars[bar]*barHeight);
		}
		c.lineTo(padding + numBars*barWidth + barWidth, baseline+state.bars[numBars]*barHeight);
		c.lineTo(padding + (numBars-1)*barWidth + barWidth, baseline); //Why is there a -1 needed here?
		
		c.strokeStyle = '#979797', c.lineWidth = 2;
		c.fillStyle = '#d8d8d8';
		c.fill(), c.stroke();
		
		//DRAW SLIDER PATH
		var minSlider = getSliderPosition('min') * 2;
		var maxSlider = getSliderPosition('max') * 2;
		
		
		c.beginPath();
		c.moveTo(padding, baseline);
		c.lineTo(minSlider, baseline);
		c.strokeStyle = '#979797', c.lineWidth = 6;
		c.stroke();
		
		c.beginPath();
		c.moveTo(minSlider, baseline);
		c.lineTo(maxSlider, baseline);
		c.strokeStyle = '#fc5a6e', c.lineWidth = 6;
		c.stroke();
		
		c.beginPath();
		c.moveTo(maxSlider, baseline);
		c.lineTo(width-padding, baseline);
		c.strokeStyle = '#979797', c.lineWidth = 6;
		c.stroke();
		
		//DRAW SLIDERS
		c.strokeStyle = '#979797', c.lineWidth = 2;
		c.fillStyle = '#ffffff';
		
		c.beginPath();
		c.arc(minSlider,baseline, 18, 0, Math.PI*2);
		c.fill(), c.stroke();
		
		c.beginPath();
		c.arc(maxSlider,baseline, 18, 0, Math.PI*2);
		c.fill(), c.stroke();
		
		//DRAW TEXT
		c.fillStyle = '#979797';
		c.font = "24px sans"; //12px sans, explicitly scaled for the high dpi canvas.
		
		var minTextWidth = c.measureText('$$'+state.selected.min).width; //Center the _number_, without taking into account the $.
		c.fillText('$'+state.selected.min,       padding - minTextWidth/2, baseline+50);
		
		var maxTextWidth = c.measureText('$$'+state.selected.max).width; //Center the _number_, without taking into account the $.
		c.fillText('$'+state.selected.max, width-padding - maxTextWidth/2, baseline+50);
	}
	
	function setSliderPositionFromOffset(offsetX, offsetY) {
		var minSlider = getSliderPosition('min');
		var maxSlider = getSliderPosition('max');
		
		var minSliderDist = Math.abs(offsetX - minSlider);
		var maxSliderDist = Math.abs(offsetX - maxSlider);
		var closerSlider = minSliderDist < maxSliderDist ? 'min' : 'max';
		
		if(setSliderPosition(closerSlider, offsetX)) {
			render();
			filter();
		}
	}
	
	function handleTo(event) {
		if(event.offsetX === undefined) {
			event.offsetX = event.clientX - event.target.getBoundingClientRect().left;
			event.offsetY = event.clientY - event.target.getBoundingClientRect().top;
		}
		
		var handleRadius = 9; //css px
		var baseline = state.context.canvas.height/2*baselineAtPercent;
		
		state.context.canvas.style.cursor = Math.min(
			Math.sqrt(Math.pow(Math.abs(getSliderPosition('min') - event.offsetX), 2) + Math.pow(Math.abs(baseline - event.offsetY), 2)),
			Math.sqrt(Math.pow(Math.abs(getSliderPosition('max') - event.offsetX), 2) + Math.pow(Math.abs(baseline - event.offsetY), 2))
		) < handleRadius ? 'pointer' : 'auto';
		
		if(event.buttons === undefined) { event.buttons = event.which; } //Workaround for Safari not giving us buttons. Makes rent range input slider movable.
		if(!event.buttons) return;
		
		//2016-05-00 DDR: This felt loose; disabled.
		//if(handleRadius < Math.abs(baseline - event.offsetY)) return; //Abort if mouse was more than 15px away from the red bar, not targeting us.
		
		setSliderPositionFromOffset(event.offsetX, event.offsetY);
		
		event.stopPropagation(); 
		event.preventDefault();
	}
	
	var touchStartedPositions = [];
	function handleTouch(event) {
		if(!event.touches) { return; }
		if(event.cancelable === false) { return; }
		
		//Record the starting point of a touch, so we don't swallow events on scroll upward. It is assumed that a touch which doesn't start here, won't end up here.
		if(event.type === 'touchstart') {
			[].forEach.call(event.touches, function(touch) {
				touchStartedPositions[touch.identifier] = touch;
			});
			return true; //Don't prevent the default event, we may need it later to start vertically scrolling. We'll swallow horizontal scrolls on this widget otherwise.
		}
		
		var isVerticalScroll = [].reduce.call(event.touches, function(accum, touch) {
			var scrollRatio = Math.abs(
				(touch.screenX - touchStartedPositions[touch.identifier].screenX)
				/ (touch.screenY - touchStartedPositions[touch.identifier].screenY)
			);
			var scrollDist = Math.max(
				Math.abs(touch.screenX - touchStartedPositions[touch.identifier].screenX), 
				Math.abs(touch.screenY - touchStartedPositions[touch.identifier].screenY)
			);
			
			if(scrollDist < 15) { 
				return accum; 
			} else { 
				return scrollRatio < 1; 
			}
		}, null);
		console.log(event.touches.length, isVerticalScroll);
		
		if(isVerticalScroll === null) {
			event.preventDefault(); event.stopPropagation(); return false;	
		} else if(isVerticalScroll === false) {
			[].forEach.call(event.touches, function(touch) { //Mock up a mouse event from the touch event.
				event.clientX = touch.clientX, event.clientY = touch.clientY;
				event.buttons = 1 + touch.identifier;
				handleTo(event);
			});
			event.preventDefault(); event.stopPropagation(); return false;
		} else if(isVerticalScroll === true) {
			return true;
		}
	}
	
	return { set:set, render:render, handleTo:handleTo, handleTouch:handleTouch, state:state, };
})();

DOMContentLoadedPromise.then(function() {
	var canvas = document.getElementById('rent-range');
	rentRange.set({ context: canvas.getContext('2d') });
	canvas.addEventListener('mousedown', rentRange.handleTo);
	canvas.addEventListener('mousemove', rentRange.handleTo);
	canvas.addEventListener('touchstart', rentRange.handleTouch);
	canvas.addEventListener('touchmove', rentRange.handleTouch);
	window.addEventListener('resize', rentRange.render);
	
	Object.defineProperty(document.getElementById('rent-range-min'), 'value', {
		get: function() { return rentRange.state.selected.min; },
		set: function(val) { 
			rentRange.state.selected.min = +val, rentRange.render(); 
		},
	});
	Object.defineProperty(document.getElementById('rent-range-max'), 'value', {
		get: function() { return rentRange.state.selected.max; },
		set: function(val) { 
			rentRange.state.selected.max = +val, rentRange.render(); 
		},
	});
});



GoogleMapLoadedPromise.then(function() {
	//Use the native grab cursor if available.
	var nativeGrab = function() {
		var a = document.createElement('a');
		a.style.cursor = 'grabbing';
		return a.style.cursor === 'grabbing';
	}();
	
	googleMap = new google.maps.Map(document.getElementById('search-results-map'), {
		center: { lat:49.2827, lng:-123.1207 },
		zoom: 14,
		draggableCursor: nativeGrab?'grab':undefined, //The default cursor is really tiny here.
		draggingCursor: nativeGrab?'grabbing':undefined,
	});
	
	document.dispatchEvent(new Event('googleMapsStarted'));
});



DOMContentLoadedPromise.then(function() {
	[].forEach.call(document.querySelectorAll('.input-row .toggle-rows'), function(toggleRowButton) {
		toggleRowButton.addEventListener('mousedown', function() {
			toggleNaturalHeight(toggleRowButton.parentElement.querySelector('.inputs'));
		});
	});
	
	var toggleFilters = document.querySelector('#toggle-filters');
	toggleFilters.addEventListener('click', function() {
		toggleNaturalHeight(document.querySelector('#more-filters'));
		toggleFilters.setAttribute('expanded', +!+toggleFilters.getAttribute('expanded'));
	});
});



//=======================//
//   SEARCH DATA LOGIC   //
//=======================//

function loadProperties(properties) {
	store.set('openListings', properties.map(function(p) {return p.id;}));
	
	properties.forEach(function(property) {
		Object.keys(property).forEach(function(key) {
			store.set('property/'+property.id+'/field/'+key, property[key]);
		});
	});
	
	document.dispatchEvent(new Event('ceTabDataUpdated')); 
	document.dispatchEvent(new Event('cePropertyDataUpdated')); 
}

Promise.all([
	DOMContentLoadedPromise,
	getJsonPromise('get', '/api/0.1/openListings')
])
.then(function(res) { return res[1]; })
.then(loadProperties);

document.addEventListener('ceGeneralUpdate', function() {
	//getJsonPromise('get', '/api/0.1/openListings').then(loadProperties);
	//getJsonPromise('get', '/api/0.1/myPropertySearches').then(loadTabs);
	window.location.reload();
});