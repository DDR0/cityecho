/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";
ce.flags.pageHandlesLogout = true;

var monerisCardProcessingResponseCodes = {
	'001': "approved",
	'940': "Invalid profile id (on tokenization request)",
	'941': "Error generating token",
	'942': "Invalid Profile ID, or source URL",
	'943': "Card data is invalid",
	'944': "Invalid expiration date (mmyy, must be current month or in the future)",
	'945': "Invalid CCV/CVD data (not 3-4 digits)",
};



var capitalizePostalCode = (updateSpecificField, event) => {
	event.target.value = event.target.value.toUpperCase(); //Canadian postal codes are not a locale-aware system, so don't use String.toLocaleUpperCase().
	updateSpecificField(event);
};



var StepBarTop = props =>
	<div id="step-display" className="desktop-only">
		<label step="rent-destination"><a href="#rent-destination">
			<span className="circle"></span>Your Rent</a></label>
		<label step="confirmation"><a href="#confirmation">
			<span className="circle"></span>Review & Confirm</a></label>
		<label step="thank-you"><a href="#thank-you">
			<span className="circle"></span>Done</a></label>
	</div>;
	
var StepBarBottom = props =>
	<div id="step-dot-display" className="mobile-only">
		<ul><li>1</li><li>2</li><li>3</li><li>4</li><li>5</li></ul>
	</div>;
	


//This input tends to be sketchy, try deleting the decimal point or typing some characters and backspacing.
class MonetaryInput extends React.Component {
	static propTypes = {
		rent: React.PropTypes.number.isRequired,
		update: React.PropTypes.func.isRequired,
		placeholder: React.PropTypes.string,
		ok: React.PropTypes.func,
	}
	
	static defaultProps = { ok:ce.bound(/^\d*?\.?\d*?$/,'test') }
	
	render() {
		return <input
			name="rent"
			value={this.props.rent||''}
			pattern="[0-9.]*" noValidate inputMode="numeric" //DDR 2016-11-26 Can't use type="number" because it interacts with React extremely poorly. A non-valid input's .value is "", which violates React's core expectation that input.value = input.value is a no-op. Neither defaultValue nor componentShouldUpdate offer an out from this on Chromium 53, and the whole point of using React was so that we didn't have to use uncontrolled components. pattern and novalidate should work to cause the numeric keyboard to pop up on mobile safari for now, and whenever inputMode is supported it will cause the numeric keyboard to pop up on android.
			//defaultValue={this.props.rent||''} type="number" step="0.01"
			placeholder={this.props.placeholder}
			onChange={this.props.update}
			className={this.props.ok(this.props.rent||'')?'':'invalid'}
		/>;
	}
}

//This input tends to be sketchy, try deleting the decimal point or typing some characters and backspacing.
class PaymentCard extends React.Component {
	static propTypes = {
		payment: React.PropTypes.shape({
			dueOn: React.PropTypes.object,
			confirmedOn: React.PropTypes.object,
			withdrawnOn: React.PropTypes.object,
			collectedOn: React.PropTypes.object,
			rent: React.PropTypes.string,
			card: React.PropTypes.shape({
				brand: React.PropTypes.string.isRequired, //such as 'visa' or 'mastercard'
				sum: React.PropTypes.string.isRequired, //0500, the last four numbers of the card
			}),
			status: React.PropTypes.string.isRequired,
			error: React.PropTypes.string,
		}).isRequired,
		openPayment: React.PropTypes.func.isRequired,
		cancelPayment: React.PropTypes.func,
	}
	
	openCancelPaymentDialog = cancelPayment => () =>
		ce.base.dialog({ 
			title:"Are you sure?", 
			text:"Your scheduled rent payment will be cancelled." 
		}).then(this.props.cancelPayment);
	
	dateDisplay = (tag, date) => 
		<div className="date">
			<h3>{tag}</h3>
			<span>
				<span className="month">{date.format('MMM')}</span>
				<span className="day">{date.format('Do')}</span>
			</span>
		</div>;
	
