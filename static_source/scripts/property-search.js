/* eslint-env browser */
/* global Promise, google, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedInAs, store, renderFromTemplate, parseQueryUrl, getJsonPromise */
"use strict";

DOMContentLoadedPromise.then(function() { document.dispatchEvent(new Event('ceTabsUpdated')); });
//get json promise tab data here, fire ceTabsUpdated again…

document.addEventListener('ceTabsUpdated', function() {
	checkForExistingSearches();
	renderTabBar();
	renderSearchPane();
});

function checkForExistingSearches() {
	console.log("TODO: Load searches from API, possibly creating an initial one in the process. Don't forget to copy from new-search to whatever the ID returned is!");
}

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
	
	tabList.querySelector('li:nth-child(2)').setAttribute('selected', '');
	
	var newTabLi = document.createElement('li');
	var newTabButton = document.createElement('button');
	newTabButton.textContent = '+';
	newTabLi.appendChild(newTabButton);
	tabList.appendChild(newTabLi);
	
	[].forEach.call(tabList.children, function(li) {
		var close = li.children[0];
		var name = li.children[1];
		
		if(!name) { return; } //Last li is the '+' button, which is handled elsewhere.
		
		li.addEventListener('click', function() {
			document.querySelector('[selected]').removeAttribute('selected');
			li.setAttribute('selected', '');
		});
		
		close.addEventListener('click', function(event) {
			event.stopPropagation();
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
				}
			}
			li.remove();
			console.log('TODO: remove data when closing search tab, also some way to undo it');
		});
		
		name.addEventListener('click', function() {
			if(!li.hasAttribute('selected')) { return; }
			console.log('Todo: make edit button editable now');
		});
	});
	
	newTabButton.addEventListener('click', addNewTab);
}

function renderSearchPane() {
	console.log('search pane goes here');
}

function addNewTab() {
	console.log('TODO: add new tab');
}