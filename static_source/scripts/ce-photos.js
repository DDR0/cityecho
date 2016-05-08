/* eslint-env browser */
/* global Promise, DOMContentLoadedPromise, store, getJsonPromise, pdump, detokenizeJwt, getImageUrl */
//Module for .ce-photos inputs.

//Binds to any element with the .ce-photos class.
//Assign href and for-id to set where it goes.
DOMContentLoadedPromise.then(function() {
	var photoInputs = document.querySelectorAll('.ce-photos');
	[].forEach.call(photoInputs, function(container) {
		//"Add Photos" pane. Since the default input is ugly, overlay it with a pretty image.
		var inputContainer = document.createElement('div');
		container.appendChild(inputContainer);
		inputContainer.className = 'input-container';
		
		var input = document.createElement('input');
		inputContainer.appendChild(input);
		input.setAttribute('type', 'file');
		input.setAttribute('multiple', '');
		
		var inputMask = document.createElement('div');
		inputContainer.appendChild(inputMask);
		inputMask.className = 'input-mask';
		
		input.addEventListener('change', processFiles);
		
		function addImgDisplay() {
			var imgDisplay = document.createElement('div');
			imgDisplay.className = 'thumbnail-image';
			
			var remove = document.createElement('div');
			imgDisplay.appendChild(remove);
			remove.className = 'remove';
			remove.innerHTML = '⨯';
			remove.addEventListener('click', function() {
				getJsonPromise('delete', 
					'/api/0.1/' + container.getAttribute('api-method') + 
					'?id=' + imgDisplay.getAttribute('image-id') )
				.then(container.removeChild.bind(container, imgDisplay));
			});
			
			return imgDisplay;
		}
		
		function displayImage(imgDisplay, url) {
			container.insertBefore(imgDisplay, inputContainer);
			imgDisplay.style['background-image'] = 'url(\''+ url +'\')';
			return url;
		}
				
		function scrollContainer(image) {
			setTimeout(function() { container.scrollLeft += 40; }, 16*0); //Delay needed, otherwise scrollbar doesn't update and we can't scroll over to newly-added images in Firefox.
			setTimeout(function() { container.scrollLeft += 40; }, 16*1);
			setTimeout(function() { container.scrollLeft += 40; }, 16*2);
			setTimeout(function() { container.scrollLeft += 40; }, 16*3);
			setTimeout(function() { container.scrollLeft += 40; }, 16*4);
			return image;
		}
			
		function setImageToken(imgDisplay, idToken) {
			imgDisplay.setAttribute('image-id', idToken);
			return idToken;
		}
		
		function processFiles() {
			var fileInput = input;
			if(!fileInput.files.length) { return; }
			
			Promise.all([].map.call(this.files, function(file) {
				var imgDisplay = addImgDisplay();
				
				return readFile(file)
					.then(resizeImage)
					.then(displayImage.bind(0, imgDisplay))
					.then(scrollContainer)
					.then(uploadImage)
					.then(setImageToken.bind(0, imgDisplay))
					.catch(function(err) { 
						displayImage(imgDisplay, '/images/no-image.min.svg');
						imgDisplay.setAttribute('error', '');
					});
			}));
			
			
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
			
			function resizeImage(image) { //Casts an image to an uploadable data url. (This shrinks large images, and pads smaller ones.)
				return new Promise(function(resolve) {
					var ctx = document.createElement('canvas').getContext('2d');
					
					var ratio = image.width / image.height;
					var portrait = ratio > 1;
					if(portrait) { ratio = image.height / image.width; }
					var maxRatio = 2.4;
					var min_result_dimension = 1024;
					var max_result_dimension = min_result_dimension * maxRatio; //widescreen
					var scale = min_result_dimension / (portrait ? image.height : image.width);
					var max_image_dimension = Math.max(image.height, image.width);
					//if(max_result_dimension < max_image_dimension*scale) { //Scale down the image further if it's too tall or narrow.
					//	scale = max_result_dimension / (max_image_dimension*scale); }
					var canvas_width = Math.round(image.width * scale);
					var canvas_height = Math.round(image.height * scale);
					var image_width = Math.round(image.width * Math.min(scale, 4/3)); //Allow an image to be expanded 25%; 50% is too fuzzy.
					var image_height = Math.round(image.height * Math.min(scale, 4/3));
					
					ctx.canvas.width = Math.min(canvas_width, max_result_dimension),
					ctx.canvas.height = Math.min(canvas_height, max_result_dimension);
					
					var image_offset_x = (ctx.canvas.width - image_width) / 2; //center the image if it overflows
					var image_offset_y = (ctx.canvas.height - image_height) / 2;
					
					//debugger;
					
					ctx.fillStyle = "#4b4b4b"; //grey padding for the background of a small image
					ctx.fillRect(0,0, ctx.canvas.width,ctx.canvas.height);
					
					ctx.drawImage(image, image_offset_x,image_offset_y, image_width,image_height); //Convert image from whatever it was to jpeg.
					var dataUrl = ctx.canvas.toDataURL('image/jpeg', 0.85); //This will get resampled on the server.
					
					resolve(dataUrl);
				});
			}
			
			function uploadImage(dataUrl) {
				if(!container.getAttribute('api-method') || !container.getAttribute('for-id')) { 
					throw new Error('missing attribute'); 
				}
				
				return getJsonPromise('post', '/api/0.1/'+container.getAttribute('api-method'), { 
					'id': container.getAttribute('for-id'),
					'image': dataUrl,
				})
				.then(function(r) { return r.id; });
			}
		}
		
		container.addEventListener('ceIdUpdate', function() {
			[].forEach.call(container.querySelectorAll('.thumbnail-image'), function(img) {
				container.removeChild(img); 
			});
			getJsonPromise('get', 
				'/api/0.1/' + container.getAttribute('api-method') + 
				'?id=' + container.getAttribute('for-id') )
			.then(function(ids) {
				ids.forEach(function(obj) {
					var imgDisplay = addImgDisplay();
					displayImage(imgDisplay, getImageUrl(store.get('my/login/id'), obj.id));
					setImageToken(imgDisplay, obj.id);
				});
			});
		});
	});
});