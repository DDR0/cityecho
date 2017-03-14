/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";
ce.flags.pageHandlesLogout = true;



const joinAdminPanel = () => ce.socket && ce.socket.emit('subscribe', { group:'admin-panel' });
joinAdminPanel(); ce.socket && ce.socket.on('connect', joinAdminPanel);



ce.store.get('adminPanel/showNotifications') 
	&& document.querySelector('#notifications-status').setAttribute('is', 'enabled');

document.querySelector('#enable-notifications').addEventListener('click', ()=>{
	Notification.requestPermission().then(status=>{
		if(status !== 'granted') { return console.log('notifications not granted by user'); }
		
		var notification = new Notification("Notifications Enabled", {
			body: "As long as the admin panel is loaded, events will pop up here as they happen.",
			icon: '/images/temp-icon-black.svg',
		});
		setTimeout(ce.bound(notification, 'close'), 10000);
		notification.addEventListener('click', evt=>evt.target.close());
		
		ce.store.set('adminPanel/showNotifications', true);
		document.querySelector('#notifications-status').setAttribute('is', 'enabled');
	});
});

document.querySelector('#disable-notifications').addEventListener('click', ()=>{
	ce.store.set('adminPanel/showNotifications', false);
	document.querySelector('#notifications-status').setAttribute('is', 'disabled');
});



class RentopediaSearches extends React.Component {
	static propTypes = {
		apiEndpoint: React.PropTypes.string.isRequired,
		wsEvent: React.PropTypes.string,
		notificationTitle: React.PropTypes.string.isRequired,
		notificationText: React.PropTypes.string.isRequired,
	}
	
	constructor(props) {
		super(props);
		
		this.state = { 
			netError: '',
			records: [],
		};
		
		this.refreshRecords();
		document.addEventListener('ceGeneralUpdate', this.refreshRecords);
		ce.socket && ce.socket.on(this.props.wsEvent, data => this.setState({ 
			records: [data].concat(this.state.records)
				.reduce((a,b)=>(1+a.find(a=>a.user_id===b.user_id))?a:a.concat(b), []) //remove duplicate ids
				.sort( (a,b)=>(a.creation_date<b.creation_date)*2-1 )
		}));
		ce.socket && ce.socket.on(this.props.wsEvent, data => 
			(ce.store.get('adminPanel/showNotifications')
			&& window.Notification
			&& Notification.requestPermission() 
			|| {then:()=>{}}
			).then(status=>{
				var notification = new Notification(this.props.notificationTitle, {
					body: this.props.notificationText,
					icon: '/images/temp-icon-black.svg',
				});
				setTimeout(ce.bound(notification, 'close'), 2000);
				notification.addEventListener('click', evt=>evt.target.close());
			}));
	}
	
	refreshRecords = ()=>{
		this.state.records.length === 0 || this.setState({records:[]});
		return ce.base.getJsonPromise('get', this.props.apiEndpoint)
			.then(records=>this.setState({ 
				records: records
					.sort( (a,b)=>(a.creation_date<b.creation_date)*2-1 ),
				netError: '',
			}))
			.catch(err=>this.setState({ netError:err.message }));
	}
	
	render() {
		if(this.state.netError) { return <div className="netError">Error: {this.state.netError}</div>; }
		return <div id="rop-email-signups"> 
			<table>
				<thead>
					<tr>
						<th>User ID</th>
						<th>Email</th>
						<th>Creation Date</th>
						<th>Rent</th>
						<th>Address</th>
						<th>Lat</th>
						<th>Lng</th>
						<th>Bedrooms</th>
						<th>Full Bathrooms</th>
						<th>Half Bathrooms</th>
						<th>Furnishings</th>
						<th>Targeted At</th>
					</tr>
				</thead>
				<tbody>
					{this.state.records.map(record=>
						<tr key={record.user_id + '@' + record.creation_date}>{/*user_id as opposed to email, because email might not exist for the auto-saved session searches*/}
							<td>{record.user_id}</td>
							<td>{record.email}</td>
							<td>{moment(record.creation_date).format('YYYY-MM-DD h:mm a')} <span className="note">({moment(record.creation_date).fromNow()})</span></td>
							<td>{record.rent}</td>
							<td>{record.address}</td>
							<td>{record.location && record.location.y.toString(10).slice(0,6)}</td>
							<td>{record.location && record.location.x.toString(10).slice(0,8)}</td>
							<td>{record.bedrooms}</td>
							<td>{record.full_bathrooms}</td>
							<td>{record.half_bathrooms}</td>
							<td>{record.furnishings}</td>
							<td>{record.targeted_at}</td>
						</tr>
					)}
				</tbody>
			</table>
		</div>;
	}
}



class NewsletterEmailSignups extends React.Component {
	constructor(props) {
		super(props);
		this.state = { 
			netError: '',
			records: [],
		};
		
		this.refreshRecords();
		document.addEventListener('ceGeneralUpdate', this.refreshRecords);
		ce.socket && ce.socket.on('newsletterEmailSignup', data => this.setState({ 
			records: this.state.records
				.concat(data)
				.sort( (a,b)=>(a.creation_date<b.creation_date)*2-1 )
		}));
		ce.socket && ce.socket.on('newsletterEmailSignup', data => 
			(ce.store.get('adminPanel/showNotifications')
			&& window.Notification
			&& Notification.requestPermission() 
			|| {then:()=>{}}
			).then(status=>{
				var notification = new Notification("Newsletter Signup", {
					body: "Someone signed up for the Cityecho newsletter.",
					icon: '/images/temp-icon-black.svg',
				});
				setTimeout(ce.bound(notification, 'close'), 2000);
				notification.addEventListener('click', evt=>evt.target.close());
			}));
	}
	
