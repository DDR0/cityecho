/* jshint node: true, smarttabs: true, esversion: 6, proto: true */
// This server exposes the database to the web.

"use strict";
const dbName = 'CityEcho';
const sqlStatementLogging = true; //Print out each statement as it's queued to run.
const httpPort = 8003; //listen on localhost for nginx

const http = require('http');
const sql = require('mysql2');

const ERR_COULD_NOT_CONNECT_TO_DATABASE = -1; //Todo: Switch to reconnection-based failure handler instead of just bailing.

const log = console.log.bind(console);
const warn = console.warn.bind(console);
const error = console.error.bind(console);



//Separate DB read/write connections, makes it easier for me to avoid accidentally updating something.
const useLocalDB = !!((process.env.CE_ENV||'').indexOf('local')+1);
log(`Using local database: ${useLocalDB}. Connecting…`);
const conRead = sql.createConnection(
	useLocalDB ? { 
		database: dbName, 
		multipleStatements: true, //Works for query() but not for execute(). OK to use in this script because we don't accept untrusted user input, so we don't have to defend against injection attacks.
		user: 'ce-setup-script',
		password:'cKGOaaDh69uYURp4aYsmNDbpcbxVgl',
	} : {
		host: 'ce.cxv7uvqo0pde.us-west-2.rds.amazonaws.com',
		database: dbName, 
		user: 'super',
		password:'JwsvITBoH3JClaILDlzIomw8MqhfSE',
	}
);
const conWrite = sql.createConnection(
	useLocalDB ? { 
		database: dbName, 
		user: 'ce-api-writer',
		password:'hiKB-vx2SDAuN7K--s_Sl6P4QW5m7A',
	} : { 
		host: 'ce.cxv7uvqo0pde.us-west-2.rds.amazonaws.com',
		database: dbName, 
		user: 'super',
		password:'JwsvITBoH3JClaILDlzIomw8MqhfSE',
	}
);
log('Connected to DB.');


// Promise Sql (Read/Write) Execution: Given a query and optional params, return a promise for an executed sql query.
// This works around the issue of having to manually check query success in each callback. Probably,
//   during normal use, this wouldn't be an issue because you'd perform one query to get the results you need.
conRead.config.namedPlaceholders = true;
const psrExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log('sql psrExec executing:', query, 'with', params||{});
		conRead.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const psrFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log(`sql psrFunc ${func}`);
		conRead[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};
conWrite.config.namedPlaceholders = true;
const pswExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log('sql pswExec executing:', query, 'with', params||{});
		conWrite.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const pswFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log(`sql pswFunc ${func}`);
		conWrite[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};



//Set up the http interface for nginx.
const srv = http.createServer(respondToHttpRequest);
srv.listen(httpPort);
console.log(`Started listening on “http://localhost:${httpPort}”.`);

function respondToHttpRequest(req, res) {
	try {
		
		console.log(`Processing request for “${req.url}”…`);	
		
		if(req.domain !== null) {
			console.warn('Incorrect API accessor domain; accessed by something other than nginx?', req.url);
			res.writeHead(500, { 'Content-Type': 'text/plain', }),
			res.write('incorrect API accessor'),
			res.end();
			return;
		}
		if(req.method !== "GET") {
			log('unsupported HTTP method');
			res.writeHead(500, { 'Content-Type': 'text/plain', }),
			res.write('unsupported HTTP method'),
			res.end();
			return;
		}
		
		
		
		const parsedUrl = parseQueryUrl(req.url);
		const responsePromise = parsedUrl.action in actions ? 
			actions[parsedUrl.action] : 
			rejectApiCall.bind(null, parsedUrl.action);
		
		responsePromise(parsedUrl.params)
		.then(data=>{
			sqlStatementLogging && log('response successful:', data);
			res.writeHead(200, { 'Content-Type': 'text/json', }),
			res.write(JSON.stringify(data)),
			res.end();
			log(`Sent ${Object.keys(data).length} elements in response to “${req.url}”.`);
		})
		.catch(reason=>{
			error('response failed:', reason.code || 'no_code', reason);
			res.writeHead(500, { 'Content-Type': 'text/plain', }), res.end();
		});
		
	} catch (e) {
		error(e);
		res.writeHead(500, { 'Content-Type': 'text/plain', }), res.end();
	}
}




