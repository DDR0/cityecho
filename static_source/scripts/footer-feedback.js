/* eslint-env browser */
/* global ce, Promise, eventPromise, DOMContentLoadedPromise, getJsonPromise, wait */
//Set up the common #footer.

DOMContentLoadedPromise.then(function() {
	var footer = document.querySelector('#footer');
	var sendButton = document.querySelector('#footer-email-send');
	var feedback = document.querySelector('#footer-email-feedback');
	var inputs = ['#footer-email-name', '#footer-email-address', '#footer-email-message']
		.map(ce.bound(document, 'querySelector'));
		
	inputs.forEach(function(input) {
		input.addEventListener('input', function() {
			input.classList.remove('error');
		});
	});
	
	document.querySelector('#footer-email-send').addEventListener('click', function(event) {
		var sendButtonParent = sendButton.parentElement;
		feedback.textContent = "Sending…";
		
		var allFilledIn = inputs.map(function(input) { 
			return input.value ? true : (input.classList.add('error'),false); })
		.reduce(function(a,b) { return a&&b; }, true);
			
		return !allFilledIn
			? feedback.textContent = "Please fill in all three lines of the contact form."
			: Promise.race([
				getJsonPromise('post', '/api/0.1/sendUsAMessage', {
					name: document.querySelector('#footer-email-name').value,
					address: document.querySelector('#footer-email-address').value,
					message: document.querySelector('#footer-email-message').value,
					url: document.location.href,
				}),
				
				wait(5000).then(function() {
					throw new Error('timed out');
				}),
			]).then(function(t) {
				feedback.textContent = "Thank you! We should respond within half a day or so.";
				inputs.forEach(function(input) { input.value = ''; });
			}).catch(function(e) {
				sendButtonParent.insertBefore(sendButton, sendButtonParent.firstChild);
				feedback.innerHTML = 'Well, that didn\'t work. :| Try emailing us at <a href="mailto:info@cityecho.ca">info@cityecho.ca</a>?';
			});
	});
	
	//Leave the footer inputs disabled until they work.
	[].forEach.call(footer.querySelectorAll('*:disabled, #footer-email-send'), function(elem) { //Why #footer-email-send? Isn't that disabled? Well, no, not after Firefox reloads the page and remembers the state of all the form inputs.
		console.log('hi');
		elem.removeAttribute('disabled');
		sendButton.textContent = 'send';
	});
});