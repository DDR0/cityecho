/* eslint-env browser */
"use strict";

document.querySelector('input[value="renter"]').addEventListener('change', showExplanation);
document.querySelector('input[value="owner"]').addEventListener('change', showExplanation);
showExplanation();

function showExplanation() {
	if(document.querySelector('input[value="renter"]').checked) {
		document.querySelector('#tenentwhy').removeAttribute('hidden');
		document.querySelector('#landlordwhy').setAttribute('hidden', '');
	} else {
		document.querySelector('#tenentwhy').setAttribute('hidden', '');
		document.querySelector('#landlordwhy').removeAttribute('hidden');
	}
}