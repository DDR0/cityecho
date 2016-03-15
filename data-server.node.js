#!/usr/bin/nodejs
/* eslint-env node, es6 */
// This server exposes the database to the web.

"use strict";

const bunyan = require('bunyan');
const log = bunyan.createLogger({
	name: 'ce-api',
	serializers: {
		err: bunyan.stdSerializers.err,
		req: bunyan.stdSerializers.req,
	}
});

const developmentMode = !!((process.env.CE_ENV||'').indexOf('local')+1);
log.info({nodeVersion:process.version, developmentMode}, 'cityecho api started');

const Promise = require('bluebird');
//developmentMode && Promise.longStackTraces();
developmentMode && Promise.config({
	warnings: true,
	longStackTraces: true,
	monitoring: true,
});

const url = require('url');

const http = require('http');
const httpPort = 8003; //Listen on localhost for Nginx.
const developmentAffordances = !!((process.env.CE_ENV||'').indexOf('development')+1);

const sql = require('mysql2');
const dbName = 'CityEcho';
const sqlStatementLogging = false; //Print out each statement as it's queued to run.
const useLocalDB = developmentMode;

const jwt = require('jsonwebtoken'); //Use auth.issue and  instead, defined later in the file - it has some additional asserts which make it harder to mess up auth.
const jwtSecret = '6T;57U3Q4EOhLr#+:W)0oQX|SSK_N]'; //Changing this invalidates all tokens, thus logging everybody out.

const scrypt = require('scrypt');
const scryptParamExecutionTime = 0.1;
const scryptParams = scrypt.paramsSync(scryptParamExecutionTime);

const ERR_COULD_NOT_CONNECT_TO_DATABASE = -1; //Todo: Switch to reconnection-based failure handler instead of just bailing.

const dump = (tag,dat)=>dat?(log(tag,dat),dat):(dat=tag,log(dat),dat);

const assertTruthy = val=>{ if(val) return val; else throw new Error('falsey'); };

const crypto = require('crypto');
const newDatabaseId = ()=>Array.from(
	new Uint32Array(new Uint8Array(crypto.randomBytes(4*3)).buffer), 
	s=>('00000'+s.toString(36)).slice(-6)
).join('');

const fs = require('fs');
const spawn = require('child_process').spawn;



//Read in AWS configuration keys to use as env vars later for the AWS API. The AWS API looks in /var/www/.aws/ instead of /home/admin/.aws/ for config when running as a daemon.
let awsConfig = {};
if (!developmentMode) {
	const awsConfigLines = fs.readFileSync('/home/admin/.aws/config', 'utf8').split('\n');
	awsConfigLines.find(line => 
		awsConfig.AWS_SECRET_ACCESS_KEY = (/aws_secret_access_key = (.+)/.exec(line)||[])[1]);
	awsConfigLines.find(line => 
		awsConfig.AWS_ACCESS_KEY_ID = (/aws_access_key_id = (.+)/.exec(line)||[])[1]);
}
log.info({awsConfig}, 'aws config');



//Separate DB read/write connections, makes it easier for me to avoid accidentally updating something.
log.info({useLocalDB}, 'connecting to DB');

var conRead, conWrite;

establishDBConnection();
function establishDBConnection() {
	establishDBReadConnection();
	establishDBWriteConnection();
}

