/* eslint-env browser */
/* global Promise, eventPromise, DOMContentLoadedPromise, store, parseQueryUrl, getJsonPromise, detokenize */
"use strict";

DOMContentLoadedPromise.then(function() {
	initFileInput(document.getElementById('files'), {});
	function initFileInput(targetElement, opts) {}
	
	document.getElementById('in').addEventListener('change', function(e) {
		var fileInput = this;
		if(!fileInput.files.length) { return; }
		
		function readFile(file) {
			return new Promise(function(resolve) {
				var reader = new FileReader();
				reader.addEventListener('load', function() {
					var image = document.createElement('img');
					image.addEventListener('load', function() {
						resolve(image);
					});
					image.src = reader.result;
				});
				reader.readAsDataURL(file);
			});
		}
		
		function processImage(image) { //Casts an image to an uploadable data url. (This shrinks large images.)
			return new Promise(function(resolve) {
				var ctx = document.createElement('canvas').getContext('2d');
				ctx.canvas.width = image.width, ctx.canvas.height = image.height;
				ctx.drawImage(image, 0,0); //Convert image from whatever it was to jpeg.
				var dataUrl = ctx.canvas.toDataURL('image/jpeg', 0.85); //This will get resampled on the server.
				
				//Shrink the image if it's too large.
				var maxFilesize = 0.5e6 - 1e3; //limit images to n mb, less 1 kb for request overhead.
				var fullFileSize = dataUrl.length; //Base64 only uses 1-byte characters, so the length is the size in this case.
				
				var errorMargin = 0.00;
				(function scaleImage() {
					if(fullFileSize <= maxFilesize) { 
						return requestAnimationFrame(function() { resolve(dataUrl); }); }
					
					var scale = Math.sqrt(maxFilesize) / Math.sqrt(fullFileSize) - errorMargin; //Give an absolute 1% margin for error, in case the smaller image does not encode as efficiently. sqrt is because we're reducing the _square area_, but we calculated a _linear length_.
					
					//downscale canvas here smoothly; default interpolation makes things look bad
					
					ctx.canvas.width = image.width * scale, 
					ctx.canvas.height = image.height * scale;
					ctx.drawImage(image, 0,0, ctx.canvas.width,ctx.canvas.height); //This is kind of ugly and bandy. The solution is to draw the image successively smaller, so the low sampling rate is applied many times.
					dataUrl = ctx.canvas.toDataURL('image/jpeg', 0.9);
					
					console.info('Resized image to '+(maxFilesize/fullFileSize)+'%.', 'Error margin: '+(errorMargin*100)+' points.', 'Initial size '+fullFileSize+'/'+maxFilesize+' bytes.', 'Final size '+dataUrl.length+'/'+maxFilesize+' bytes.', 'Got to '+(1/(maxFilesize/dataUrl.length)*100)+'% of target.', 'Delta: '+(dataUrl.length-fullFileSize)+' bytes');
					fullFileSize = dataUrl.length;
					errorMargin = errorMargin + 0.05; //Increase error margin, as if we are always, say, 6% over our estimate then with a 5% error margin we'll become asymptotically close to 1% over the target size in our loop. Plus image quality degrades each time we resample it.
					return requestAnimationFrame(scaleImage);
				})();
			});
		}
		
		function displayImage(dataUrl) {
			document.getElementById('out').src = dataUrl;
			return dataUrl;
		}
		
		function uploadImage(dataUrl) {
			return getJsonPromise('post', '/api/0.1/addPropertyPicture', { 
				'id': store.get('my/login/id'), 
				'image': dataUrl,
			}).then(function(r) { return r.idToken; });
		}
		
		function pdump(tag) { //promise dump - takes a string tag and returns a promise which will log and return whatever is passed to it.
			return function(data) {
				console.info(tag+':', data);
				return data;
			};
		}
		
		function calculateImageURL(idToken) {
			var url = 'https://s3-us-west-2.amazonaws.com/cityecho-pictures/' + store.get('my/login/id') + '/' + detokenize(idToken).id + '.jpeg';
			console.log(url);
			document.getElementById('urls').innerHTML += '<a href="' + url + '">'+url+'</a><br>';
		}
		
		Promise.all([].map.call(this.files, function(file) { return (
			readFile(file)
			.then(processImage)
			.then(displayImage)
			.then(uploadImage)
			.then(calculateImageURL)
		);}));
	});
});