//CUSTOM SERVER LOGIC
function parseQueryUrl(url) {
	const url_parts = url.split('?');
	const path_parts = url_parts[0].split('/');
	const query_parts = Object.create(null);
	url_parts[1] && url_parts[1]
		.split('&')
		.map(p => p.split('=') )
		.forEach(p => query_parts[p[0]] = decodeURIComponent(p[1]) );
	
	if(path_parts[0] !== '' || path_parts[1] !== 'api' || path_parts[2] !== '0.1') {
		console.error('bad api url path; bad accessor?', url);
		throw new Error('bad api url');
	}
	if(url_parts.length > 3 || path_parts.length !== 4) {
		console.error('bad api url; must have 1 or 2 parts', url);
		throw new Error('malformed api url');
	}
	
	return {
		action: path_parts[3],
		params: query_parts,
	};
}


function checkRequiredParamsExist(paramsObj, typedef) {
	var keysToCheck = Object.keys(typedef);
	keysToCheck.forEach((key)=>{
		switch(true) {
		case typeof typedef[key] === 'boolean': 
			if(!paramsObj[key]) { throw new Error(`param ${key} is required to be non-empty. (eg, …&${key}=foo&…`); }
			break;
		case typedef[key] === 'str': 
			if(typeof paramsObj[key] !== 'string') { throw new Error(`param ${key} is required, but may be empty. (eg, …&${key}=&…)`); }
			break;
		default: 
			throw new Error(`unknown type value in typedef: ${key}:${typedef[key]}`);
		}
	});
}


const actions = Object.freeze({
	__proto__: null, //This is quite important; we don't want to allow a url to call toString() or anything.
	open_listings: getOpenListings,
	version: ()=>Promise.resolve([0,1,0]),
	
	getListingsByAccount: getListingsByAccount,
	getListingsById: getListingsById,
	getAccountByEmail: getAccountByEmail, //unsafe, allows account enumeration
	userIds: getUserIds, //unsafe, is account enumeration
	setSingleValue: setSingleValue, //unsafe, no auth
});
if('toString' in actions) {
	throw new Error('Can\'t start server: The “actions” map contains some built-in properties, such as toString, which could probably be used to exfilterate data. Please make sure that window.actions has no prototype.');
}



//SERVER CALLS
//These take params passed by the URL, and return promises of data from the database.
function rejectApiCall(action, params) {
	return Promise.reject(new Error(`Unknown api method “${action}”.`));
}



function getOpenListings(params) { return psrExec(`
	select 
		id, listing_title, listing_description_summary, monthly_rent, 
		monthly_rent_currency, lat, lng, type_of_rental, for_sale
	from
		listing_primary_info
	where 
		available_not_taken = true #//Don't share taken apartments.
`); }



//Select the basic info of all listings of an account.
function getListingsByAccount(params) { return psrExec(`
	select 
		id, listing_title, listing_description_summary, monthly_rent, 
		monthly_rent_currency, lat, lng, type_of_rental, for_sale
	from
		listing_primary_info
	where 
		owner_account_id = :id
`, params); }



function getListingsById(params) { return psrExec(`
	select 
		id, listing_title, listing_description_summary, monthly_rent, 
		monthly_rent_currency, lat, lng, type_of_rental, for_sale
	from
		listing_primary_info
	where 
		owner_account_id = :id
`, params); }




//This allows for an enumeration attack. However, until we have login, it'll have to do.
function getAccountByEmail(params) { 
	return psrExec(`
		select id, name, email 
		from accounts 
		where email = :email
	`, params)
	.then(r=>r[0]||{}); 
}



function getUserIds(params) { return psrExec(`
	select * from accounts;	
`); }



function setSingleValue(params) {
	console.log('set', params);
	checkRequiredParamsExist(params, {'field':true, 'category':true, 'id':true, 'value':'str'});
	
	const field = params.field;
	const category = params.category;
	const tableName = _fieldDatabaseTable(params.category, params.field);
	if(!tableName) { throw new Error(`Unknown category/field ${params.category}/${params.field}. If this is unexpected, try adding an entry to _fieldDatabaseTable.`); }
	//tableName, category, and field are now trusted, having been verified by _fieldDatabaseTable.
	
	return pswExec(`
		update ${tableName} set ${field}=:value where id=:id;
	`, {
		id: params.id,
		value: params.value,
	})
	.then(()=>'');
}
const _fieldDatabaseTable = (category, field) => ({ //proto must be null or else built-in objects would be allowed to be looked up
	__proto__: null,
	'account': {
		__proto__: null,
		'name': 'accounts',
		'email': 'accounts',
	},
	'listing': {
		__proto__: null,
		'listing_description_summary': 'listing_primary_info',
		'listing_title': 'listing_primary_info',
	},
}[category]||{})[field];