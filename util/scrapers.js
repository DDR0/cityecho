// ==UserScript==
// @name         Scraper
// @namespace    http://cityecho.ca/
// @version      13
// @description  try to take over the world!
// @author       DDR
// @match        http://24.86.8.8:8002/*
// @match        https://renthello.com/*
// @match        https://*.craigslist.ca/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
/* eslint-env browser, es6 */
/* global $ jQuery */

"use strict";
var ceDryRun = false;

var currentWebsite = ([{ 
		url: /renthello\.com/, 
		selector: '#listing-load .brief-listings', 
		setup: rentHelloSetup,
	},{ 
		url: /craigslist\.ca\/search/, 
		selector: '#sortable-results .row', 
		setup: craigslistIndexSetup,
	},{ 
		url: /craigslist\.ca\/.*?\/[0-9]{10}/, 
		selector: '.body', 
		setup: function() { return Promise.resolve(); },
	},{ 
		url: /kijiji\.ca/, 
		selector: '.container-results', 
		setup: function() { return Promise.resolve(); },
	},{ 
		url: /padmapper\.com/, 
		selector: '.list-container > .listings-container', 
		setup: padmapperXHRScrape,
	}]
	.find(function(availableProperties) { 
		return location.href.match(availableProperties.url);
	})||{});
if(!currentWebsite.selector) { throw new Error('unrecognised page ' + location.href); }

currentWebsite.setup()
.then(scrape)
.catch(function(e) { console.error('general error', e); })
.then(wait(6+Math.random()*4)) //Wait a moment after all the network requests are done, try to be at least a /bit/ inconspicuous. This is not to let the network requests finish; they all get resolved in the previous step.
.then(goToNextDestination);


function rentHelloSetup() {
	return poll(10, function() { 
		return document.querySelectorAll('.brief-listings').length > 15; })()
	.then(wait(1))
	.then(function() { document.querySelector('#listing-load').scrollTop = 9999; }) //scroll down, load some more
	.then(poll(10, function() { return document.querySelectorAll('.brief-listings').length > 30; }))
	.then(wait(1))
	.then(function() { document.querySelector('#listing-load').scrollTop = 9999; }) 
	.then(poll(10, function() { return document.querySelectorAll('.brief-listings').length > 45; }))
	.then(wait(1));
}



function craigslistIndexSetup() {
	//Reset the search by going back to the start page.
	if(location.href === 'https://vancouver.craigslist.ca/search/apa' || location.href === 'https://vancouver.craigslist.ca/search/van/apa') { 
		console.log('starting new craigslist scraping session');
		sessionStorage.clear();
	}
	
	if(!numDestinations()) { //This relies on the scraper *not* ending up on this page.
		pushDestination(location.href+'?s=100'); //the next two pages of apartment listings
		pushDestination(location.href+'?s=200');
	}
	
	[].forEach.call(document.querySelectorAll('.result-title'), 
		function(a) { pushDestination(a.href); });
	
	return Promise.resolve();
}



function padmapperXHRScrape() {
	//document.querySelectorAll('.list-container > .listings-container > .listing-preview').length
	$('.list-view-button').trigger('click');
	var listLength = 0;
	var currentListLength = function() { return document.querySelectorAll('.list-container > .listings-container > .listing-preview').length; };
	var listHasIncreased = poll(5, function() { return currentListLength() > listLength; });
	var increaseList = function() {
		listLength = currentListLength();
		document.querySelector('.list-container').scrollTop = 999999;
	};
	
	var loadingList = poll(5, function() { 
		return currentListLength() > 15; })();
	
	for (var i = 0; i < 1; i++) {
		loadingList = loadingList
			.then(function() { console.log('loading…'); })
			.then(increaseList)
			.then(listHasIncreased)
			.then(wait(Math.random()))
			.catch(function(e) { if(e.message !== 'timeout') { throw e; } });
	}
	
	return loadingList
	.then(function() {
		var listingPreviews = document.querySelectorAll(currentWebsite.selector + ' > .listing-preview > a');
		var listingIds = 
			[].filter.call(listingPreviews, function(preview) { 
				var match = (preview.href||'').match(/padmapper\.com\/listings\/([0-9]+)/);
				return match ? match[1] : match; })
			.map(function(previewLink) {
				var padmapperId = previewLink.parentElement.className.match(/([0-9]+)/);
				return padmapperId ? padmapperId[0] : padmapperId; })
			.filter(function(x) { return x; });
		return listingIds;
	})
	.then(function(ids) { return new Promise(function(resolve, reject) {
		$.ajax({
			type: 'POST',
			url: '/pullListingsForCache.php?getBuilding=true',
			success: resolve,
			error: reject,
			dataType: 'json',
			processData: false,
			contentType: 'application/x-www-form-urlencoded; charset=UTF-8',
			data:'ids=' + ids.join('%2C'),
		});
	}); });
}