	statusDisplay = status =>
		<div className="status">
			<h3>status</h3>
			<span>{status}</span>
		</div>;	
	
	errorDisplay = error =>
		<div className="status error">
			<h3>error</h3>
			<span>{error}</span>
		</div>;
	
	resultsDisplay = status =>
		<div>
			<img src="/images/icons/checkmark.png" />
			<span>{status}</span>
		</div>;
	
	render() {
		return <div className="payment-card">
			{(()=>{ 
				if (this.props.payment.error) { 
					return this.errorDisplay(this.props.payment.error); } 
				if (this.props.payment.status === 'queued') { 
					return this.dateDisplay('next payment', this.props.payment.dueOn); } 
				if (this.props.payment.status === 'paid') { 
					return this.dateDisplay('past payment', this.props.payment.dueOn); } 
				else {
					return this.statusDisplay(this.props.payment.status); }
			})()}
			
			<div className="rent-amount">
				<h3>amount</h3>
				<div>
					<span className="dollars">${ce.base.formatAsCurrency(this.props.payment.rent).dollars}</span>
					<span className="cents">.{ce.base.formatAsCurrency(this.props.payment.rent).cents}</span>
				</div>
			</div>
			
			<div className="card">
				<h3>card</h3>
				{this.props.payment.card && <div>
					<div className="type">
						<img src={"/images/icons/payment-processors/"+this.props.payment.card.brand+".png"} alt={this.props.payment.card.brand} />
						<span>x-</span>
					</div>
					<div className="sum">{this.props.payment.card.sum}</div>
				</div> }
			</div>
			
			{this.props.payment.confirmedOn
				? <div className="actions non-editable">
					{this.resultsDisplay(this.props.payment.status)}
					<button onClick={this.props.openPayment}>view</button>
				</div>
				: <div className="actions editable">
					<button onClick={this.props.openPayment}>edit</button>
					<button onClick={this.openCancelPaymentDialog}>cancel</button>
				</div> }
		</div>;
	}
}



