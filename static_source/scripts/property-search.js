/* eslint-env browser */
/* global Promise, google, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedInAs, store, renderFromTemplate, parseQueryUrl, getJsonPromise, toggleNaturalHeight */
"use strict";

DOMContentLoadedPromise.then(function() { 
	document.dispatchEvent(new Event('ceTabDataUpdated')); 
});
//get json promise tab data here, fire ceTabDataUpdated again…

document.addEventListener('ceTabDataUpdated', function() {
	checkForExistingSearches(),
	renderTabBar();
});

function checkForExistingSearches() {
	console.log("TODO: Load searches from API, possibly creating an initial one in the process. Don't forget to copy from new-search to whatever the ID returned is!");
}



//=============
//   TAB BAR   
//=============

function renderTabBar() {
	var id = store.get('my/login/id');
	var searchIds = store.get('searches/by-user/'+id) || ['new-search']; 
	//Alternate approach: just abort here if we don't have any tabs. Call addNewTab()?
	var tabData = searchIds.map(function(id) { 
		return store.get('searches/id/'+id) || {id:id, name:''}; });
	
	//TODO: actually load tabData
	tabData = [
		{id:'search-1', name:'Search 1'},
		{id:'search-2', name:'Search 2'},
		{id:'search-3', name:'Search 3'},
		{id:'search-4', name:'Search 4'},
	];
	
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
	
	if(document.querySelector('#new-search')) { return; } //Only create one new tab at a time.
	
	var newTab = renderFromTemplate(
		{templateId:'tab-list-template'}, 
		{id:'new-search', name:'New Search'}
	);
	attachEventsToTab(newTab);
	
	document.querySelector('[selected]').removeAttribute('selected');
	newTab.setAttribute('selected', '');
	document.querySelector('#tab-list').insertBefore(newTab, addNewTabButton);
	
	document.dispatchEvent(new Event('ceTabChange'));
}

function attachEventsToTab(li) {
	var close = li.children[0];
	var name = li.children[1];
	
	if(!name) { return; } //Last li is the '+' button, which is handled elsewhere.
	
	li.addEventListener('mousedown', function(event) {
		event.stopPropagation();
		if(li.hasAttribute('selected')) { return; }
		document.querySelector('[selected]').removeAttribute('selected');
		li.setAttribute('selected', '');
		document.dispatchEvent(new Event('ceTabChange'));
	});
	
	close.addEventListener('click', function(event) {
		event.stopPropagation();
		
		if(li.getAttribute('search-id') === 'new-search') { return; } //Don't close a new tab, in the process of being created.
		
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
		console.log('TODO: remove data when closing search tab, also some way to undo it');
	});
	
	close.addEventListener('mousedown', function(e) { e.stopPropagation(); }); //Prevent focus on click of close button.
	
	name.addEventListener('mousedown', function() {
		if(!li.hasAttribute('selected')) { return; }
		console.log('Todo: make edit button editable now');
	});
}



//=================
//   SEARCH PANE   
//=================

document.addEventListener('ceTabChange', updatePaneForTabFocus);
function updatePaneForTabFocus() {
	[].forEach.call(document.querySelectorAll('.input-row'), function(inputRow) {
		renderFromTemplate({
			target: inputRow.querySelector('.inputs'), 
			template: inputRow.querySelector('script'),
		}, {});
	});
}

var googleMap;
GoogleMapLoadedPromise.then(function() {
	//Use the native grab cursor if available.
	var nativeGrab = function() {
		var a = document.createElement('a');
		a.style.cursor = 'grabbing';
		return a.style.cursor === 'grabbing';
	}();
	
	googleMap = new google.maps.Map(document.getElementById('search-results-map'), {
		center: { lat:43.6532, lng:-79.3832 },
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
});