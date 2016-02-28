/* eslint-env browser */
/* global Promise, eventPromise, DOMContentLoadedPromise, store, parseQueryUrl, getJsonPromise */
"use strict";

DOMContentLoadedPromise.then(function() {
	document.getElementById('in').addEventListener('change', function(e) {
		Promise.all(
			[].map.call(this.files, function(file) { 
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
			})
		)
		.then(function resizeForUpload(images) { //This is a bit slow, and should be made async.
			return new Promise(function(resolve, reject) {
				if(!images.length) { reject("no_images"); }
				var dataUrls = [];
				(function processImage(index) {
					var image = images[index];
					var ctx = document.createElement('canvas').getContext('2d');
					ctx.canvas.width = image.width, ctx.canvas.height = image.height;
					ctx.drawImage(image, 0,0);
					var dataUrl = ctx.canvas.toDataURL('image/jpeg', 0.9);
					
					//Shrink the image if it's too large.
					var maxFilesize = 0.5e6 - 1e3; //limit images to n mb, less 1 kb for request overhead.
					
					var fullFileSize = dataUrl.length; //Base64 only uses 1-byte characters, so the length is the size in this case.
					var errorMargin = 0.00;
					(function scaleImage() {
						if(fullFileSize <= maxFilesize) { return requestAnimationFrame(finalize); }
						
						var scale = Math.sqrt(maxFilesize) / Math.sqrt(fullFileSize) - errorMargin; //Give an absolute 1% margin for error, in case the smaller image does not encode as efficiently. sqrt is because we're reducing the _square area_, but we calculated a _linear length_.
						
						//downscale canvas here smoothly; default interpolation makes things look bad
						
						ctx.canvas.width = image.width * scale, 
						ctx.canvas.height = image.height * scale;
						ctx.drawImage(image, 0,0, ctx.canvas.width,ctx.canvas.height); //This is kind of ugly and bandy. The solution is to draw the image successively smaller, so the low sampling rate is applied many times.
						dataUrl = ctx.canvas.toDataURL('image/jpeg', 0.9);
						
						console.info('Resized image '+index+' to '+(maxFilesize/fullFileSize)+'%.', 'Error margin: '+(errorMargin*100)+' points.', 'Initial size '+fullFileSize+'/'+maxFilesize+' bytes.', 'Final size '+dataUrl.length+'/'+maxFilesize+' bytes.', 'Got to '+(1/(maxFilesize/dataUrl.length)*100)+'% of target.', 'Delta: '+(dataUrl.length-fullFileSize)+' bytes');
						fullFileSize = dataUrl.length;
						errorMargin = errorMargin + 0.05; //Increase error margin, as if we are always, say, 6% over our estimate then with a 5% error margin we'll become asymptotically close to 1% over the target size in our loop. Plus image quality degrades each time we resample it.
						requestAnimationFrame(scaleImage);
					})();
					
					function finalize() {
						document.getElementById('out').src = dataUrl;
						dataUrls.push(dataUrl);
						index++;
						if(index < images.length) { 
							requestAnimationFrame(processImage.bind(0,index)); 
						} else {
							requestAnimationFrame(resolve.bind(0,dataUrls));
						}
					}
				})(0);
			});
		})
		.then(function uploadImages(images) { 
			console.log('<div>- posting '+images.length+' images</div>');
			return (function uploadImage(index) {
				return getJsonPromise('post', '/api/0.1/addPropertyPicture', { 
					'id': 'w66tqj-6jkz38-5lsoiu', 
					'image': images[index],
				})
				.then(function(res) {
					console.log(res);
				})
				.then(function uploadNextImage() {
					var nextIndex = index + 1;
					if(nextIndex < images.length) { uploadImage(nextIndex); }
				});
			})(0);
		})
		.catch(function(e) {
			if(e === 'no_images') { return; }
			throw(e);
		});
	});
});