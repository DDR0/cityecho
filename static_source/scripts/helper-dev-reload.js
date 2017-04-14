/* eslint-env browser */
/* global ce */
"use strict";

//The browser-builtin live reloading stopped working today. So here's a manual shitty version of it that works.
ce.socket.on('dev-reload', function(compilationData) {
	var fileBaseName = /.*\/([^.?#]*)/;
	var loadedResources = (
		performance 
		&& performance.getEntriesByType 
		&& performance.getEntriesByType("resource")
			.map(function(e) { return e.name; })
		|| [location.href]
	).map(function(name) { return fileBaseName.exec(name)[1]; });
	
	var shouldReload = 1+loadedResources.indexOf(fileBaseName.exec(compilationData.file)[1]);
	shouldReload && window.location.reload();
});