var haveDBReadConnection = false;
var _dbReadConnectionRetryTimout = 0;
function establishDBReadConnection() {
	conRead = sql.createConnection(
		useLocalDB ? { 
			database: dbName, 
			user: 'ce-setup-script',
			password:'cKGOaaDh69uYURp4aYsmNDbpcbxVgl',
		} : {
			host: 'ce.cxv7uvqo0pde.us-west-2.rds.amazonaws.com',
			database: dbName, 
			user: 'super',
			password:'JwsvITBoH3JClaILDlzIomw8MqhfSE',
		}
	);
	
	conRead.config.namedPlaceholders = true;
	
	conRead.connect(function(err) {
		if (err) { 
			log.info({retryMs:_dbReadConnectionRetryTimout, type:'reader'}, 'reconnectiog to DB'); 
			_dbReadConnectionRetryTimout = (_dbReadConnectionRetryTimout||125)*2;
			setTimeout(establishDBReadConnection, Math.min(_dbReadConnectionRetryTimout, 10000));
			return;
		}
		log.info({type:'reader', threadId:conRead.threadId, sequenceId:conRead.sequenceId}, 'connected to DB'); //threadId seems to be populated after this call, so it's null here.
		haveDBReadConnection = true;
		_dbReadConnectionRetryTimout = 0;
	});
	
	conRead.on('error', function(err) {
		if(err.code === 'PROTOCOL_CONNECTION_LOST') { //Thrown by the database when the connection was lost.
			haveDBReadConnection = false;
			establishDBReadConnection();
		}
		log.info({err, type:'reader'}, 'db connection error');
	});
}

