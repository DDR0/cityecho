/* jshint node: true, smarttabs: true, esversion: 6 */
// Expose the database to the web app.

"use strict";
const dbName = 'CityEcho';
const sqlStatementLogging = false; //Print out each statement as it's queued to run.
const httpPort = 8003; //listen on localhost for nginx

const http = require('http');
const sql = require('mysql2');

const ERR_COULD_NOT_CONNECT_TO_DATABASE = -1;



//SETUP DB
//Separate read/write connections, makes it easier for me to avoid accidentally updating something.
const conRead = sql.createConnection({ 
	database: dbName, 
	user: 'ce-api-reader',
	password:'uOk7RHfYzonYnf1tuENuXKgajzJieX',
});
const conWrite = sql.createConnection({ 
	database: dbName, 
	user: 'ce-api-writer',
	password:'hiKB-vx2SDAuN7K--s_Sl6P4QW5m7A',
});

const log = console.log.bind(console);
const error = console.error.bind(console);

// Promise Sql (Read/Write) Execution: Given a query and optional params, return a promise for an executed sql query.
// This works around the issue of having to manually check query success in each callback. Probably,
//   during normal use, this wouldn't be an issue because you'd perform one query to get the results you need.
const psrExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log('sql executing:', query, 'with', params||{});
		conRead.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const psrFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log(`sql ${func}`);
		conRead[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};
const pswExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log('sql executing:', query, 'with', params||{});
		conWrite.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const pswFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log(`sql ${func}`);
		conWrite[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};



//SET UP HTTP INTERFACE FOR NGINX
const srv = http.createServer((req, res)=>{
	console.log(`Processing request for "${req.url}".`);
	
	if(req.domain !== null) {
		console.error('Bad api domain; accessed by something other than nginx?', req.url);
		throw new Error('malicious api url');
	}
	if(req.method !== "GET") {
		console.error('Must use HTTP GET method.');
		return; //Just return for now. throw new Error('Unsupported HTTP method', req.method);
	}
	
	const parsedUrl = parseQueryUrl(req.url);
	
	const requestHandler = (actions[parsedUrl.action] || rejectApiCall.bind(null, parsedUrl.action))
		.bind(null, parsedUrl.params);
		
	const generateResponsePromise = new Promise(requestHandler)
	.then(data=>{
		res.writeHead(200, { 'Content-Type': 'text/json', }),
		res.write(JSON.stringify(data)),
		res.end();
	})
	.catch(reason=>{
		console.error('Response failed:', reason);
		res.writeHead(500, { 'Content-Type': 'text/plain', }),
		res.write('error'),
		res.end();
	});
});

srv.listen(httpPort);
console.log(`Started listening on http://localhost:${httpPort}.`);




//CUSTOM SERVER LOGIC
function parseQueryUrl(url) {
	const url_parts = url.split('?');
	const path_parts = url_parts[0].split('/');
	const query_parts = Object.create(null);
	url_parts[1] && url_parts[1]
		.split('&')
		.map( p=>p.split('=') )
		.forEach( p=>query_parts[p[0]] = p[1] );
	
	if(path_parts[0] !== '' || path_parts[1] !== 'api') {
		console.error('bad api url; accessed by something other than nginx?', url);
		throw new Error('malicious api url');
	}
	if(url_parts.length > 2 || path_parts.length !== 3) {
		console.error('bad api url; must have 1 or 2 parts', url);
		throw new Error('malformed api url');
	}
	
	return {
		action: path_parts[2],
		params: query_parts,
	};
}



const actions = Object.freeze({
	__proto__: null, //This is quite important; we don't want to allow a url to call toString() or anything.
	open_listings: getOpenListings,
});
if(actions.toString) {
	throw new Error('Can\'t start server: The "actions" map contains some built-in properties, such as toString, which could be used to exfilterate data. (This would be a breach of security.) Please make sure that window.actions has no prototype.');
}



//SERVER CALLS
//These take params passed by 
function rejectApiCall(action, params, res, rej) {
	rej(new Error(`Unknown api function "${action}".`));
}


function getOpenListings(params, res, rej) {
	psrExec(`select * from listings`).then(res);
}