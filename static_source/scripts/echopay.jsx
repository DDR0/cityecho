/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";
ce.flags.pageHandlesLogout = true;



const StepBarTop = props =>
	<div id="step-display" className="desktop-only">
		<label step="2"><span className="circle"></span>Your Rent</label>
		<label step="5"><span className="circle"></span>Review &amp; Confirm</label>
		<label step="6"><span className="circle"></span>Done</label>
	</div>;
	
const StepBarBottom = props =>
	<div id="step-dot-display" className="mobile-only">
		<ul><li>1</li><li>2</li><li>3</li><li>4</li><li>5</li></ul>
	</div>;
	


//This input tends to be sketchy, try deleting the decimal point or typing some characters and backspacing.
class MonetaryInput extends React.Component {
	static propTypes = {
		amount: React.PropTypes.string,
		update: React.PropTypes.func,
		placeholder: React.PropTypes.string,
		ok: React.PropTypes.func,
	}
	
	static defaultProps = { ok:ce.bound(/^\d*?\.?\d*?$/,'test') }
	
	render() {
		return <input
			name="rent"
			value={this.props.amount||''}
			pattern="[0-9.]*" noValidate inputMode="numeric" //DDR 2016-11-26 Can't use type="number" because it interacts with React extremely poorly. A non-valid input's .value is "", which violates React's core expectation that input.value = input.value is a no-op. Neither defaultValue nor componentShouldUpdate offer an out from this on Chromium 53, and the whole point of using React was so that we didn't have to use uncontrolled components. pattern and novalidate should work to cause the numeric keyboard to pop up on mobile safari for now, and whenever inputMode is supported it will cause the numeric keyboard to pop up on android.
			//defaultValue={this.props.amount||''} type="number" step="0.01"
			placeholder={this.props.placeholder}
			onChange={this.props.update}
			className={this.props.ok(this.props.amount||'')?'':'invalid'}
		/>;
	}
}



class Steps extends React.Component {
	constructor(props) {
		super(props);
		
		const getDisplayPage = () => location.hash.slice(1) || 'overview';
		
		this.state = {
			loggedIn: ce.auth.loggedIn(),
			displayPage: getDisplayPage(),
			newPayment: this.makeNewPaymentObject(),
			paymentHistory: [],
		};
		
		document.addEventListener('ceGeneralUpdate', ()=>this.setState('loggedIn', ce.auth.loggedIn()) );
		document.body.setAttribute('step', getDisplayPage());
		
		window.addEventListener('hashchange', () => { //Say it with events, because it more closely mimicks the startup code path.
			this.setState({ 'displayPage': getDisplayPage() });
			document.body.setAttribute('step', getDisplayPage());
		});
	}
	
	setPage = pageName => location.hash = pageName;
	
	updateField = (field, event) => {
		const newState = this.state.newPayment;
		newState[field] = event.target ? event.target.value : event;
		this.setState({ newPayment:newState });
	}
	
	makeNewPaymentObject = () => ({
		id: null, //Set to an ID string of existing payment record, or null to create new payment record.
		rent: null,
		paymentDueDate: moment().add(4, 'days').endOf('month').toDate(),
		frequency: null,
		email: null,
	})
	
	createNewPayment = () => {
		this.setState({ newPayment:this.createNewPayment() }); //TODO: Does running setState now overwrite the most recent history here?
		this.setPage('pitch');
	}
	
	duplicateLastPayment = () => {
		console.warn('test this');
		this.setState({ newPayment:this.state.paymentHistory.slice(-1)[0] }); //TODO: Does running setState now overwrite the most recent history here?
		this.setPage('pitch');
	}
	
	render = () => { 
		switch (this.state.displayPage) {
			case 'overview': //payment history or 1-1 in https://app.zeplin.io/project.html#pid=56c9fb7239ca260872def9cd&dashboard&tags=echopay
				if (this.state.loggedIn && this.state.paymentHistory.length) { //No reason to display the overview screen if the only action we could take would be to create a new payment.
					return <Overview 
						createNewPayment={this.createNewPayment}
						duplicateLastPayment={this.duplicateLastPayment} 
						paymentHistory={this.state.paymentHistory} />; }
				else { 
					return <Pitch 
						paymentDetails={this.state.newPayment} 
						updateField={this.updateField} 
						nextPage={this.setPage.bind(0,'rent-destination')} />; 
				} 
			case 'pitch': //1-1
				return <Pitch 
					paymentDetails={this.state.newPayment} 
					updateField={this.updateField} 
					nextPage={this.setPage.bind(0,'rent-destination')} />; 
			case 'rent-destination': //2-1
			case 'rent-source': //2-2
			case 'credit-card': //2-3
				return <div> {/*These panes are toggled with CSS, since which one is displayed depends on the width of the window. We could make the decision here, but it seems more suited to CSS.*/}
					<RentDestination/>
					<RentSource/>
					<CreditCard/>
				</div>;
			case 'confirmation ': //3-1
				return <Confirmation/>;
			case 'thank-you': //4-1
				return <ThankYou/>;
			default:
				return <ErrorPane goToEdit={this.setPage.bind(0,'pitch')} goToStart={this.setPage.bind(0,'overview')} />;
		} 
	}
}

DOMContentLoadedPromise.then( () => {
	ReactDOM.render(<Steps/>, document.querySelector('#step-container'));
});



class Overview extends React.Component {
	constructor(props) {
		super(props);
		this.state = {
		};
	}
	
	render() {
		return <div className="step-pane">
			Overview
		</div>;
	}
}