var haveDBWriteConnection = false;
var _dbWriteConnectionRetryTimout = 0;
function establishDBWriteConnection() {
	conWrite = sql.createConnection(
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
	
	conWrite.config.namedPlaceholders = true;

	conWrite.connect(function(err) {
		if (err) { 
			log.info({retryMs:_dbWriteConnectionRetryTimout, type:'writer'}, 'reconnectiog to DB'); 
			_dbWriteConnectionRetryTimout = (_dbWriteConnectionRetryTimout||125)*2;
			setTimeout(establishDBWriteConnection, Math.min(_dbWriteConnectionRetryTimout, 10000));
			return;
		}
		log.info({type:'writer', threadId:conWrite.threadId, sequenceId:conWrite.sequenceId}, 'connected to DB');
		haveDBWriteConnection = true;
		_dbWriteConnectionRetryTimout = 0;
	});
	
	conWrite.on('error', function(err) {
		if(err.code === 'PROTOCOL_CONNECTION_LOST') { //Thrown by the database when the connection was lost.
			haveDBWriteConnection = false;
			establishDBWriteConnection();
		}
		log.info({err, type:'writer'}, 'db connection error');
	});
}

// Promise Sql (Read/Write) Execution: Given a query and optional params, return a promise for an executed sql query.
// This works around the issue of having to manually check query success in each callback. Probably,
//   during normal use, this wouldn't be an issue because you'd perform one query to get the results you need.
const psrExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log.info({query, params:params||{}, type:'read'}, 'sql query');
		conRead.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const psrFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log.info({func, type:'read'}, `sql funcion`);
		conRead[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};
const pswExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log.info({query, params:params||{}, type:'write'}, 'sql query');
		conWrite.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const pswFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log.info({func, type:'write'}, `sql funcion`);
		conWrite[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};

/* Since these are at the *connection* level, we have to init a new connection for each HTTP request 
	we want to use these with. This is because HTTP requests are async, so we could theoretically 
	start a transaction handling request A, update a value in response to request B, and then roll 
	back both A and B when the query for A fails. The fastest solution would probably be to only make 
	a new connection when we need to perform a transaction.
	Most of our queries are short and simple, so don't need a separate connection all to themselves.
	
const pswBeginTransaction = pswFunc.bind(0,'beginTransaction');
const pswEndTransaction = val=>pswFunc('commit').then(()=>val);
const pswRollbackTransaction = pswFunc.bind(0,'rollback');
*/


//Default parameters for JWT. Get a cryptographically signed authentication token for CE. TODO: Unit tests.
//Using this over the standard 'send a random token', since this is functionally a database row for the login state stored by the user's session.
const signedToken = {
	encode: data => new Promise(resolve=>jwt.sign(
		data,
		jwtSecret, 
		{ algorithm: 'HS256' },
		resolve
	)),
	login: data => new Promise(resolve=>jwt.sign( //Provide some asserts for id/role, since they're rather important.
		{ id: assertTruthy(data.id), role: assertTruthy(data.role) }, //Role can probably be one of 'user' or 'admin', with a few categories perhaps denoting whether the user has a verified email or something.
		jwtSecret, 
		{ algorithm: 'HS256', expiresIn: '48 hours' }, //Expire in two days. If this gets left somewhere unintentional, it won't remain volatile forever.
		resolve
	)),
	decode: token => new Promise((resolve, reject) => jwt.verify(
		token, jwtSecret, 
		{ algorithms: ['HS256'] }, 
		(err, data)=>err?reject(err):resolve(data)
	)),
};


//Set up the http interface for nginx.
const srv = http.createServer(respondToHttpRequest);
srv.listen(httpPort);
log.info({url:`http://localhost:${httpPort}`}, 'API URL');

function respondToHttpRequest(req, res) {
	try {
		
		var reqId = newDatabaseId();
		log.info({reqId, req:req}, 'processing new request');
		
		if(!haveDBReadConnection || !haveDBWriteConnection) { 
			log.info({read:haveDBReadConnection?'up':'down', write:haveDBWriteConnection?'up':'down'}, 'DB connection error');
			res.writeHead(500, { 'Content-Type': 'text/plain', }),
			res.write('database connection error'),
			res.end();
			return;
		}
		
		if(req.domain !== null) {
			log.warn({reqId}, 'API accessor domain not null'); //Should be set to null by nginx.
			res.writeHead(403, { 'Content-Type': 'text/plain', }),
			res.write('incorrect API accessor'),
			res.end();
			return;
		}
		
		if(req.headers.referer) {
			const reqUrl = url.parse(req.headers.referer); //This ought to be the page that kicked off the request, and checking this /ought/ to prevent xsrf.
			if(!['cityecho.in', 'cityecho.ca', 'localhost', '70.79.49.115', '174.6.132.180'].find(n=>n===reqUrl.hostname)) { 
				log.warn({reqId, hostname:reqUrl.hostname}, 'unknown referrer domain');
				res.writeHead(403, { 'Content-Type': 'text/plain', }),
				res.write('unknown domain'),
				res.end();
				return;
			}
		}
		
		const parsedUrl = parseQueryUrl(req.url);
		if(!(parsedUrl.action in actions)) { 
			log.info({reqId, action:parsedUrl.action}, 'unknown API action');
			res.writeHead(500, { 'Content-Type': 'text/plain', }),
			res.write('unknown action'),
			res.end();
			return;
		}
		const actionData = actions[parsedUrl.action];
		
		if(0 > Object.keys(actionData).indexOf(req.method)) {
			log.info({reqId, action:parsedUrl.action, method:req.method}, 'unsupported HTTP method for action');
			res.writeHead(405, { 'Content-Type': 'text/plain', }),
			res.write('unsupported HTTP method'),
			res.end();
			return;
		}
		
		const _userToken = parseCookies(req.headers.cookie).authToken;
		const getAuthTokenData = actionData[req.method].authed ? //_userToken
			_userToken ? 
				signedToken.decode(_userToken).catch(()=>Promise.reject(new Error('logged out'))) :
				Promise.reject(new Error('logged out')) :
			Promise.resolve({});
			
		getAuthTokenData
		.then(getRequestBodyContent(req, parsedUrl.params))
		.then(auth=>actionData[req.method].action(parsedUrl.params, auth)) //Note: params isn't filled from body if we bind() here.
		.then(data=>{
			if(!data) { throw new Error('No data produced from API action. (Must be at least an empty map.)'); }
			sqlStatementLogging && log.info({data}, 'response successful');
			
			if(data._authTokenCookie !== undefined) {
				res.writeHead(200, { 
					'Content-Type': 'text/json', 
					'Set-Cookie': `authToken=${data._authTokenCookie}; path=/; expires=Sat, 01-Jan-2100 00:00:00 PST; ${developmentAffordances?'':'secure;'} HttpOnly;`, //No 'secure' during development as it prevents the cookie from getting sent to http://localhost….
				}); 
				delete data._authTokenCookie;
			} else {
				res.writeHead(data._http_status||200, { 'Content-Type': 'text/json', });
			}
			
			//Do not send _'d properties, they're private - they're how the callback communicates 'out of band' data such as cookies or the http status code.
			for (let prop of Object.keys(data)) if (prop[0] === '_') {
				delete data[prop];
			}
			
			res.write(JSON.stringify(data));
			res.end();
			
			log.info({reqId, elementCount:Object.keys(data).length, url:req.url}, 'response successful');
		})
		.catch(reason=>{
			if(reason.message === 'logged out') {
				res.writeHead(403, { 'Content-Type': 'text/json', });
				res.write('{reason: "logged out"}');
				res.end();
			} else {
				req.error({reqId, action:parsedUrl.action, err:reason}, 'response promise failed'); //see reason.stack for error stack?
				res.writeHead(500, { 'Content-Type': 'text/plain', }), res.end();
			}
		});
		
	} catch (err) {
		req.error({reqId, err}, 'response preperation failed');
		res.writeHead(500, { 'Content-Type': 'text/plain', }), res.end();
	}
}


//Return a promise which resolves only when the paramsObject has been populated with the post data. The promise itself is an identity function because we need the auth data for the next step.
function getRequestBodyContent(req, paramsObject) {
	const bodyDataPromise = new Promise((resolve, reject) => {
		if(req.method !== 'POST') { resolve(); }
		else {
			let body = '';
			let bodyLength = 0;
			
			req.on('data', data => {
				body += data;
				bodyLength += data.length;
				//Nginx limits this, so we don't have to worry about infinite file sizes. See its client_max_body_size for the limit.
			});
			
			req.on('end', function () {
				let postData = {};
				if (body) try { 
					postData = JSON.parse(body); 
				} catch(e) { reject(e); } //We must catch this, as a json error is currently outside the catch this function is called from and will not be caught by the promise constructor like it would be in a promise then.
				
				for (let key of Object.keys(postData)) {
					paramsObject[key] = postData[key];
				}
				resolve();
			});
		}
	});
	
	//Wait for the body to arrive, and be read into params, before passing along the auth data and generating the response.
	return authData => new Promise((resolve, reject) => {
		return bodyDataPromise.then(()=>resolve(authData)).catch(reject);
	});
}




//CUSTOM SERVER LOGIC

//TODO: Use require('url') here.
function parseQueryUrl(url) {
	if(!url) { throw new Error('undefined url'); }
	
	const url_parts = url.split('?');
	const path_parts = url_parts[0].split('/');
	const query_parts = Object.create(null);
	url_parts[1] && url_parts[1]
		.split('&')
		.map(p => p.split('=') )
		.forEach(p => query_parts[p[0]] = decodeURIComponent(p[1]) );
	
	if(path_parts[0] !== '' || path_parts[1] !== 'api' || path_parts[2] !== '0.1') {
		log.info({url}, 'bad api url path; bad accessor?');
		throw new Error('bad api url');
	}
	if(url_parts.length > 3 || path_parts.length !== 4) {
		log.info({url}, 'bad api url; must have 1 or 2 parts');
		throw new Error('malformed api url');
	}
	
	return {
		action: path_parts[3],
		params: query_parts,
	};
}

function parseCookies(cookieStr) {
	cookieStr = cookieStr || '';
	const splitAtFirstEquals = str=>{
		const eInd = str.indexOf('=');
		return [str.substr(0,eInd), str.substr(eInd+1)];
	};
	
	const cookies = { __proto__: null };
	cookieStr.split(';')
		.map(s=>s.trim())
		.map(splitAtFirstEquals)
		.forEach(pair=>cookies[pair[0]]=pair[1]);
	return cookies;
}


function checkRequiredParamsExist(paramsObj, typedef) {
	let keysToCheck = Object.keys(typedef);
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
	
	open_listings: {
		GET: {authed:false, action:getOpenListings},
	},
	version: {
		GET: {authed:false, action:()=>Promise.resolve([0,1,0])},
	},
	
	getListingsByAccount: {
		GET: {authed:false, action:getListingsByAccount},
	},
	getListingById: {
		GET: {authed:false, action:getListingById},
	},
	
	setSingleValue: {
		POST: {authed:true, action:setSingleValue},
	},
	createListing: {
		POST: {authed:true, action:createListing},
	},
	
	login: {
		POST: {authed:false, action:getLoginToken},
	},
	logout: {
		POST: {authed:false, action:getLogoutToken},
	},
	createAccount: {
		POST: {authed:false, action:createAccount},
	},
	refreshLogin: {
		POST: {authed:true, action:getNewLoginToken},
	},
	
	addPropertyPicture: {
		POST: {authed:true, action:addPropertyPicture},
	},
});
if('toString' in actions) {
	throw new Error('Can\'t start server: The “actions” map contains some built-in properties, such as toString, which could probably be used to exfilterate data. Please make sure that window.actions has no prototype.');
}