function goToNextDestination() {
	var destinations = JSON.parse(sessionStorage.ceDestinations||'[]');
	var dest = destinations.shift();
	
	if(ceDryRun) {
		console.log(`Next destination url is ${dest}, ${destinations.length} remaining.`);
	} else {
		sessionStorage.ceDestinations = JSON.stringify(destinations);
		if(dest) { location.href = dest; }
	}
	
}

function pushDestination(dest) {
	var destinations = JSON.parse(sessionStorage.ceDestinations||'[]');
	destinations.push(dest);
	sessionStorage.ceDestinations = JSON.stringify(destinations);
}

function numDestinations() {
	return JSON.parse(sessionStorage.ceDestinations||'[]').length;
}



function poll(timeout, condition) {
	return function() {
		return new Promise(function(resolve, reject) {
			var loop = 0;
			test();
			
			function test() {
				var passed = false;
				try { passed = condition(); } catch(e) { console.info('condition error, retrying…', e); }
				if(passed) { return resolve(loop); }
				if(timeout*60 <= loop) { return reject(new Error('timeout')); }
				requestAnimationFrame(test);
				loop++;
			}
		});
	};
}

function wait(timeout) {
	return function() {
		return new Promise(function(resolve, reject) {
			setTimeout(resolve, timeout*1000);
		});
	};
}



function upload(url, data, _iteration) { return new Promise(function(resolve, reject) {
	if(ceDryRun) {
		console.log('ceDryRun: not sending data to server', data); 
		return resolve({id:1,exists:true});
	}
	
	_iteration |= 0;
	($.ajax||jQuery.ajax)({
		type: 'POST',
		url: url,
		data: JSON.stringify(data),
		success: resolve,
		error: reject,
		dataType: 'json',
	});
}); }



