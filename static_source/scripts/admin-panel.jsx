/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";
ce.flags.pageHandlesLogout = true;



const joinAdminPanel = () => ce.socket && ce.socket.emit('subscribe', { group:'admin-panel' });
joinAdminPanel(); ce.socket && ce.socket.on('connect', joinAdminPanel);

const notifyAdmin = opts => ce.store.get('adminPanel/showNotifications') && ce.base.notify(opts) || Promise.resolve(null);



ce.store.get('adminPanel/showNotifications') 
	&& document.querySelector('#notifications-status').setAttribute('is', 'enabled');

document.querySelector('#enable-notifications').addEventListener('click', ()=>{
	Notification.requestPermission().then(status=>{
		if(status !== 'granted') { return console.log('notifications not granted by user'); }
		
		notifyAdmin({
			title: "Notifications Enabled",
			body: "As long as the admin panel is loaded, events will pop up here as they happen.",
			timeout: 10000,
		});
		
		ce.store.set('adminPanel/showNotifications', true);
		document.querySelector('#notifications-status').setAttribute('is', 'enabled');
	});
});

document.querySelector('#disable-notifications').addEventListener('click', ()=>{
	ce.store.set('adminPanel/showNotifications', false);
	document.querySelector('#notifications-status').setAttribute('is', 'disabled');
});



//Master class to mount all the panels in.
Promise.resolve().then(() => //DDR 2017-04-01: Let the rest of everything load, keep the tabs code together. This is an alternative to putting this line at the end of the file and splitting up the tab code. Putting the whole shebang at the end of the file would work too, but it's really nice to have the 'part under construction' of the file be the end. Easy to find as you jump around.
	ReactDOM.render(<Tabs/>, document.querySelector('#tabs')) );
class Tabs extends React.Component {
	constructor(props) {
		super(props);
		this.state = {
			selectedTab: location.hash[1] && location.hash.slice(1) || this.tabs[5].id,
		};
	}
	
	selectTabFromValue = event => {
		this.setState({ selectedTab:event.target.value });
		location.hash = event.target.value;
	}
	
	tabs = Object.freeze([{ 
		id: 'rop-emails',
		name: <span>Rentopedia Email Signups.csv</span>,
		html: <RentopediaSearches
			apiEndpoint="/api/0.1/rentopediaEmailSignups" 
			wsEvent="rentopediaEmailSignup"
			notificationTitle="Email Signup"
			notificationText="Someone signed up for search updates." />,
	},{
		id: 'rop-searches',
		name: <span>Rentopedia Session Searches.csv</span>,
		html: <RentopediaSearches 
			apiEndpoint="/api/0.1/rentopediaPastSearches" 
			wsEvent="rentopediaSearch"
			notificationTitle="Rentopedia Search"
			notificationText="A search criteria was changed on Rentopedia." />,
	},{
		id: 'newsletter',
		name: <span>Newsletter Email Signups.csv</span>,
		html: <NewsletterEmailSignups/>,
	},{
		id: 'chat',
		name: <span>Chat Moderation</span>,
		html: <ChatModeration/>,
	},{
		id: 'api',
		name: <span>API Status</span>,
		html: <APIStatus/>,
	},{
		id: 'batch',
		name: <span>Echopay Batch Processing</span>,
		html: <EchopayBatch/>,
	}])
	
	render = ()=>{
		console.timeStamp("rendered tabs");
		return <div>
			<div id="tab-pane">
				<h2 id="tabs-header">Tabs</h2>
				<ol id="tab-list">
					{this.tabs.map(tab => <li
						key={tab.id}
						className={tab.id===this.state.selectedTab?`active`:null} >
						<label>
							<input
								type="radio"
								name="tab-names"
								value={tab.id}
								checked={tab.id===this.state.selectedTab}
								onChange={this.selectTabFromValue} />
							{tab.name}
						</label>
					</li>)}
				</ol>
			</div>
			<div id="active-tab-pane">
				{this.tabs.map(tab => 
					<div
						key={tab.id}
						id={tab.id}
						className={`tab-pane${tab.id===this.state.selectedTab?` active`:``}`} >
						{tab.html}
					</div>
				)}
			</div>
		</div>;
	} 
}



///////////////////////
// INDIVIDUAL PANELS //
///////////////////////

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
			notifyAdmin({
				title: this.props.notificationTitle,
				body: this.props.notificationText,
			})
		);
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
		return <div className="rop-email-signups"> 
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
				<span>&zwj;</span> {/*Select table when mouse dragged to bottom.*/}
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
			notifyAdmin({
				title: "Newsletter Signup",
				body: "Someone signed up for the Cityecho newsletter.",
			})
		);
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
		return <div className="rop-email-signups"> 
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
			<span>&zwj;</span> {/*Select table when mouse dragged to bottom.*/}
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



class APIStatus extends React.Component {
	constructor(props) {
		super(props);
		this.state = { 
			restartable: null, //don't know yet
			haveSocket: ce.socket ? ce.socket.connected : false,
			socketHasBeenDisconnected: false,
			canLoadHtml: true,
			numActiveBatches: -1,
		};
		
		this.checkRestartability(true);
	}
	
	recordSocketConnected = () => {
		this.setState({
			haveSocket: true,
		});
		this.checkRestartability();
		this.testLoadingHTML();
		this.state.socketHasBeenDisconnected ? notifyAdmin({ title:"CE API Connected" }) : null;
	}
	