//SERVER CALLS
//These take params (taken from the URL and body), and return promises of data from the database. Register with window.actions.
//f(user-supplied-params, auth-token||{}) -> promise-of-data

function getOpenListings(params) { return psrExec(`
	select 
		id, listing_title, listing_description_summary, monthly_rent, 
		monthly_rent_currency, lat, lng, type_of_rental, for_sale
	from
		listing_primary_info
	where 
		available_not_taken = true #Don't share taken apartments.
`); }



//Select the basic info of all listings of an account.
function getListingsByAccount(params) { return psrExec(`
	select 
		id, owner_account_id, listing_title, listing_description_summary, monthly_rent, monthly_rent_currency, lat, lng, type_of_rental, for_sale, if(available_not_taken, 'Occupied', 'Vacant') as status
	from
		listing_primary_info
	where 
		owner_account_id = :id;
`, params); }



// function getListingById(params) { 
// 	return psrExec(`
// 		select 
// 			owner_account_id, listing_title, listing_description_summary, monthly_rent, monthly_rent_currency, lat, lng, type_of_rental, for_sale, if(available_not_taken, 'occupied', 'vacant') as status
// 		from
// 			listing_primary_info
// 		where 
// 			id = :id;
// 	`, params)
// 	.then(r=>r[0]||{});
//  }



