(function() {
"use strict";

function upload(url, data, _iteration) { return new Promise(function(resolve, reject) {
	//console.log('found', data); return resolve({id:1,exists:true});
	_iteration |= 0;
	$.ajax({
		type: 'POST',
		url: url,
		data: JSON.stringify(data),
		success: resolve,
		error: reject,
	});
})}

var lastQuery = '';
try {
	var propertiesSelector = ([{ 
			url: /renthello\.com/, 
			selector: '#listing-load .brief-listings', 
		},{ 
			url: /craigslist\.ca\/search/, 
			selector: '#sortable-results .row', 
		},{ 
			url: /craigslist\.ca\/.*?\/[0-9]{10}/, 
			selector: '.body', 
		},{ 
			url: /kijiji\.ca/, 
			selector: '.container-results .regular-ad', 
		}]
		.find(function(availableProperties) { 
			return location.href.match(availableProperties.url);
		})||{}).selector;
	
	!propertiesSelector && alert('Unrecognised page.');
	
	[].forEach.call(document.querySelectorAll(propertiesSelector), function(listingPanel, i) {
		if(listingPanel.getAttribute('ce-visited')) { return; } /*Don't resend previously sent elements; might save the server for massive volumes.*/
		listingPanel.setAttribute('ce-visited', true);
		
		/*console.info(listingPanel);*/
		
		var queries = [];
		var q = function(query) {
			var elem = listingPanel.querySelector(query);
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
					bedrooms: (/([0-9]+)br/.exec(t('.housing'))||[]).pop()||null,
					square_feet: (/([0-9]+)ft/.exec(t('.housing'))||[]).pop()||null,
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
						location: { x:+q('#map').getAttribute('data-latitude'), 
						            y:+q('#map').getAttribute('data-longitude') }, //there is also an accuracy attribute
						listing_description_full: t('#postingbody'),
						listing_description_summary: t('#postingbody').split('\n')[0],
						bedrooms: (/([0-9]+)BR/.exec(firstTagList)||[]).pop() || null,
						full_bathrooms: (/([0-9\.]+)Ba/.exec(firstTagList)||[]).pop() || null,
						square_feet: (/([0-9\.]+)ft2/.exec(firstTagList)||[]).pop() || null,
						available_on: q('property_date') && q('property_date').getAttribute('date'), //available_until should be inferred as a week in the future
						pets_allowed: !!/\w are OK - \w/.exec(lastTagList) || null,
						pictures: [].map.call(
							q('.gallery > .swipe') && q('.gallery > .swipe').getElementsByTagName('img') || [], 
							function(img) { return img.src; } ),
					}; 
					
					if(/house/.exec(lastTagList)) { glob.type_of_space = 'house' }
					if(/apartment/.exec(lastTagList)) { glob.type_of_space = 'apartment' }
					return glob;
				},
			},{ 
				url: /kijiji\.ca/, 
				extractor: function() { return {
					'3rd_party_source': document.location.origin+q('a.title').getAttribute('href'),
					listing_title: t('a.title'),
					monthly_rent: +t('.price').split('.')[0].replace(/([^0-9]*)/g, '')||null,
				}; },
			}]
			.find(function(availableExtractors) { 
				return location.href.match(availableExtractors.url);
			})||{}).extractor;
		
		if(!extractorFunction) { throw new Error('no extractor function'); }
		var extractedData = extractorFunction();
		extractedData.key = 'kYquo Q1LV kGPttb_a1fCqal';
		
		
		return upload('https://cityecho.in/api/0.1/create3rdPartyListing', extractedData)
		// return upload('http://24.85.31.226:8002/api/0.1/create3rdPartyListing', extractedData)
		.then(function(r) {
			if(!r.id && !r.exists) { return; }
			console.log(r.exists?'v2: updated':'created' + ' listing ' + r.id);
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
		});
	});
} catch(e) {
	console.error(lastQuery, e);
	alert(e + ': Please contact your local David for parts and service.');
	throw e;
}
})();