class Steps extends React.Component {
	constructor(props) {
		super(props);
		
		var getDisplayPage = () => location.hash.slice(1) || 'overview';
		
		this.state = {
			loggedIn: ce.auth.loggedIn(),
			displayPage: getDisplayPage(),
			newPayment: this.makeNewPaymentObject(),
			paymentHistory: [],
			ccInFlight: 'no',
			ccTokenizationErrors: null,
			ccTokenSaveErrorMessages: {
				cityecho: null,
				moneris: null,
				bank: null,
			},
			
			//paymentHistory: [{
			//	id: 'd7a4932',
			//	dueOn: moment('2016/12/26', 'YYYY/MM/DD'),
			//	confirmedOn: null,
			//	withdrawnOn: null,
			//	collectedOn: null,
			//	rent: '1233.48',
			//	card: { brand:'Visa', sum:'0500' },
			//	status: 'queued', //queued, processing, in the mail, awaiting confirmation, rejected, paid, incomplete, on hold, cancelled, unpaid, etc.
			//	error: null, //card error, undeliverable, insufficient funds, etc.
			//},{
			//	id: 'e7a4932',
			//	dueOn: moment('2016/11/26', 'YYYY/MM/DD'),
			//	confirmedOn: moment('2016/11/22', 'YYYY/MM/DD'),
			//	withdrawnOn: moment('2016/11/26', 'YYYY/MM/DD'),
			//	collectedOn: moment('2016/11/26', 'YYYY/MM/DD'),
			//	rent: '1233.48',
			//	card: { brand:'Visa', sum:'0500' },
			//	status: 'paid',
			//	error: null,
			//},{
			//	id: 'f7a4932',
			//	dueOn: moment('2015/11/25', 'YYYY/MM/DD'),
			//	confirmedOn: moment('2015/11/24', 'YYYY/MM/DD'),
			//	withdrawnOn: moment('2015/11/24', 'YYYY/MM/DD'),
			//	collectedOn: moment('2015/11/28', 'YYYY/MM/DD'),
			//	rent: '1190.00',
			//	card: { brand:'Visa', sum:'1191' },
			//	status: 'paid',
			//	error: null,
			//}].sort((a,b) => a.dueOn - b.dueOn),
		};
		
		this.state.newPayment.rent = 1200;
		//dueOn left at default, last day of month
		this.state.newPayment.frequency = "monthly";
		this.state.newPayment.email = "info+test1r@cityecho.ca";
		this.state.newPayment.name = "Real McCoy";
		this.state.newPayment.landlordName = "Honest John";
		this.state.newPayment.landlordEmail = "info+test1l@cityecho.ca";
		this.state.newPayment.chequeDestAddress = "96 Truthy Way";
		this.state.newPayment.chequeDestSuite = "3207";
		this.state.newPayment.chequeDestCity = "Vancouverish";
		this.state.newPayment.chequeDestProvince = "BCR";
		this.state.newPayment.chequeDestPostalCode = "V7A 1D6";
		this.state.newPayment.chequeSrcAddress = "97 Truthy Way";
		this.state.newPayment.chequeSrcSuite = "12";
		this.state.newPayment.chequeSrcCity = "Vancouver";
		this.state.newPayment.chequeSrcProvince = "BCL";
		this.state.newPayment.chequeSrcPostalCode = "g1k1x5";
		this.state.newPayment.perferredCreditCard = "yfvyunkox6ot1x9w9e";
		
		document.addEventListener('ceGeneralUpdate', ()=>this.setState({ loggedIn:ce.auth.loggedIn() }) );
		document.body.setAttribute('step', getDisplayPage());
		
		window.addEventListener('hashchange', () => { //Say it with events, because it more closely mimicks the startup code path.
			this.setState({ 'displayPage': getDisplayPage() });
			document.body.setAttribute('step', getDisplayPage());
		});
	}
	
	setPage = pageName => location.hash = pageName;
	
	updateField = (field, event) => {
		var newState = this.state.newPayment;
		newState[field] = event.target ? event.target.value : event;
		this.setState({ newPayment:newState });
	}
	
	makeNewPaymentObject = () => ({
		id: null, //Set to an ID string of existing payment record, or null to create new payment record.
		rent: null,
		dueOn: moment().add(4, 'days').endOf('month'),
		frequency: null,
		email: null,
		name: null, //TODO: Pull this from the account legal name.
		landlordName: null,
		landlordEmail: null,
		chequeDestAddress: null,
		chequeDestSuite: null,
		chequeDestCity: null,
		chequeDestProvince: null,
		chequeDestPostalCode: null,
		chequeSrcAddress: null,
		chequeSrcSuite: null,
		chequeSrcCity: null,
		chequeSrcProvince: null,
		chequeSrcPostalCode: null,
		perferredCreditCard: null,
	})
	
	createNewPayment = () => {
		this.setState({ newPayment:this.makeNewPaymentObject() }); //TODO: Does running setState now overwrite the most recent history here?
		this.setPage('pitch');
	}
	
	duplicateLastPayment = () => {
		var old = this.state.paymentHistory.slice(-1)[0];
		this.setState({ newPayment:{
			dueOn: old.dueOn,
			rent: old.rent,
			card: old.card,
		} }); //TODO: Does running setState now overwrite the most recent history here?
		this.setPage('pitch');
	}
	
	getCurrentPagesToDisplay = () => {
		switch (this.state.displayPage) {
			case 'overview': //payment history or 1-1 in https://app.zeplin.io/project.html#pid=56c9fb7239ca260872def9cd&dashboard&tags=echopay
				if (this.state.loggedIn && this.state.paymentHistory.length) { //No reason to display the overview screen if the only action we could take would be to create a new payment.
					return { overview:true }; }
				else { 
					return { pitch:true }; } 
			case 'pitch': //1-1
				return { pitch:true };
			case 'rent-destination': //2-1
			case 'rent-source': //2-2
			case 'credit-card': //2-3
				return { rentDestination:true, rentSource:true, creditCard:true };
			case 'confirmation': //3-1
				return { confirmation:true };
			case 'thank-you': //4-1
				return { thankYou:true };
			default:
				return { error:true };
		}
	}
	