function getListingById(params) { 
	return psrExec(`
		select 
			a.owner_account_id, a.listing_title, a.listing_description_summary, a.monthly_rent, a.monthly_rent_currency, a.lat, a.lng, a.type_of_rental, a.for_sale, if(a.available_not_taken, 'occupied', 'vacant') as status,
			b.listing_description_full, b.square_feet, b.square_feet_breakdown, b.year_built, b.listing_condition,
			c.street_address_1, c.street_address_2, c.city, c.province, c.postal_code,
			d.furnishings, d.laundry, d.parking_garage, d.parking_covered, d.parking_driveway, d.parking_street, d.storage, d.heating_radiant, d.heating_baseboard, d.heating_geothermal, d.heating_forced_air_electric, d.heating_forced_air_gas, d.heating_other, d.air_conditioning, d.flooring_carpet, d.flooring_hardwood, d.flooring_other, d.bedrooms, d.bathrooms, d.shared_bathroom, d.bathtub, d.fireplace, d.dishwasher, d.gym, d.pool, d.hot_tub, d.private_yard, d.shared_yard, d.patio, d.balcony, d.wheelchair_accessible, d.others,
			e.lease_length_months_min, e.lease_length_months_max, e.utility, e.security_deposit, e.pet_deposit, e.move_in_fee, e.move_in_fee_currency, e.payment_method, e.payment_id, e.telecom_wifi, e.telecom_cable, e.special_discount,
			f.pets_allowed, f.smoking_allowed_inside, f.coapply, f.subleasing, f.airbnb, f.noise_level,
			g.personal_references, g.id_copy, g.letter_of_employment, g.pay_stub, g.credit_report
		from
			listing_primary_info a,
			listing_desc b,
			listing_address c,
			listing_amenities d,
			listing_lease_terms e,
			listing_house_rules f,
			listing_application_documents g
		where 
			a.id = :id and 
			b.id = :id and 
			c.id = :id and 
			d.id = :id and 
			e.id = :id and 
			f.id = :id and 
			g.id = :id;
	`, params)
	.then(r=>r[0]||{});
 }