	recordSocketDisconnected = () => {
		this.setState({
			haveSocket: false,
			socketHasBeenDisconnected: true,
		});
		this.checkRestartability();
		this.testLoadingHTML();
		this.state.socketHasBeenDisconnected ? notifyAdmin({ 
			title: "CE API Connection Lost",
			body: "The Cityecho API may be down, or this device may simply be offline.",
			timeout: 10000,
		}) : null;
	}
	
	checkRestartability = quiet => {
		quiet || this.setState({ restartable:null });
		ce.base.getJsonPromise('get', '/api/0.1/restart')
			.then(restartable=>this.setState({ restartable }))
			.catch(err => this.state.restartable === null ? this.setState({ restartable:false }) : null);
	}
	
	testLoadingHTMLTimeout
	testLoadingHTML = () => {
		if(this.state.haveSocket && this.state.canLoadHtml) { return; } //If we have a websocket, we should be able to load HTML too.
		fetch('/ping', { method:'GET', credentials:'same-origin', timeout:5000 })
		.then(ce.base.checkResponse)
		.then(resp => {
			if(resp.status < 200 || resp.status >= 300) { 
				throw new Error(resp.statusText); }
			this.setState({ canLoadHtml:true });
		})
		.catch(err => this.setState({ canLoadHtml:false }));
	}
	
	componentWillMount() {
		ce.socket && ce.socket.on('connect', this.recordSocketConnected);
		ce.socket && ce.socket.on('disconnect', this.recordSocketDisconnected);
		ce.socket && ce.socket.on('batchStateChange', r=>this.setState(r)); //setState must be wrapped
		this.testLoadingHTMLTimeout = setInterval(this.testLoadingHTML, 15000);
	}
	
	componentWillUnmount() {
		ce.socket && ce.socket.off('connect', this.recordSocketConnected);
		ce.socket && ce.socket.off('disconnect', this.recordSocketDisconnected);
		ce.socket && ce.socket.off('batchStateChange', r=>this.setState(r));
		clearInterval(this.testLoadingHTMLTimeout);
	}
	
	restart = () => {
		ce.base.modal({
			title: "Restart API?",
			text: !this.state.numActiveBatches
				? `Restarting the API could really mess with something. It's not a graceful process.`
				: `Restarting the API will cancel ${this.state.numActiveBatches} running ${this.state.numActiveBatches===1?'batch':'batches'}. This risks desyncing and breaking CityEcho payments!`
		}).then(()=>{
			this.setState({ restartable: false });
			return ce.base.getJsonPromise('post', '/api/0.1/restart');
		});
	}
	
	render() {
		return <div id="restart-api">
			<p>Status: {
				this.state.restartable
					? <span>The API {<span className="success">is connected</span>} and {<span className="success">restartable</span>}.</span>
					: this.state.haveSocket
						? <span>The API {<span className="success">is connected</span>} but not restartable, probably due to ongoing batch processing.</span>
						: <span>The API {<span className="error">is disconnected</span>}, and cannot be restarted.</span>
			} {
				this.state.numActiveBatches ? <span>However, it is running {this.state.numActiveBatches} {this.state.numActiveBatches===1?'batch':'batches'} and <b>should not be restarted</b>.</span> : null
			} {
				this.state.canLoadHtml
					? <span>The HTTP server {<span className="success">is responding</span>} to requests.</span>
					: <span>The HTTP server {<span className="error">is not responding</span>} to requests.</span>
			}</p>
			<button 
				disabled={!this.state.restartable}
				onClick={this.restart}
			>emergency restart</button>
			<div>
				<p className="indented">This button restarts the API. This will close all ongoing uploads, cause all requests to be stopped mid-processing. This may cause inconsistencies in the data, especially with Echopay. Additionally, restarting the API too quickly may trip a failsafe and cause it to remain off.</p>
				<br/>
				<p>You have been warned.</p>
			</div>
		</div>;
	} 
}



class EchopayBatch extends React.Component {
	constructor(props) {
		super(props);
		this.state = { 
			previousBatchRuns: [],
			numActiveBatches: -1,
		};
		
		const getBatchHistory = () => 
			ce.base.getJsonPromise('get', '/api/0.1/triggerEchopayBatch')
				.then(batchHistory=>this.setState(batchHistory));
				
		getBatchHistory();
		setInterval(getBatchHistory, 1000*60*5);
	}
	
	componentWillMount = () => {
		ce.socket && ce.socket.on('batchStateChange', r=>this.setState(r)); //setState must be wrapped
	}
	
	componentWillUnmount = () => {
		ce.socket && ce.socket.off('batchStateChange', r=>this.setState(r));
	}
	
	shortenDecimal = (value, places) => {
		var bits = new RegExp(`(\\d*\\.\\d{0,${places}})\\d*(\\w*)`).exec(value);
		return bits[1] + bits[2];
	}
	
	render() {
		return <div id="echopay-batch">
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
						{this.state.previousBatchRuns.slice(0).reverse().map(record=>
							<tr key={record.start} className={record.error?'error':null}>
								<td>{moment(record.start).format('YYYY-MM-DD h:mm a')} <span className="note">({moment(record.start).fromNow()})</span></td>
								<td className={parseFloat(record.duration, 10) > 60 ? 'error' : null}>
									{this.shortenDecimal(record.duration, 2)}
								</td>
								<td className={record.error ? 'error' : null}>{record.error||'-'}</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
			<p>
				Batches are scheduled to run on the hour.
				{this.state.numActiveBatches?` (${this.state.numActiveBatches} running)`:''}
			</p>
			<button onClick={()=>ce.base.getJsonPromise('post', '/api/0.1/triggerEchopayBatch')}>
				Run Now
			</button>
		</div>;
	} 
}