	render = () => { 
		const pages = this.getCurrentPagesToDisplay();
		return <div>
			<Overview //payment history
				active={pages.overview}
				paymentHistory={this.state.paymentHistory}
				createNewPayment={this.createNewPayment}
				duplicateLastPayment={this.duplicateLastPayment} 
				openPayment={console.log.bind(console, 'editing payment')} />
			<Pitch
				active={pages.pitch}
				paymentDetails={this.state.newPayment} 
				updateField={this.updateField} 
				nextPage={this.setPage.bind(0,'rent-destination')} />
			<RentDestination
				active={pages.rentDestination}
				paymentDetails={this.state.newPayment} 
				updateField={this.updateField} />
			<RentSource
				active={pages.rentSource}
				paymentDetails={this.state.newPayment} 
				updateField={this.updateField} />
			<CreditCard
				active={pages.creditCard}
				paymentDetails={this.state.newPayment} 
				updateField={this.updateField} 
				ccInFlight={this.state.ccInFlight}
				setCCInFlight={e => this.setState({ccInFlight: e})}
				ccTokenizationErrors={this.state.ccTokenizationErrors}
				setCCTokenizationErrors={e => this.setState({ccTokenizationErrors: e})}
				ccTokenSaveErrorMessages={this.state.ccTokenSaveErrorMessages}
				setCCTokenSaveErrorMessages={e => this.setState({ccTokenSaveErrorMessages: e})}
				nextPage={this.setPage.bind(0,'confirmation')} />
			<Confirmation
				active={pages.confirmation}
				paymentDetails={this.state.newPayment} 
				updateField={this.updateField} />
			<ThankYou
				active={pages.thankYou}
				/>
			<ErrorPane
				active={pages.errorPane}
				goToEdit={this.setPage.bind(0,'pitch')} 
				goToStart={this.setPage.bind(0,'overview')} />
		</div>;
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
	
	static propTypes = {
		active: React.PropTypes.bool,
		paymentHistory: React.PropTypes.arrayOf(React.PropTypes.object).isRequired,
		createNewPayment: React.PropTypes.func.isRequired,
		duplicateLastPayment: React.PropTypes.func.isRequired,
		openPayment: React.PropTypes.func.isRequired,
	}
	
	render() {
		var isActive = true;
		return <div className={'step-pane'+(this.props.active?' active':'')}>
			<p className="greeting">good to see you again!</p>
			<div className="tiles">
				<div className="header-card">
					<button onClick={this.props.createNewPayment}>create new payment <img src="/images/icons/plus-circle.svg" /></button>
					<button onClick={this.props.duplicateLastPayment}>duplicate last payment <img src="/images/icons/plus-circle.svg" /></button>
				</div>
				
				{this.props.paymentHistory.reverse().map(payment => <PaymentCard
					key={payment.id}
					payment={payment}
					openPayment={this.props.openPayment.bind(0,payment)}
				/>)}
			</div>
		</div>;
	}
}



class Pitch extends React.Component {
	constructor(props) {
		super(props);
	}
	
	static propTypes = {
		active: React.PropTypes.bool,
		paymentDetails: React.PropTypes.object.isRequired,
		updateField: React.PropTypes.func.isRequired,
		nextPage: React.PropTypes.func.isRequired,
	}
	
	dueOnPikaday = null;
	bindDueOnPikaday = input => {
		this.dueOnPikaday = new Pikaday({ 
			field: input, 
			minDate: moment().add(4, 'days'),
			onSelect: date => this.props.updateField('dueOn', moment(date)),
			format: 'YYYY/MM/DD',
		});
	}
	