const fieldDatabaseTable = (category, field) => ({ //proto must be null or else built-in objects would be allowed to be looked up
	__proto__: null,
	'account': {
		__proto__: null,
		'name': 'accounts',
		'email': 'accounts',
	},
	'listing': {
		__proto__: null,
		'creation_date':               'listing_primary_info',
		'listing_title':               'listing_primary_info',
		'listing_description_summary': 'listing_primary_info',
		'monthly_rent':                'listing_primary_info',
		'monthly_rent_currency':       'listing_primary_info',
		'lat':                         'listing_primary_info',
		'lng':                         'listing_primary_info',
		'type_of_rental':              'listing_primary_info',
		'available_not_taken':         'listing_primary_info',
		'for_sale':                    'listing_primary_info',
		'status_change_date':          'listing_primary_info',
		'status_change_target':        'listing_primary_info',
		'listing_description_full':    'listing_desc',
		'square_feet':                 'listing_desc',
		'square_feet_breakdown':       'listing_desc',
		'year_built':                  'listing_desc',
		'listing_condition':           'listing_desc',
		'distances':                   'listing_desc',
		'street_address_1':            'listing_address',
		'street_address_2':            'listing_address',
		'city':                        'listing_address',
		'province':                    'listing_address',
		'postal_code':                 'listing_address',
		'furnishings':                 'listing_amenities',
		'laundry':                     'listing_amenities',
		'parking_garage':              'listing_amenities',
		'parking_covered':             'listing_amenities',
		'parking_driveway':            'listing_amenities',
		'parking_street':              'listing_amenities',
		'storage':                     'listing_amenities',
		'heating_radiant':             'listing_amenities',
		'heating_baseboard':           'listing_amenities',
		'heating_geothermal':          'listing_amenities',
		'heating_forced_air_electric': 'listing_amenities',
		'heating_forced_air_gas':      'listing_amenities',
		'heating_other':               'listing_amenities',
		'air_conditioning':            'listing_amenities',
		'flooring_carpet':             'listing_amenities',
		'flooring_hardwood':           'listing_amenities',
		'flooring_other':              'listing_amenities',
		'bedrooms':                    'listing_amenities',
		'bathrooms':                   'listing_amenities',
		'shared_bathroom':             'listing_amenities',
		'bathtub':                     'listing_amenities',
		'fireplace':                   'listing_amenities',
		'dishwasher':                  'listing_amenities',
		'gym':                         'listing_amenities',
		'pool':                        'listing_amenities',
		'hot_tub':                     'listing_amenities',
		'private_yard':                'listing_amenities',
		'shared_yard':                 'listing_amenities',
		'patio':                       'listing_amenities',
		'balcony':                     'listing_amenities',
		'wheelchair_accessible':       'listing_amenities',
		'others':                      'listing_amenities',
		'lease_length_months_min':     'listing_lease_terms',
		'lease_length_months_max':     'listing_lease_terms',
		'utility':                     'listing_lease_terms',
		'security_deposit':            'listing_lease_terms',
		'pet_deposit':                 'listing_lease_terms',
		'move_in_fee':                 'listing_lease_terms',
		'move_in_fee_currency':        'listing_lease_terms',
		'payment_method':              'listing_lease_terms',
		'payment_id':                  'listing_lease_terms',
		'telecom_wifi':                'listing_lease_terms',
		'telecom_cable':               'listing_lease_terms',
		'special_discount':            'listing_lease_terms',
		'pets_allowed':                'listing_house_rules',
		'smoking_allowed_inside':      'listing_house_rules',
		'coapply':                     'listing_house_rules',
		'subleasing':                  'listing_house_rules',
		'airbnb':                      'listing_house_rules',
		'noise_level':                 'listing_house_rules',
		'personal_references':         'listing_application_documents',
		'id_copy':                     'listing_application_documents',
		'letter_of_employment':        'listing_application_documents',
		'pay_stub':                    'listing_application_documents',
		'credit_report':               'listing_application_documents',
	},
}[category]||{})[field];