function scrape(initOutput) { //If init output, use that list instead of the current website selector list.
	var lastQuery = '';
	return [].forEach.call(initOutput || document.querySelectorAll(currentWebsite.selector), function(listing, i) {
		var queries = [];
		var q = function(query) {
			var elem = (initOutput ? 
				document.querySelector(currentWebsite.selector) : 
				listing).querySelector(query);
			if(elem) { 
				lastQuery = query;
				if(queries.indexOf(elem) === -1) { queries.push(elem); }
			}
			return elem;
		};
		function t(selector) { 
			return (q(selector)||{textContent:''}).textContent.trim(); 
		}
		function m(selectors) {
			return selectors.map(function(selector) {
				return q(selector[0]) ? selector[1] : undefined;
			})
			.filter(function(v) { return v !== undefined; })
			.pop();
		}
		function maybe(expression) {
			try {return eval(expression);} catch(e) {return null;}
		}
		
		var extractorFunction = ([{ 
				url: /renthello\.com/, 
				extractor: function() { return {
					'3rd_party_source': document.location.origin+q('a').getAttribute('href'),
					listing_title: t('.listing-title'),
					address: t('.listing-address'),
					monthly_rent: +t('.listing-price').replace(/([^0-9]*)/g, ''),
					location: { x:+full_markers[listing.id.match(/[0-9].+/)[0]].split(',')[1], 
					            y:+full_markers[listing.id.match(/[0-9].+/)[0]].split(',')[0] },
					bedrooms: t('.bed').toLowerCase(),
					square_feet: maybe("+t('.sqft')"),
					smoking_allowed_inside: m([['.no-smoking',false], ['.ns_smoking', null], ['.smoking', true]]),
					wheelchair_accessible: m([['.no-disability',false], ['.ns_disability', null], ['.disability', true]]),
					pets_allowed: m([['.no-pets',false], ['.ns_pets', null], ['.pets', true]]),
					type_of_rental: q('[class*=icon-map]').getAttribute('title').toLowerCase(),
				}; }
			},{ 
				url: /craigslist\.ca\/search/, 
				extractor: function() { return {
					'3rd_party_source': document.location.origin+q('a.hdrlnk').getAttribute('href'),
					listing_title: t('.hdrlnk'),
					monthly_rent: +t('.price').replace(/([^0-9]*)/g, ''),
					bedrooms: +((/([0-9]+)br/.exec(t('.housing'))||[]).pop())|0 || null,
					square_feet: +((/([0-9]+)ft/.exec(t('.housing'))||[]).pop()) || null,
					listing_description_summary: t('.description'),
				}; },
			},{ 
				url: /craigslist\.ca\/.*?\/[0-9]{10}/, 
				extractor: function() { 
					var firstTagList = t('.attrgroup:first-of-type');
					var lastTagList = t('.attrgroup:last-of-type'); 
					var glob = {
						'3rd_party_source': document.location.href,
						listing_title: t('#titletextonly'),
						address: t('.postingtitletext > small').slice(1,-1),
						monthly_rent: +t('.price').split('.')[0].replace(/([^0-9]*)/g, '') || null,
						location: { x:+q('#map').getAttribute('data-longitude'), 
						            y:+q('#map').getAttribute('data-latitude') }, //there is also an accuracy attribute
						listing_description_full: t('#postingbody').split('\n').slice(1).join('\n').trim(),
						listing_description_summary: t('#postingbody').split('\n')[3].trim(),
						bedrooms: +((/([0-9]+)BR/.exec(firstTagList)||[]).pop())|0 || null,
						full_bathrooms: +((/([0-9\.]+)Ba/.exec(firstTagList)||[]).pop())|0 || null,
						half_bathrooms: +((/([0-9\.]+)Ba/.exec(firstTagList)||[]).pop())%1*2|0 || null,
						shared_bathroom: !!/sharedBa|splitBa/.exec(firstTagList) || null,
						square_feet: +((/([0-9\.]+)ft2/.exec(firstTagList)||[]).pop()) || null,
						available_on: q('.property_date') && q('.property_date').getAttribute('data-date'), //available_until should be inferred as a week in the future
						pets_allowed: !!/\w are OK - \w/.exec(lastTagList) || null,
						furnishings: /furnished/.exec(lastTagList) && 'fully',
						laundry: /w\/d in unit/.exec(lastTagList) && 'in suite',
						pictures: [].map.call(
							q('.multiimage') && q('.multiimage').querySelectorAll('.thumb') || [], 
							function(a) { return a.href; } ),
						parking_type: (/(garage)|([^\s]{3,}) parking|(carport)/.exec(lastTagList)||[]) //avoid "no" parking by requiring 3 characters modifier
							.map(function(a) {return a&&a.trim();})
							.filter(function(a) {return a;})
							.pop() || null,
						parking_spots: /no parking/.exec(lastTagList) ? 0 : null,
					}; 
					
					if(/house/.exec(lastTagList)) { glob.type_of_space = 'house'; }
					if(/apartment/.exec(lastTagList)) { glob.type_of_space = 'apartment'; }
					return glob;
				},
			},{ 
				url: /kijiji\.ca/, 
				extractor: function() { return {
					'3rd_party_source': document.location.origin+q('a.title').getAttribute('href'),
					listing_title: t('a.title'),
					monthly_rent: +t('.price').split('.')[0].replace(/([^0-9]*)/g, '')||null,
				}; },
			},{ 
				url: /padmapper\.com/,
				extractor: function() {
					q('.listing-preview-'+listing.id); //just highlight the listing id
					return {
						'3rd_party_source': listing.url,
						listing_title: listing.description,
						address: listing.location,
						monthly_rent: listing.price,
						location: { x:listing.lng, y:listing.lat },
						listing_description_full: t('#postingbody'),
						listing_description_summary: t('#postingbody').split('\n')[0],
						bedrooms: listing.beds,
						full_bathrooms: listing.baths,
						available_on: new Date(listing.date*1000),
						pets_allowed: listing.cats || listing.dogs,
						pictures: listing.images,
					};
				},
			},]
			.find(function(availableExtractors) { 
				return location.href.match(availableExtractors.url);
			})||{}).extractor;
		
		if(!extractorFunction) { throw new Error('no extractor function'); }
		var extractedData = extractorFunction();
		extractedData.key = 'kYquo Q1LV kGPttb_a1fCqal';
		
		
		return upload('https://cityecho.ca/api/0.1/create3rdPartyListing', extractedData)
		// return upload('http://24.86.8.8:8002/api/0.1/create3rdPartyListing', extractedData)
		.then(function(r) {
			if(!r.id && !r.exists) { return; }
			console.log((r.exists?'updated':'created') + ' listing ' + r.id);
			queries.forEach(function(elem) { 
				window.setTimeout(function() {
					elem.style.backgroundColor = r.exists ? 'rgba(200,255,0,0.0)' : 'rgba(0,255,0,0.0)';
					elem.style.transform = 'scale(1.0)';
					elem.style.transition = 'background-color 250ms cubic-bezier(0.175, 0.885, 0.32, 1.275), transform 125ms linear';
					elem.style.backgroundColor = r.exists ? 'rgba(200,255,0,0.2)' : 'rgba(0,255,0,0.2)';
					elem.style.transform = 'scale(1.10)';
					window.setTimeout(function() { elem.style.transform = 'scale(1.0)'; }, 125);
				}, Math.random()*500);
			});
		})
		.catch(function(r) {
			console.error('net error', r);
		});
	});
}