	render() {
		return <div id="pitch" className={'step-pane'+(this.props.active?' active':'')}>
			<h1>pay your rent online</h1>
			<div className="cell-table">
				<div>
					<label><h3>rent</h3></label>
					<span><MonetaryInput 
						rent={this.props.paymentDetails.rent||''} 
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
						value={this.props.paymentDetails.dueOn ? this.props.paymentDetails.dueOn.format('YYYY/MM/DD') : ''} 
						onChange={event => this.props.updateField('dueOn', event.target.value ? new Date(event.target.value) : null)}
						ref={this.bindDueOnPikaday}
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
				<p className="blurb">pay rent with any credit card, <strong>collect your points/miles/cashback</strong>, and we'll mail that cheque your landlord loves so much.</p>
				<p className="bullet-point"><img src="images/check.svg"/> powered by Canadian banks and credit card processors</p>{/*Can't use an actual <ul> here because it doesn't wrap around bank icons.*/}
				<div className="bank-icons"><img src="/images/bank-logos.svg"/></div>
				<p className="bullet-point"><img src="images/check.svg"/> your landlord doesn't have to use echopay</p>
				<p className="bullet-point"><img src="images/check.svg"/> full payment record available to prove your history</p>
				<p className="bullet-point"><img src="images/check.svg"/> set and forget, never miss a payment</p>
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
	
	static propTypes = {
		active: React.PropTypes.bool,
		paymentDetails: React.PropTypes.object.isRequired,
		updateField: React.PropTypes.func.isRequired,
	}
	
	render() {
		return <div id="rent-destination" className={'step-pane'+(this.props.active?' active':'')}>
			<StepBarTop/>
			<h2>your landlord</h2>
			<hr/>
			<div>
				<div>
					<div>who do you pay your rent to?</div>
					<input 
						placeholder="landlord's name"
						value={this.props.paymentDetails.landlordName||''} 
						onChange={this.props.updateField.bind(0,'landlordName')} />
					<input 
						placeholder="landlord's email"
						value={this.props.paymentDetails.landlordEmail||''} 
						onChange={this.props.updateField.bind(0,'landlordEmail')} />
				</div>
				<div>
					<div>where should we mail your rent to?</div>
					<span>
						<input 
							placeholder="address"
							value={this.props.paymentDetails.chequeDestAddress||''} 
							onChange={this.props.updateField.bind(0,'chequeDestAddress')} />
						<input 
							placeholder="suite #"
							value={this.props.paymentDetails.chequeDestSuite||''} 
							onChange={this.props.updateField.bind(0,'chequeDestSuite')} />
					</span>
					<input 
						placeholder="city"
						value={this.props.paymentDetails.chequeDestCity||''} 
						onChange={this.props.updateField.bind(0,'chequeDestCity')} />
					<span>
						<input 
							placeholder="province"
							value={this.props.paymentDetails.chequeDestProvince||''} 
							onChange={this.props.updateField.bind(0,'chequeDestProvince')} />
						<input 
							placeholder="postal code"
							value={this.props.paymentDetails.chequeDestPostalCode||''} 
							onChange={capitalizePostalCode.bind(0,this.props.updateField.bind(0,'chequeDestPostalCode'))} />{/*This always sets the cursor to the end, because React is glitchy.*/}
					</span>
				</div>
			</div>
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
	
	static propTypes = {
		active: React.PropTypes.bool,
		paymentDetails: React.PropTypes.object.isRequired,
		updateField: React.PropTypes.func.isRequired,
	}
	
	render() {
		return <div id="rent-source" className={'step-pane'+(this.props.active?' active':'')}>
			<h2>your address</h2>
			<hr/>
			<div>
				<div>
					<div>what's your name?</div>
					<input
						value={this.props.paymentDetails.name||''} 
						onChange={this.props.updateField.bind(0,'name')} />
				</div>
				<div>
					<div>where are you renting?</div>
					<span>
						<input 
							placeholder="address" 
							value={this.props.paymentDetails.chequeSrcAddress||''} 
							onChange={this.props.updateField.bind(0,'chequeSrcAddress')} />
						<input 
							placeholder="suite #" 
							value={this.props.paymentDetails.chequeSrcSuite||''} 
							onChange={this.props.updateField.bind(0,'chequeSrcSuite')} />
					</span>
					<input 
						placeholder="city" 
						value={this.props.paymentDetails.chequeSrcCity||''} 
							onChange={this.props.updateField.bind(0,'chequeSrcCity')} />
					<span>
						<input 
							placeholder="province" 
							value={this.props.paymentDetails.chequeSrcProvince||''} 
							onChange={this.props.updateField.bind(0,'chequeSrcProvince')} />
						<input 
							placeholder="postal code" 
							value={this.props.paymentDetails.chequeSrcPostalCode||''} 
							onChange={capitalizePostalCode.bind(0,this.props.updateField.bind(0,'chequeSrcPostalCode'))} />
					</span>
				</div>
			</div>
			<StepBarBottom/>
		</div>;
	}
}



class CreditCard extends React.Component {
	static propTypes = {
		active: React.PropTypes.bool,
		paymentDetails: React.PropTypes.object.isRequired,
		updateField: React.PropTypes.func.isRequired,
		nextPage: React.PropTypes.func.isRequired,
		ccInFlight: React.PropTypes.string.isRequired,
		setCCInFlight: React.PropTypes.func.isRequired,
		ccTokenizationErrors: React.PropTypes.arrayOf(React.PropTypes.string),
		setCCTokenizationErrors: React.PropTypes.func.isRequired,
		ccTokenSaveErrorMessages: React.PropTypes.object,
		setCCTokenSaveErrorMessages: React.PropTypes.func.isRequired,
	}
	
	_monerisWindow = null
	
	componentWillMount = () =>
		window.addEventListener('message', this.monerisTokenCallback, false)
	
	componentWillUnmount = () =>
		window.removeEventListener('message', this.monerisTokenCallback, false)
	
	onNextPage = () => {
		this.props.nextPage();
		this._monerisWindow.postMessage('','https://esqa.moneris.com/HPPtoken/index.php'); //dev/prod: Change link according to table in https://developer.moneris.com/Documentation/NA/E-Commerce%20Solutions/Hosted%20Solutions/Hosted%20Tokenization#temptoken
		this.props.setCCInFlight('moneris');
	}
	
	//Handle the callback containing the moneris token, or the error message.
	monerisTokenCallback = e => {
		var origin = e.origin || e.originalEvent.origin;
		if(origin !== 'https://esqa.moneris.com' && origin !== 'https://www3.moneris.com') {
			return;
		}
		
		this.props.setCCInFlight('no');
		var responseData = JSON.parse(e.data);
		
		this.props.setCCTokenizationErrors(
			responseData.responseCode.filter(c=>c!=='001').sort() );
		
		const _this = this;
		//document.getElementById("moneris-response").innerHTML = e.origin + " SENT " + " - " + responseData.responseCode + "-" + responseData.dataKey + "-" + responseData.errorMessage;
		if(this.props.ccTokenizationErrors && this.props.ccTokenizationErrors.length === 0) {
			_this.props.setCCInFlight('cityecho');
			ce.base.getJsonPromise('POST', '/api/0.1/savePaymentToken?temporaryToken='+responseData.dataKey+'&email='+encodeURIComponent(this.props.paymentDetails.email||''))
			.catch(function(err) {
				_this.props.setCCInFlight('no');
				
				if(err.status === 400) {
					_this.props.setCCTokenSaveErrorMessages({
						cityecho: [],
						moneris: err.obj.messages,
						bank: err.obj.additionalMessages,
					});
				} else {
					_this.props.setCCTokenSaveErrorMessages({
						cityecho: [err.message],
						moneris: [],
						bank: [],
					});
				}
				
				throw err;
			})
			.then(function(resp) {
				_this.props.setCCInFlight('no');
				
				_this.props.setCCTokenSaveErrorMessages({
					cityecho: [],
					moneris: [],
					bank: [],
				});
				
				console.log('registered credit card', resp.preferred_payment_method_id);
				_this.props.updateField('perferredCreditCard', resp.preferred_payment_method_id);
			});
		}
	}
	
	//background:"+encodeURIComponent(getComputedStyle(document.body).backgroundColor)+";
	//test cc: 4761739012345603 / 1234 / 123
	render() {
		return <div id="credit-card" className={'step-pane'+(this.props.active?' active':'')}>
			<h2>Payment Details</h2>
			<hr/>
			<p>Enter your credit or debit card. It will be charged a few days before your rent is due.</p>
			<iframe 
				ref={r => r && (this._monerisWindow = r.contentWindow)} 
				id="moneris-frame" 
				frameBorder="0" 
				width="200px" 
				height="30px" 
				src={[
					"https://esqa.moneris.com/HPPtoken/index.php?id=htH8O594N6IE8HL", //This contains the store ID, and is generated in the store admin panel → hosted tokenization. See the second paragraph of https://developer.moneris.com/Documentation/NA/E-Commerce%20Solutions/Hosted%20Solutions/Hosted%20Tokenization
					"enable_exp=1",
					"enable_cvd=1",
					"display_labels=2",
					"cvd_label=CCV",
					"css_body=css_textbox=border-width:2px;",
					"css_textbox_pan=width:140px;", //We can't set the background colour on error, because it would refresh the whole iframe and clear all the fields.
					"css_textbox_exp=width:70px;",
					"css_textbox_cvd=width:70px;",
				].join('&')} />
			{this.props.ccTokenizationErrors && this.props.ccTokenizationErrors.length ?
				<div id="moneris-response">
					<h3>{this.props.ccTokenizationErrors.length === 1 
							? "There is an error with your credit card."
							: "There are some errors with your credit card."
					}</h3>
					<ul>{this.props.ccTokenizationErrors
						.map(num => <li key={num}>{monerisCardProcessingResponseCodes[num]}</li>)
					}</ul>
				</div>
			: this.props.ccTokenSaveErrorMessages.cityecho && this.props.ccTokenSaveErrorMessages.cityecho.length || this.props.ccTokenSaveErrorMessages.moneris && this.props.ccTokenSaveErrorMessages.moneris.length || this.props.ccTokenSaveErrorMessages.bank && this.props.ccTokenSaveErrorMessages.bank.length ?
				<div id="moneris-response">
					<h3>There was an error processing your credit card."</h3>
					<span>Your credit card appears valid, but something went wrong when we tried to process it. As follows:</span>
					<ul>
						{this.props.ccTokenSaveErrorMessages.cityecho.length 
							&& <li>Cityecho reported: {this.props.ccTokenSaveErrorMessages.cityecho.join(', ')}</li>}
						{this.props.ccTokenSaveErrorMessages.moneris.length 
							&& <li>The credit card people reported: {this.props.ccTokenSaveErrorMessages.moneris.join(', ')}</li>}
						{this.props.ccTokenSaveErrorMessages.bank.length 
							&& <li>The bank reported: {this.state.tokenSaveErrorMessages.bank.join(', ')}</li>}
					</ul>
				</div>
			: null
			}
			
			<input type="button" onClick={this.onNextPage} value="next" />
			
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
	
	static propTypes = {
		active: React.PropTypes.bool,
		paymentDetails: React.PropTypes.object.isRequired,
		updateField: React.PropTypes.func.isRequired,
	}
	
	submitPayment = () => {
		ce.base.getJsonPromise('POST', '/api/0.1/addEchopayPayment');
	}
	
	render() {
		return <div className={'step-pane'+(this.props.active?' active':'')}>
			<StepBarTop/>
			<ul>
				<li style={{ color:this.props.paymentDetails.rent?null:'maroon' }}>Rent is: {this.props.paymentDetails.rent}</li>
				<li style={{ color:this.props.paymentDetails.dueOn?null:'maroon' }}>Due On is: {this.props.paymentDetails.dueOn.toString()}</li>
				<li style={{ color:this.props.paymentDetails.frequency?null:'maroon' }}>Frequency is: {this.props.paymentDetails.frequency}</li>
				<li style={{ color:this.props.paymentDetails.email?null:'maroon' }}>Email is: {this.props.paymentDetails.email}</li>
				<li style={{ color:this.props.paymentDetails.name?null:'maroon' }}>Name is: {this.props.paymentDetails.name}</li>
				<li style={{ color:this.props.paymentDetails.landlordName?null:'maroon' }}>Landlord Name is: {this.props.paymentDetails.landlordName}</li>
				<li style={{ color:this.props.paymentDetails.landlordEmail?null:'maroon' }}>Landlord Email is: {this.props.paymentDetails.landlordEmail}</li>
				<li style={{ color:this.props.paymentDetails.chequeDestAddress?null:'maroon' }}>Cheque Dest Address is: {this.props.paymentDetails.chequeDestAddress}</li>
				<li style={{ color:this.props.paymentDetails.chequeDestSuite?null:'maroon' }}>Cheque Dest Suite is: {this.props.paymentDetails.chequeDestSuite}</li>
				<li style={{ color:this.props.paymentDetails.chequeDestCity?null:'maroon' }}>Cheque Dest City is: {this.props.paymentDetails.chequeDestCity}</li>
				<li style={{ color:this.props.paymentDetails.chequeDestProvince?null:'maroon' }}>Cheque Dest Province is: {this.props.paymentDetails.chequeDestProvince}</li>
				<li style={{ color:this.props.paymentDetails.chequeDestPostalCode?null:'maroon' }}>Cheque Dest Postal Code is: {this.props.paymentDetails.chequeDestPostalCode}</li>
				<li style={{ color:this.props.paymentDetails.chequeSrcAddress?null:'maroon' }}>Cheque Src Address is: {this.props.paymentDetails.chequeSrcAddress}</li>
				<li style={{ color:this.props.paymentDetails.chequeSrcSuite?null:'maroon' }}>Cheque Src Suite is: {this.props.paymentDetails.chequeSrcSuite}</li>
				<li style={{ color:this.props.paymentDetails.chequeSrcCity?null:'maroon' }}>Cheque Src City is: {this.props.paymentDetails.chequeSrcCity}</li>
				<li style={{ color:this.props.paymentDetails.chequeSrcProvince?null:'maroon' }}>Cheque Src Province is: {this.props.paymentDetails.chequeSrcProvince}</li>
				<li style={{ color:this.props.paymentDetails.chequeSrcPostalCode?null:'maroon' }}>Cheque Src Postal Code is: {this.props.paymentDetails.chequeSrcPostalCode}</li>
				<li style={{ color:this.props.paymentDetails.perferredCreditCard?null:'maroon' }}>Perfered Credit Card ID is: {this.props.paymentDetails.perferredCreditCard}</li>
			</ul>
			<button onClick={this.submitPayment}>confirm</button>
			<StepBarBottom/>
		</div>;
	}
}



class ThankYou extends React.Component {
	static propTypes = {
		active: React.PropTypes.bool,
	}
	
	render() {
		return <div className={'step-pane'+(this.props.active?' active':'')}>
			<StepBarTop/>
			Thank You
			<StepBarBottom/>
		</div>;
	}
}



class ErrorPane extends React.Component {
	static propTypes = {
		active: React.PropTypes.bool,
		goToEdit: React.PropTypes.func.isRequired,
		goToStart: React.PropTypes.func.isRequired,
	}
	
	render() {
		return <div className={'step-pane'+(this.props.active?' active':'')}>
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