function setSingleValue(params, auth) {
	log.info({params, auth}, 'setting single value');
	checkRequiredParamsExist(params, {'field':true, 'category':true, 'id':true, 'value':true});
	
	if(params.category === 'listing') {
		return _setSingleListingValue(params, auth);
	} else {
		throw new Error(`Category "${params.category}" is unknown.`);
	}
}

function _setSingleListingValue(params, auth) {
	const field = params.field;
	const tableName = fieldDatabaseTable(params.category, params.field);
	if(!tableName) { throw new Error(`Unknown category/field: ${params.category}/${params.field}. If this is unexpected, try adding an entry to fieldDatabaseTable.`); }
	//tableName, category, and field are now trusted, having been verified by fieldDatabaseTable.
	
	return pswExec(`
		update 
			${tableName} listing_table
			inner join listing_primary_info
				on listing_table.id = listing_primary_info.id
		set
			listing_table.${field} = :value 
		where
			listing_table.id = :id #Only the authed user can only edit their own stuff.
			and listing_primary_info.owner_account_id = :owner_account_id;
	`, {
		id: params.id,
		owner_account_id: auth.id||'',
		value: params.value,
	})
	.then((r)=>({success:!!r.affectedRows}));
}

function createListing(params, auth) {
	log.info({params, auth}, 'creating new listing');
	checkRequiredParamsExist(params, { 
		'listing_title':true, 
		'monthly_rent':true, 
		'lat':true, 
		'lng':true, 
		'type_of_rental':true, 
	});
	
	params.newId = newDatabaseId();
	params.ownerId = auth.id;
	params.now = new Date();
	
	var initialRowsCreated = false;
	return pswExec(`
		insert into listing_primary_info
			(id,     owner_account_id, creation_date, monthly_rent,  type_of_rental,  lat,  lng)
		values
			(:newId, :ownerId,         :now,          :monthly_rent, :type_of_rental, :lat, :lng);
	`, params)
	.then(r=>initialRowsCreated = !!r.affectedRows)
	.then(Promise.all([
		pswExec(`
			insert into listing_application_documents (id) values (:newId);
		`, params),
		pswExec(`
			insert into listing_house_rules (id) values (:newId);
		`, params),
		pswExec(`
			insert into listing_lease_terms (id) values (:newId);
		`, params),
		pswExec(`
			insert into listing_amenities (id) values (:newId);
		`, params),
		pswExec(`
			insert into listing_address (id) values (:newId);
		`, params),
		pswExec(`
			insert into listing_desc (id) values (:newId);
		`, params),
	]) )
	.then(res => {
		if(!res || !initialRowsCreated) { throw new Error('Could not create property.'); }
	})
	.then(()=>({ id:params.newId, _http_status:201 }));
}


