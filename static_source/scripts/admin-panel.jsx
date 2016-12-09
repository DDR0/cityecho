/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, GoogleMapLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";
ce.flags.pageHandlesLogout = true;

class RentopediaSearches extends React.Component {
	constructor(props) {
		super(props);
		
		this.state = { 
			netError: '',
			records: [],
		};
		
		this.refreshRecords();
		setInterval(this.refreshRecords, 5*60*1000); //Poll every 5 minutes.
		document.addEventListener('ceGeneralUpdate', this.refreshRecords);
	}
	
	refreshRecords = ()=>{
		this.state.records.length === 0 || this.setState({records:[]});
		return ce.base.getJsonPromise('get', this.props.apiEndpoint)
			.then(records=>this.setState({ 
				records:records
					.sort( (a,b)=>(a.creation_date<b.creation_date)*2-1 ),
				netError:'',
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
							<td>{record.location.y.toString(10).slice(0,6)}</td>
							<td>{record.location.x.toString(10).slice(0,8)}</td>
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

RentopediaSearches.propTypes = {
	apiEndpoint:React.PropTypes.string.isRequired,
};

class NewsletterEmailSignups extends React.Component {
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
	
	constructor(props) {
		super(props);
		this.state = { 
			netError: '',
			records: [],
		};
		
		this.refreshRecords();
		setInterval(this.refreshRecords, 5*60*1000); //Poll every 5 minutes.
		document.addEventListener('ceGeneralUpdate', this.refreshRecords);
	}
	
	refreshRecords = ()=>{
		this.state.records.length === 0 || this.setState({records:[]});
		return ce.base.getJsonPromise('get', '/api/0.1/newsletterEmailSignups')
			.then(records=>this.setState({ records:records, netError:'' }))
			.catch(err=>this.setState({ netError:err.message }));
	}
}

DOMContentLoadedPromise.then( ()=>{
	ReactDOM.render(<RentopediaSearches apiEndpoint="/api/0.1/rentopediaEmailSignups"/>, document.querySelector('#search-email-signups'));
	ReactDOM.render(<RentopediaSearches apiEndpoint="/api/0.1/rentopediaPastSearches"/>, document.querySelector('#search-sessions'));
	ReactDOM.render(<NewsletterEmailSignups />, document.querySelector('#newsletter-email-signups'));
});