class Pitch extends React.Component {
	constructor(props) {
		super(props);
	}
	
	static propTypes = {
		paymentDetails: React.PropTypes.object,
		updateField: React.PropTypes.func,
		nextPage: React.PropTypes.func,
	}
	
	paymentDueDatePikaday = null;
	bindPaymentDueDatePikaday = input => {
		this.paymentDueDatePikaday = new Pikaday({ 
			field: input, 
			minDate: moment().add(4, 'days').toDate(),
			onSelect: this.props.updateField.bind(0,'paymentDueDate'),
			format: 'YYYY/MM/DD',
		});
	}
	
	render() {
		return <div id="pitch" className="step-pane">
			<h1>pay your rent online</h1>
			<div className="cell-table">
				<div>
					<label><h3>rent</h3></label>
					<span><MonetaryInput 
						amount={this.props.paymentDetails.rent||''} 
						update={this.props.updateField.bind(0,'rent')} 
						placeholder="enter your monthly rent here"
					/></span>{/*Gotta have spans here, because they're the table cell which the content is vertically centered in. No span, no center.*/}
					<span><h3>/month</h3></span>
				</div>
				<div>
					<label><h3>pay on</h3></label>
					<span><input
						name="due-date" 
						placeholder={moment().add(4, 'days').endOf('month').format('YYYY/MM/DD') /*We require four days of lead time to get the cheques in the mail, so prompt ahead.*/}
						value={this.props.paymentDetails.paymentDueDate ? moment(this.props.paymentDetails.paymentDueDate).format('YYYY/MM/DD') : ''} 
						onChange={event => this.props.updateField('paymentDueDate', event.target.value ? new Date(event.target.value) : null)}
						ref={this.bindPaymentDueDatePikaday}
					/></span>
					<span></span>
				</div>
				<div>
					<label><h3>frequency</h3></label>
					<div>
						<div className="radio-select">
							<label className="button">
								<input 
									type="radio" 
									name="frequency" 
									value="monthly"
									checked={this.props.paymentDetails.frequency === 'monthly'} 
									onChange={this.props.updateField.bind(0,'frequency')} />
								<span>monthly</span>
							</label>
							<label className="button">
								<input 
									type="radio" 
									name="frequency" 
									value="once"
									checked={this.props.paymentDetails.frequency === 'once'} 
									onChange={this.props.updateField.bind(0,'frequency')} />
								<span>just once</span>
							</label>
						</div>
					</div>
					<span></span>
				</div>
				<div>
					<label><h3>email</h3></label>
					<span><input 
						name="tenant-email" 
						placeholder="enter your email address" 
						value={this.props.paymentDetails.email||''} 
						onChange={this.props.updateField.bind(0,'email')}
					/></span>
					<span></span>
				</div>
			</div>
			<button onClick={this.props.nextPage}>get started now</button>
			<div className="hr"></div>
			<div className="about-copy">
				<h2>pay rent online, easily!</h2>
				<p className="blurb"><h5>pay rent with any credit card, <strong>collect your points/miles/cashback</strong>, and we'll mail that cheque your landlord loves so much.</h5></p>
				<p className="bullet-point"><h4>powered by Canadian banks and credit card processors</h4></p>{/*Can't use an actual <ul> here because it doesn't wrap around bank icons.*/}
				<div className="bank-icons">bank icons<br/>go here</div>
				<p className="bullet-point"><h4>your landlord doesn't have to use echopay</h4></p>
				<p className="bullet-point"><h4>full payment record available to prove your history</h4></p>
				<p className="bullet-point"><h4>set and forget, never miss a payment</h4></p>
			</div>
		</div>;
	}
}



class RentDestination extends React.Component {
	constructor(props) {
		super(props);
		this.state = {
		};
	}
	
	render() {
		return <div id="rent-destination" className="step-pane">
			<StepBarTop/>
			Rent destination
			<StepBarBottom/>
		</div>;
	}
}



class RentSource extends React.Component {
	constructor(props) {
		super(props);
		this.state = {
		};
	}
	
	render() {
		return <div id="rent-source" className="step-pane">
			Rent source
			<StepBarBottom/>
		</div>;
	}
}



class CreditCard extends React.Component {
	constructor(props) {
		super(props);
		this.state = {
		};
	}
	
	render() {
		return <div id="credit-card" className="step-pane">
			Credit card details
			<StepBarBottom/>
		</div>;
	}
}



class Confirmation extends React.Component {
	constructor(props) {
		super(props);
		this.state = {
		};
	}
	
	render() {
		return <div className="step-pane">
			<StepBarTop/>
			Confirmation
			<StepBarBottom/>
		</div>;
	}
}



class ThankYou extends React.Component {
	constructor(props) {
		super(props);
		this.state = {
		};
	}
	
	render() {
		return <div className="step-pane">
			<StepBarTop/>
			Thank You
			<StepBarBottom/>
		</div>;
	}
}



class ErrorPane extends React.Component {
	static propTypes = {
		goToEdit: React.PropTypes.func,
		goToStart: React.PropTypes.func,
	}
	
	render() {
		return <div className="step-pane">
			<p>An error has occured. Your work has been saved as a draft, and is accessible by going back to the previous page. If an action may have occured, check your email. We will always email you when we change a rent payment, so if we haven't emailed you then nothing has changed.</p>
			<button onClick={this.props.goToEdit}>edit draft</button> <button onClick={this.props.goToStart}>return to start</button>
		</div>;
	}
	
	constructor(props) {
		super(props);
		this.state = {
		};
	}
}