function getLoginToken(params) {
	checkRequiredParamsExist(params, {'email':true, 'password':true});
	
	return psrExec(
		`select id, password, name from accounts where email=:email;`,
		params
	)
	.then(accounts=>{
		if(!accounts.length) {
			return new Promise((resolve)=>
				setTimeout( //This will still allow timing the response to tell you whether an account email exists or not, but it's a start.
					resolve.bind(this, ({ success: false })), 
					scryptParamExecutionTime)); 
		} else {
			return Promise.all([
				Promise.resolve(accounts[0]),
				scrypt.verifyKdf(accounts[0].password, params.password),
			]).then(i=>{ //Future syntax: ([account, correctPassword])=>{
				const account = i[0];
				const correctPassword = i[1];
				if(correctPassword) { 
					return signedToken.login({id:account.id, role:'user'})
						.then(cred=>({
							success: true, 
							_authTokenCookie: cred,
							id: account.id,
							name: account.name,
						}));
				} else {
					return { success: false };
				}
			});
		}
	});
}

function getLogoutToken() {
	return Promise.resolve({_authTokenCookie: '',});
}

//TODO: Add in createLogin here. Don't forget to check if the user already exists, and, if they do, log them in to that account instead. Also, email verification.
function createAccount(params) {
	checkRequiredParamsExist(params, {'email':true, 'password':true});

	return psrExec(
		`select id, password, name from accounts where email=:email;`,
		params
	).then(accounts => {
		//If the account exists, email a password reset link instead of an email confirmation email.
		//Password reset links should include the new password, as specified on the form.
		if(accounts.length) { 
			throw new Error(`Password resets unimplimented. (email: ${params.email})`);
		} else {
			return scrypt.kdf(params.password, scryptParams)
			.then(hashedPass => 
				pswExec(`
					insert into accounts 
						(id,     creation_date, name,        email,  password)
					values 
						(:newId, :now,          'Anonymous', :email, :password)
				`, {
					newId: newDatabaseId(),
					email: params.email,
					password: hashedPass,
				} ) )
			.then(()=>getLoginToken(params))
			.then(loginToken => {
				loginToken._http_status = loginToken._http_status || 201;
				return loginToken;
			});
		}
	});
}

function getNewLoginToken(params, auth) {
	log.info({auth}, 'refreshing login token');
	
	return signedToken.login({id:auth.id, role:'user'})
	.then(cred=>({ _authTokenCookie: cred }));
}




function addPropertyPicture(params, auth) {
	log.info('adding picture');
	checkRequiredParamsExist(params, {'id':true, 'image':true});
	
	let image = params.image;
	const imageHeader = 'data:image/jpeg;base64,';
	if(image.slice(0, imageHeader.length) !== imageHeader) {
		log.warn({imageHeader:image.slice(0, imageHeader.length)}, 'unexpected image dataurl header');
		throw new Error('Invalid image header.');
	}
	
	image = new Buffer(image.slice(imageHeader.length), 'base64');
	var id = newDatabaseId(); //This gets jwt'd so that we can't do something like id='../../secret.txt' on the front-end.
	
	return new Promise(resolve=>{
		try { fs.mkdir(`.image_cache/${auth.id}`, resolve); } catch (e) { resolve(); }
	})
	.then(new Promise(resolve=>fs.writeFile(
		`.image_cache/${auth.id}/${id}.jpeg`, image, resolve )))
	.then(()=>{ if(!developmentMode) {
		return new Promise((resolve, reject) => {
			let stdout = '', stderr = '';
			const mv = spawn(
				'aws',
				['s3', 'mv', '--acl', 'public-read', `.image_cache/${auth.id}/${id}.jpeg`, `s3://cityecho-pictures/${auth.id}/${id}.jpeg`], 
				{env: awsConfig} 
			);
			mv.stdout.on('data', data => stdout += data);
			mv.stderr.on('data', data => stderr += data);
			mv.on('close', code => {
				if(code) { 
					log.error({code, stdout, stderr, cwd:process.cwd, cmd:mv.spawnargs}, 's3 upload failed');
					reject(code); 
				} else { resolve(stdout); }
			});
		});	
	} })
	.then(()=>signedToken.encode({id}))
	.then(idToken=>({idToken})); //This leads to the url, on the front-end, of 'https://s3-us-west-2.amazonaws.com/cityecho-pictures/' + store.get('my/login/id') + '/' + detokenize(idToken).id + '.jpeg';
}