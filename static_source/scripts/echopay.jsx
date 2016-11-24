/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";
ce.flags.pageHandlesLogout = true;



//Set up step logic, and step interaction with the hash.
DOMContentLoadedPromise.then(()=>{
	//Skip a few steps on desktop, since it combines 2, 3 and 4 into one step.
	document.querySelector('.next.desktop-only').addEventListener('click',
		() => document.body.setAttribute('step', {1:2,2:5,3:5,4:5}[+document.body.getAttribute('step')]) );
	
	document.querySelector('.next.mobile-only').addEventListener('click',
		() => document.body.setAttribute('step', +document.body.getAttribute('step')+1) );
	
	[].forEach.call(document.querySelectorAll('#step-display > label'),
		label => label.addEventListener('click', 
			() => document.body.setAttribute('step', label.getAttribute('step')) ) );
	
	//Set hash based on step, so we can go back/forward between steps.
	if(window.location.hash.slice(1) >= 2) {
		document.body.setAttribute('step', window.location.hash.slice(1)); }
	
	try {
		new MutationObserver(function(mutations) {
			window.location.hash = document.body.getAttribute('step');
		}).observe(
			document.body,
			{ attributes: true, attributeFilter:['step'] }
		);
	} catch(e) { console.warn('error setting url to step', e); }
	
	window.addEventListener('hashchange', ()=>
		window.location.hash.slice(1) !== document.body.getAttribute('step')
			? document.body.setAttribute('step', window.location.hash.slice(1))
			: null
	);
});



//Notes:
//The approach we will take will be to render the entire page, then display parts of it 
//   using CSS and a bit of javascript to set the classes. This will keep the state of
//   the page as simple as possible, and let us use the same code for mobile and desktop.
//React will keep the values entered in sync across all the fields.

class Steps extends React.Component {
	render() {
		return <div>
			<Pitch/>{/*1, scrolls to mobile 1-2*/}
			<RentDestination/>{/*2*/}
			<RentSource/>
			<CreditCard/>
			<Confirmation/>{/*3*/}
			<ThankYou/>{/*4*/}
		</div>;
	}
	
	constructor(props) {
		super(props);
		this.state = {
		};
	}
}

DOMContentLoadedPromise.then( ()=>{
	ReactDOM.render(<Steps/>, document.querySelector('#step-container'));
});



class Pitch extends React.Component {
	render() {
		return <div step="1">
			The pitch!
		</div>;
	}
	
	constructor(props) {
		super(props);
		this.state = {
		};
	}
}



class RentDestination extends React.Component {
	render() {
		return <div step="2">
			Rent destination
		</div>;
	}
	
	constructor(props) {
		super(props);
		this.state = {
		};
	}
}



class RentSource extends React.Component {
	render() {
		return <div step="3">
			Rent source
		</div>;
	}
	
	constructor(props) {
		super(props);
		this.state = {
		};
	}
}



class CreditCard extends React.Component {
	render() {
		return <div step="4">
			Credit card details
		</div>;
	}
	
	constructor(props) {
		super(props);
		this.state = {
		};
	}
}



class Confirmation extends React.Component {
	render() {
		return <div step="5">
			Confirmation
		</div>;
	}
	
	constructor(props) {
		super(props);
		this.state = {
		};
	}
}



class ThankYou extends React.Component {
	render() {
		return <div step="6">
			Thank You
		</div>;
	}
	
	constructor(props) {
		super(props);
		this.state = {
		};
	}
}