	refreshRecords = ()=>{
		this.state.records.length === 0 || this.setState({records:[]});
		return ce.base.getJsonPromise('get', '/api/0.1/newsletterEmailSignups')
			.then(records=>this.setState({ 
				records: records
					.sort( (a,b)=>(a.creation_date<b.creation_date)*2-1 ),
				netError: '',
			}))
			.catch(err=>this.setState({ netError:err.message }));
	}
	
	render() {
		if(this.state.netError) { return null; }
		return <div id="rop-email-signups"> 
			<table>
				<thead>
					<tr>
						<th>Email</th>
					</tr>
				</thead>
				<tbody>
					{this.state.records.map(record=>
						<tr key={record.email}>
							<td>{record.email}</td>
						</tr>
					)}
				</tbody>
			</table>
		</div>;
	} 
}



class ChatModeration extends React.Component {
	constructor(props) {
		super(props);
		this.state = { 
			messages: [],
			chats: [],
			filterPattern: '',
			alertPattern: '',
		};
	}
	
	clearRecords = ()=>this.setState({ messages:[], chats:[] });
	
	recordNewMessage = data => {
		this.recordExistingMessage(data);
	};
	
	//TODO: Record new chat when we can create them.
	
	
	//loadUserChat
	//loadUserChatMessage
	recordExistingMessage = data => this.setState({ 
		messages: this.state.messages
			.concat(data)
			.sort( (a,b)=>(a.creation_date<b.creation_date)*2-1 )
	});
	
	componentWillMount() {
		document.addEventListener('ceGeneralUpdate', this.clearRecords);
		
		ce.socket && ce.socket.on('loadUserChatMessage', this.recordExistingMessage);
		ce.socket && ce.socket.on('userChatMessage', this.recordNewMessage);
	}
	
	componentWillUnmount() {
		document.removeEventListener('ceGeneralUpdate', this.clearRecords);	
		
		ce.socket && ce.socket.off('loadUserChatMessage', this.recordExistingMessage);
		ce.socket && ce.socket.off('userChatMessage', this.recordNewMessage);
	}
	
	render() {
		return <div> 
			<input placeholder="filter" />
			<input placeholder="alert" /> (use | to separate words) <br/>
			{JSON.stringify(this.state.messages)}
		</div>;
	} 
}



class RestartAPI extends React.Component {
	constructor(props) {
		super(props);
		this.state = { 
			restartable: false,
		};
		
		ce.base.getJsonPromise('get', '/api/0.1/restart')
			.then(restartable=>this.setState({ restartable }));
	}
	
	restart = () => {
		ce.base.modal({
			title: "Restart API?",
			text: "Restarting the API could really mess with something. It's not a graceful process.",
		}).then(()=>{
			this.setState({ restartable: false });
			return ce.base.getJsonPromise('post', '/api/0.1/restart');
		});
	}
	
	render() {
		return <div> 
			<button 
				disabled={!this.state.restartable}
				onClick={this.restart}
			>emergency restart</button>
			<p>This button restarts the API. This will close all ongoing uploads, cause all requests to be stopped mid-processing. This may cause inconsistencies in the data, especially with Echopay. Additionally, restarting the API too quickly may trip a failsafe and cause it to remain off.</p>
			<p>You have been warned.</p>
		</div>;
	} 
}



class EchopayBatch extends React.Component {
	constructor(props) {
		super(props);
		this.state = { 
			previousBatchRuns: [],
			scheduledInMinutes: -1,
		};
		
		const getBatchHistory = () => 
			ce.base.getJsonPromise('get', '/api/0.1/triggerEchopayBatch')
				.then(batchHistory=>this.setState(batchHistory));
				
		getBatchHistory();
		setInterval(getBatchHistory, 1000*60*5);
	}
	
	render() {
		return <div>
			<div id='echopay-batch-history-table'>
				<table>
					<thead>
						<tr>
							<th>Run Date</th>
							<th>Duration</th>
							<th>Error</th>
						</tr>
					</thead>
					<tbody>
						{this.state.previousBatchRuns.reverse().map(record=>
							<tr key={record.start} className={record.error?'error':null}>
								<td>{moment(record.start).format('YYYY-MM-DD h:mm a')} <span className="note">({moment(record.start).fromNow()})</span></td>
								<td>{record.duration}ms</td>
								<td>{record.error||'-'}</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
			<p>The next payment is scheduled to be processed in {this.state.scheduledInMinutes} {this.state.scheduledInMinutes===1?'minute':'minutes'}.</p>
			<button onClick={()=>ce.base.getJsonPromise('post', '/api/0.1/triggerEchopayBatch')}>
				process now
			</button>
		</div>;
	} 
}





ReactDOM.render(<RentopediaSearches 
	apiEndpoint="/api/0.1/rentopediaEmailSignups" 
	wsEvent="rentopediaEmailSignup"
	notificationTitle="Email Signup"
	notificationText="Someone signed up for search updates."
/>, document.querySelector('#search-email-signups'));
ReactDOM.render(<RentopediaSearches 
	apiEndpoint="/api/0.1/rentopediaPastSearches" 
	wsEvent="rentopediaSearch"
	notificationTitle="Rentopedia Search"
	notificationText="A search criteria was changed on Rentopedia."
/>, document.querySelector('#search-sessions'));
ReactDOM.render(<NewsletterEmailSignups 
/>, document.querySelector('#newsletter-email-signups'));
ReactDOM.render(<ChatModeration 
/>, document.querySelector('#chat-moderation'));
ReactDOM.render(<RestartAPI 
/>, document.querySelector('#restart-api'));
ReactDOM.render(<EchopayBatch 
/>, document.querySelector('#echopay-batch'));