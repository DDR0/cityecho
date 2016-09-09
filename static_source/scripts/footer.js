/* eslint-env browser */
/* global ce, Promise, eventPromise, DOMContentLoadedPromise, getJsonPromise, wait */
//Set up the common #footer.

DOMContentLoadedPromise.then(function() {
	var footer = document.querySelector('#footer');
	var sendButton = document.querySelector('#footer-email-send');
	var feedback = document.querySelector('#footer-email-feedback');
	
	document.querySelector('#footer-email-send').addEventListener('click', function(event) {
		var sendButtonParent = sendButton.parentElement;
		sendButtonParent.removeChild(sendButton);
		feedback.textContent = "Sending…";
		
		Promise.race([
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
		}).catch(function(e) {
			sendButtonParent.insertBefore(sendButton, sendButtonParent.firstChild);
			feedback.innerHTML = 'Well, that didn\'t work. :| Try emailing us at <a href="mailto:info@cityecho.ca">info@cityecho.ca</a>?';
		});
	});
	
	//Leave the footer inputs disabled until they work.
	[].forEach.call(footer.querySelectorAll('*:disabled'), function(elem) {
		elem.removeAttribute('disabled');
	});
});