/* eslint-env browser */
/* global Promise, google, Pikaday, eventPromise, DOMContentLoadedPromise, loggedInAs, store, parseQueryUrl, getJsonPromise, getPlaceComponent, setInputValue, getInputValue */
"use strict";



DOMContentLoadedPromise.then(function() {
	//Sync listing stage selection with other stages.
	function activateStep(event) {
		var button = event.target;
		document.body.setAttribute('step', button.getAttribute('value'));
		document.getElementById('step-content').scrollTop = 0;
	}
	activateStep({target: document.querySelector('input[name="step"]:checked')}); //Firefox saves form element values across page reloads. For example, if you had selected the Photos step and reloaded the page, the page would load with the Photos step selected but the actual step displayed would be Basics.
	
	[].forEach.call(
		document.querySelectorAll('input[name="step"]'), 
		function(button) { button.addEventListener('change', activateStep); }
	);
	
	
	//Sync company-or-person selector.
	[].forEach.call(document.querySelectorAll('input[name="company-or-person"]'), function(companyOrPersonInput) {
		companyOrPersonInput.addEventListener('change', setCompanyOrPerson); });
	setCompanyOrPerson();
	function setCompanyOrPerson() {
		var companyNotPerson = false;
		var radioSelector = document.querySelector('input[name="company-or-person"]:checked');
		if(radioSelector) { companyNotPerson = radioSelector.value === "company"; }
		console.log(companyNotPerson ? 'company' : 'person');
		document.body.setAttribute('company-or-person', companyNotPerson ? 'company' : 'person');
	}
	
	
	//Set up "next" buttons.
	function nextSection(event) {
		var isBackButton = event.target.classList.contains('back-step');
		var activeRadioButton = document.querySelector('#step-bar input:checked');
		var nextRadioButton = activeRadioButton
			.parentElement
			[isBackButton ? 'previousElementSibling' : 'nextElementSibling']
			.querySelector
			('input');
		
		//The next step's selector may be hidden out of view if we click the 'next' button.
		nextRadioButton.parentElement.scrollIntoViewIfNeeded ? 
			nextRadioButton.parentElement.scrollIntoViewIfNeeded(true) :
			nextRadioButton.parentElement.scrollIntoView(false);
		
		nextRadioButton.checked = true;
		nextRadioButton.dispatchEvent(new Event('change'));
	}
	
	[].forEach.call(
		document.querySelectorAll('button.next-step, button.back-step'),
		function(nextButton) { nextButton.addEventListener('click', nextSection); }
	);
	
	document.querySelector('[name="pay-page"]').addEventListener('load', function() {
		console.log('test test?');
	});
});