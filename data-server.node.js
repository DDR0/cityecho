#!/usr/bin/nodejs
/* eslint-env node, es6 */
//This server exposes the database to the web.

"use strict";

const conf = require('./data-server-config.js');
const log = require('bunyan').createLogger(conf.bunyan); log.level('debug');
const url = require('url');
const http = require('http');
const sql = require('mysql2');
const Promise = require('bluebird'); Promise.config(conf.bluebird);
const jwt = require('jsonwebtoken'); //Use signedToken.encode/decode instead of jwt directly. They have some additional asserts which make it harder to mess up auth.
const scrypt = require('scrypt');
const fs = require('fs');
const spawn = require('child_process').spawn;

log.info({nodeVersion:process.version, developmentMode:conf.developmentMode}, 'cityecho api started');

const dump = (tag,dat)=>dat?
	(log.debug(tag,dat),dat):
	(dat=tag,log.debug(dat),dat);

const assertTruthy = val=>{ if(val) return val; else throw new Error('falsey'); };

{
	const crypto = require('crypto');
	var newDatabaseId = ()=>Array.from(
		new Uint32Array(new Uint8Array(crypto.randomBytes(4*3)).buffer), 
		s=>('00000'+s.toString(36)).slice(-6)
	).join('');
}




//Read in AWS configuration keys to use as env vars later for the AWS API. The AWS API looks in /var/www/.aws/ instead of /home/admin/.aws/ for config when running as a daemon.
let awsConfig = {};
if (!conf.developmentMode) {
	const awsConfigLines = fs.readFileSync(conf.awsConfigPath, 'utf8').split('\n');
	awsConfigLines.find(line => 
		awsConfig.AWS_SECRET_ACCESS_KEY = (/aws_secret_access_key = (.+)/.exec(line)||[])[1]);
	awsConfigLines.find(line => 
		awsConfig.AWS_ACCESS_KEY_ID = (/aws_access_key_id = (.+)/.exec(line)||[])[1]);
}
log.info({awsConfig}, 'aws config');



//Separate DB read/write connections, makes it easier for me to avoid accidentally updating something.
log.info({localInstance:conf.db.localInstance}, 'connecting to DB');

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
		conf.db.localInstance ? { 
			database: conf.db.name, 
			user: conf.db.localReader.user,
			password: conf.db.localReader.password,
		} : {
			host: conf.db.remote.host,
			database: conf.db.name, 
			user: conf.db.remote.user,
			password: conf.db.remote.password,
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
		conf.db.localInstance ? { 
			database: conf.db.name, 
			user: conf.db.localWriter.user,
			password: conf.db.localWriter.password,
		} : {
			host: conf.db.remote.host,
			database: conf.db.name, 
			user: conf.db.remote.user,
			password: conf.db.remote.password,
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
	massageParamsIn(params);
	return new Promise((resolve, reject)=>{
		conf.db.logQueries && log.info({query, params:params||{}, type:'read'}, 'sql query');
		try {
			conRead.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
		} catch(e) { reject(e); }
	});
};
const psrFunc = func=>{
	return new Promise((resolve, reject)=>{
		conf.db.logQueries && log.info({func, type:'read'}, `sql funcion`);
		try {
			conRead[func]((e,val)=>e ? reject(e) : resolve(val) );
		} catch(e) { reject(e); }
	});
};
const pswExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		massageParamsIn(params);
		conf.db.logQueries && log.info({query, params:params||{}, type:'write'}, 'sql query');
		try {
			conWrite.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
		} catch(e) { reject(e); }
	});
};
const pswFunc = func=>{
	return new Promise((resolve, reject)=>{
		conf.db.logQueries && log.info({func, type:'write'}, `sql funcion`);
		try {
			conWrite[func]((e,val)=>e ? reject(e) : resolve(val) );
		} catch(e) { reject(e); }
	});
};

//sql chokes on stuff like true -> boolean, because boolean is a one-bit field that can be set to 0 or 1. Json is returned as a buffer containing the json string.
function massageParamsIn(params) {
	Object.keys(params).forEach(function(key) {
		//Cast booleans to numbers, sql chokes on booleans.
		if(typeof params[key] === 'boolean') { return params[key] = +params[key]; }
		//An empty string is not converted to a number automatically, and MySQL can't insert an empty string into a numeric column.
		else if(params[key] === '') { params[key] = null; }
	});
}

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
		conf.jwtSecret, 
		{ algorithm: 'HS256' },
		resolve
	)),
	login: data => new Promise(resolve=>jwt.sign( //Provide some asserts for id/role, since they're rather important.
		{ id: assertTruthy(data.id), role: assertTruthy(data.role) }, //Role can probably be one of 'user' or 'admin', with a few categories perhaps denoting whether the user has a verified email or something.
		conf.jwtSecret, 
		{ algorithm: 'HS256', expiresIn: '48 hours' }, //Expire in two days. If this gets left somewhere unintentional, it won't remain volatile forever.
		resolve
	)),
	decode: token => new Promise((resolve, reject) => jwt.verify(
		token, conf.jwtSecret, 
		{ algorithms: ['HS256'] }, 
		(err, data)=>err?reject(err):resolve(data)
	)),
};


//Set up the http interface for nginx.
const srv = http.createServer(respondToHttpRequest);
srv.listen(conf.httpPort);
log.info({url:`http://localhost:${conf.httpPort}`}, 'API URL');

function respondToHttpRequest(req, res) {
	function shortResponse(cfg) {
		res.writeHead(
			assertTruthy(cfg.status), 
			{'Content-Type':'text/json'}
		),
		res.write(assertTruthy(cfg.msg)),
		res.end();
	}
		
	try {		
		var reqId = newDatabaseId();
		log.info({reqId, req:req}, 'processing new request');
		
		if(!haveDBReadConnection || !haveDBWriteConnection) { 
			log.info({read:haveDBReadConnection?'up':'down', write:haveDBWriteConnection?'up':'down'}, 'DB connection error');
			return shortResponse({status:500, msg:'{"reason": "database connection error"}'});
		}
		
		if(req.domain !== null) {
			log.warn({reqId}, 'API accessor domain not null'); //Should be set to null by nginx.
			return shortResponse({status:403, msg:'{"reason": "incorrect API accessor"}'});
		}
		
		if(req.headers.referer) {
			const reqUrl = url.parse(req.headers.referer); //This ought to be the page that kicked off the request, and checking this /ought/ to prevent xsrf.
			if(!conf.accessorDomainWhitelist.find(n=>n===reqUrl.hostname)) { 
				log.warn({reqId, hostname:reqUrl.hostname}, 'unknown referrer domain');
				return shortResponse({status:403, msg:'{"reason": "unknown domain"}'});
			}
		}
		
		const parsedUrl = parseQueryUrl(req.url);
		if(!(parsedUrl.action in actions)) { 
			log.info({reqId, action:parsedUrl.action}, 'unknown API action');
			return shortResponse({status:500, msg:'{"reason": "unknown action"}'});
		}
		const actionData = actions[parsedUrl.action];
		
		if(0 > Object.keys(actionData).indexOf(req.method)) {
			log.info({reqId, action:parsedUrl.action, method:req.method}, 'unsupported HTTP method for action');
			return shortResponse({status:405, msg:'{"reason": "unsupported HTTP method"}'});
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
			conf.db.logQueries && log.info({data}, 'response successful');
			
			if(data._authTokenCookie !== undefined) {
				res.writeHead(200, { 
					'Content-Type': 'text/json', 
					'Set-Cookie': `authToken=${data._authTokenCookie}; path=/; expires=Sat, 01-Jan-2100 00:00:00 PST; ${conf.developmentMode?'':'secure;'} HttpOnly;`, //No 'secure' during development as it prevents the cookie from getting sent to http://localhost….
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
				shortResponse({status:403, msg:'{"reason": "logged out"}'});
			} else {
				log.error({reqId, action:parsedUrl.action, err:reason}, 'response promise failed'); //see reason.stack for error stack?
				shortResponse({status:500, msg:'{}'});
			}
		});
		
	} catch (err) {
		log.error({reqId, err}, 'response preperation failed');
		shortResponse({status:500, msg:'{}'});
	}
}


//Return a promise which resolves only when the paramsObject has been populated with the post data. The promise itself is an identity function because we need the auth data for the next step.
function getRequestBodyContent(req, paramsObject) {
	const bodyDataPromise = new Promise((resolve, reject) => {
		if(req.method !== 'POST') { return resolve(); }
		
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
	});
	
	//Wait for the body to arrive, and be read into params, before passing along the auth data and generating the response.
	return authData => new Promise((resolve, reject) => {
		return bodyDataPromise.then(()=>resolve(authData)).catch(reject);
	});
}



{
	const querystring = require('querystring');
	
	var parseQueryUrl = function(urlStr) {
		if(!urlStr) { throw new Error('undefined url'); }
		
		const urlObj = url.parse(urlStr);
		
		const path_parts = urlObj.pathname.split('/');
		if(path_parts[0] !== '' || path_parts[1] !== 'api' || path_parts[2] !== '0.1') {
			throw new Error('bad api url'); //bad accessor?
		}
		if(path_parts.length !== 4) {
			throw new Error('malformed api url'); //must have 1 or 2 parts
		}
		
		const query_parts = querystring.parse(urlObj.query);
		Object.keys(query_parts).forEach(value => {
			if(Array.isArray(query_parts[value])) { throw new Error('duplicate query string parameters'); }
		});
		
		return {
			action: path_parts[3],
			params: query_parts,
		};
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
		switch(typedef[key]) {
		case 'defined': 
			if(!paramsObj[key] === undefined) { throw new Error(`param ${key} is required.`); }
			break;
		case true: 
			if(!paramsObj[key]) { throw new Error(`param ${key} is required to be non-empty. (eg, …&${key}=foo&…`); }
			break;
		case 'str': 
			if(typeof paramsObj[key] !== 'string') { throw new Error(`param ${key} is required, but may be empty. (eg, …&${key}=&…)`); }
			break;
		default: 
			throw new Error(`unknown type value in typedef: ${key}:${typedef[key]}`);
		}
	});
}



const actions = Object.freeze({
	__proto__: null, //This is quite important; we don't want to allow a url to call toString() or anything.
	
	openListings: {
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
	
	propertyPictures: {
		GET: {authed:false, action:getPropertyPictures},
		POST: {authed:true, action:addPropertyPicture},
		DELETE: {authed:true, action:deletePropertyPicture},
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
			a.id, a.owner_account_id, a.listing_title, a.listing_description_summary, a.monthly_rent, a.monthly_rent_currency, a.location, a.type_of_rental, a.type_of_space, a.available_not_taken, a.for_sale, a.status_change_date, a.status_change_target, a.management_type, a.floor_number, a.unit_number, a.showing_times, a.unlisted,
			b.listing_description_full, b.square_feet, b.square_feet_breakdown, b.year_built, b.listing_condition, b.smart_home, b.green_building, b.near,
			c.address, c.city, c.province, c.postal_code,
			d.furnishings, d.laundry, d.parking_spots, d.parking_type, d.heating_type, d.cooling_type, d.kitchen_type, d.bedrooms, d.home_office, d.full_bathrooms, d.half_bathrooms, d.shared_bathroom, d.bathtub, d.dishwasher, d.fireplace, d.storage, d.gym, d.pool, d.hot_tub, d.yard, d.patio_or_balcony, d.wheelchair_accessible, d.other_amenities, 
			e.lease_length_months_min, e.lease_length_months_max, e.utility, e.included_in_rent, e.included_in_rent_other, e.security_deposit, e.security_deposit_currency, e.pet_deposit, e.pet_deposit_currency, e.move_in_fee, e.move_in_fee_currency, e.other_fees, e.other_fees_currency, e.other_fees_description, e.payment_echopay, e.payment_manual, e.payment_echopay_id, e.coapply, e.telecom_wifi, e.telecom_cable, e.special_discount,
			f.pets_allowed, f.smoking_allowed_inside, f.roommate_ok, f.sublease_ok, f.airbnb_ok, f.parties_ok, f.noise_level, f.seniors_only, 
			g.tenant_resume, g.id_copy, g.personal_references, g.credit_report, g.letter_of_employment, g.pay_stub, g.tenant_insurance,
			if(a.available_not_taken, 'occupied', 'vacant') as status,
			date_format(e.special_discount_expires, @@date_format) as special_discount_expires, #Date format must match pikaday\`s format. Dates are being formatted as datetimes here.
			date_format(a.available_on, @@date_format) as available_on,
			date_format(a.available_until, @@date_format) as available_until,
			(	select picture_id 
				from listing_pictures 
				where listing_pictures.id = a.id 
				limit 1
			) as picture_id
		from
			listing_primary_info a,
			listing_desc b,
			listing_address c,
			listing_amenities d,
			listing_lease_terms e,
			listing_house_rules f,
			listing_application_documents g
		where 
			a.available_not_taken = true and
			b.id = a.id and 
			c.id = a.id and 
			d.id = a.id and 
			e.id = a.id and 
			f.id = a.id and 
			g.id = a.id;
	`, {}); 
}



//Select the basic info of all listings of an account.
function getListingsByAccount(params) { return psrExec(`
	select id, owner_account_id, listing_title, listing_description_summary, monthly_rent, monthly_rent_currency, location, type_of_rental, for_sale, available_not_taken, unlisted,
	(	select picture_id 
		from listing_pictures 
		where listing_pictures.id = listing_primary_info.id 
		limit 1
	) as picture_id
	from listing_primary_info
	where owner_account_id = :id;
`, params); 
}



function getListingById(params) { 
	return psrExec(`
		select 
			a.owner_account_id, a.listing_title, a.listing_description_summary, a.monthly_rent, a.monthly_rent_currency, a.location, a.type_of_rental, a.type_of_space, a.available_not_taken, a.for_sale, a.status_change_date, a.status_change_target, a.management_type, a.floor_number, a.unit_number, a.showing_times, a.unlisted,
			b.listing_description_full, b.square_feet, b.square_feet_breakdown, b.year_built, b.listing_condition, b.smart_home, b.green_building, b.near,
			c.address, c.city, c.province, c.postal_code,
			d.furnishings, d.laundry, d.parking_spots, d.parking_type, d.heating_type, d.cooling_type, d.kitchen_type, d.bedrooms, d.home_office, d.full_bathrooms, d.half_bathrooms, d.shared_bathroom, d.bathtub, d.dishwasher, d.fireplace, d.storage, d.gym, d.pool, d.hot_tub, d.yard, d.patio_or_balcony, d.wheelchair_accessible, d.other_amenities, 
			e.lease_length_months_min, e.lease_length_months_max, e.utility, e.included_in_rent, e.included_in_rent_other, e.security_deposit, e.security_deposit_currency, e.pet_deposit, e.pet_deposit_currency, e.move_in_fee, e.move_in_fee_currency, e.other_fees, e.other_fees_currency, e.other_fees_description, e.payment_echopay, e.payment_manual, e.payment_echopay_id, e.coapply, e.telecom_wifi, e.telecom_cable, e.special_discount,
			f.pets_allowed, f.smoking_allowed_inside, f.roommate_ok, f.sublease_ok, f.airbnb_ok, f.parties_ok, f.noise_level, f.seniors_only, 
			g.tenant_resume, g.id_copy, g.personal_references, g.credit_report, g.letter_of_employment, g.pay_stub, g.tenant_insurance,
			if(a.available_not_taken, 'occupied', 'vacant') as status,
			date_format(e.special_discount_expires, @@date_format) as special_discount_expires, #Date format must match pikaday\`s format. Dates are being formatted as datetimes here.
			date_format(a.available_on, @@date_format) as available_on,
			date_format(a.available_until, @@date_format) as available_until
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



//A list of database fields the user may edit.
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
		'location':                    'listing_primary_info',
		'type_of_rental':              'listing_primary_info',
		'type_of_space':               'listing_primary_info',
		'available_not_taken':         'listing_primary_info',
		'available_on':                'listing_primary_info',
		'available_until':             'listing_primary_info',
		'for_sale':                    'listing_primary_info',
		'status_change_date':          'listing_primary_info',
		'status_change_target':        'listing_primary_info',
		'management_type':             'listing_primary_info',
		'floor_number':                'listing_primary_info',
		'unit_number':                 'listing_primary_info',
		'showing_times':               'listing_primary_info',
		'listing_description_full':    'listing_desc',
		'square_feet':                 'listing_desc',
		'square_feet_breakdown':       'listing_desc',
		'year_built':                  'listing_desc',
		'listing_condition':           'listing_desc',
		'smart_home':                  'listing_desc',
		'green_building':              'listing_desc',
		'near':                        'listing_desc',
		'address':                     'listing_address',
		'city':                        'listing_address',
		'province':                    'listing_address',
		'postal_code':                 'listing_address',
		'furnishings':                 'listing_amenities',
		'laundry':                     'listing_amenities',
		'parking_spots':               'listing_amenities',
		'parking_type':                'listing_amenities',
		'storage':                     'listing_amenities',
		'heating_type':                'listing_amenities',
		'cooling_type':                'listing_amenities',
		'kitchen_type':                'listing_amenities',
		'bedrooms':                    'listing_amenities',
		'home_office':                 'listing_amenities',
		'full_bathrooms':              'listing_amenities',
		'half_bathrooms':              'listing_amenities',
		'shared_bathroom':             'listing_amenities',
		'bathtub':                     'listing_amenities',
		'fireplace':                   'listing_amenities',
		'dishwasher':                  'listing_amenities',
		'gym':                         'listing_amenities',
		'pool':                        'listing_amenities',
		'hot_tub':                     'listing_amenities',
		'yard':                        'listing_amenities',
		'patio':                       'listing_amenities',
		'balcony':                     'listing_amenities',
		'wheelchair_accessible':       'listing_amenities',
		'other_amenities':             'listing_amenities',
		'lease_length_months_min':     'listing_lease_terms',
		'lease_length_months_max':     'listing_lease_terms',
		'utility':                     'listing_lease_terms',
		'included_in_rent':            'listing_lease_terms',
		'included_in_rent_other':      'listing_lease_terms',
		'security_deposit':            'listing_lease_terms',
		'security_deposit_currency':   'listing_lease_terms',
		'pet_deposit':                 'listing_lease_terms',
		'pet_deposit_currency':        'listing_lease_terms',
		'move_in_fee':                 'listing_lease_terms',
		'move_in_fee_currency':        'listing_lease_terms',
		'other_fees':                  'listing_lease_terms',
		'other_fees_currency':         'listing_lease_terms',
		'other_fees_description':      'listing_lease_terms',
		'payment_echopay':             'listing_lease_terms',
		'payment_manual':              'listing_lease_terms',
		'payment_echopay_id':          'listing_lease_terms',
		'coapply':                     'listing_lease_terms',
		'telecom_wifi':                'listing_lease_terms',
		'telecom_cable':               'listing_lease_terms',
		'special_discount':            'listing_lease_terms',
		'special_discount_expires':    'listing_lease_terms',
		'pets_allowed':                'listing_house_rules',
		'smoking_allowed_inside':      'listing_house_rules',
		'roommate_ok':                 'listing_house_rules',
		'sublease_ok':                 'listing_house_rules',
		'airbnb_ok':                   'listing_house_rules',
		'parties_ok':                  'listing_house_rules',
		'noise_level':                 'listing_house_rules',
		'seniors_only':                'listing_house_rules',
		'tenant_resume':               'listing_application_documents',
		'id_copy':                     'listing_application_documents',
		'personal_references':         'listing_application_documents',
		'credit_report':               'listing_application_documents',
		'letter_of_employment':        'listing_application_documents',
		'pay_stub':                    'listing_application_documents',
		'tenant_insurance':            'listing_application_documents',
	},
}[category]||{})[field];

function setSingleValue(params, auth) {
	log.info({params, auth}, 'setting single value');
	checkRequiredParamsExist(params, {'field':true, 'category':true, 'id':true, 'value':'defined'});
	
	if(params.category === 'listing' && params.field === 'location') {
		return pswExec(`
			update listing_primary_info
			set location = st_geomFromText('point(${parseFloat(params.value.x)} ${parseFloat(params.value.y)})')
			where id = :id and owner_account_id = :owner_account_id;
		`, {
			id: params.id||null,
			owner_account_id: auth.id||null,
		});
	} else if(params.category === 'listing') {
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
	
	//required parameters
	checkRequiredParamsExist(params, { 
		'type_of_rental':true, 
		'listing_title':true, //generated client-side
		'monthly_rent':true, 
		'location':true,
		'image':true,
	});
	checkRequiredParamsExist(params.location, {x:true, y:true});
	
	//optional parameters
	params.address = params.address || null;
	params.city = params.city || null;
	params.province = params.province || null;
	params.postal_code = params.postal_code || null;
	
	//generated parameters
	params.newId = newDatabaseId();
	params.ownerId = auth.id;
	params.now = new Date();
	
	var initialRowsCreated = false;
	return pswExec(`
		insert into listing_primary_info
			(id,     owner_account_id, creation_date, listing_title,  monthly_rent,  type_of_rental,  
			location)
		values
			(:newId, :ownerId,         :now,          :listing_title, :monthly_rent, :type_of_rental, 
			st_geomFromText('point(${parseFloat(params.location.x)} ${parseFloat(params.location.y)})') );
	`, params)
	.then(r=>initialRowsCreated = assertTruthy(r.affectedRows))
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
			insert into listing_address 
				(id,     address,  city,  province,  postal_code) 
			values 
				(:newId, :address, :city, :province, :postal_code);
		`, params),
		pswExec(`
			insert into listing_desc (id) values (:newId);
		`, params),
		addPropertyPicture({id:params.newId, image:params.image}, auth),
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
					conf.scrypt.executionTime)); 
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
			return scrypt.kdf(params.password, conf.scrypt.paramsObj)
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
					now: new Date,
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



function getPropertyPictures(params) {
	return psrExec(`select picture_id as id from listing_pictures where id = :id;`, params);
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
	console.info('IMG', (image[3]&0xf0));
	if(image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff || (image[3]&0xf0) !== 0xe0) { //Sanity check jpeggy 'magic bytes'.
		throw new Error('Invalid JPEG.');
	}
	
	let id = newDatabaseId(); //This gets jwt'd so that we can't do something like id='../../secret.txt' on the front-end.
	
	return pswExec(`
		select owner_account_id from listing_primary_info where id=:id;
	`, { id:params.id })
	.then(id=>new Promise((resolve, reject) => 
		id[0].owner_account_id === auth.id ? 
			resolve() : 
			reject(new Error('not owner of target property')) 
	))
	.then(()=>pswExec(`
		insert into listing_pictures (id, picture_id) values (:id, :picture_id);
	`, { picture_id:id, id:params.id }))
	.then(()=>new Promise(resolve=>{
		try { fs.mkdir(`.image_cache/${auth.id}`, resolve); } catch (e) { resolve(); }
	}))
	.then(()=>new Promise(resolve=>fs.writeFile(
		`.image_cache/${auth.id}/${id}.jpeg`, image, resolve )))
	.then(()=>{ if(!conf.developmentMode) {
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
	.then(()=>({id})); //This leads to the url, on the front-end, of something like 'https://s3-us-west-2.amazonaws.com/cityecho-pictures/' + store.get('my/login/id') + '/' + detokenize(idToken).id + '.jpeg';
}

function deletePropertyPicture(params, auth) {
	return pswExec(`
		delete from listing_pictures 
			using listing_pictures inner join listing_primary_info 
				on listing_pictures.id = listing_primary_info.id
		where
			listing_pictures.picture_id = :picture_id
			and listing_primary_info.owner_account_id = :owner_account_id;
	`, {
		owner_account_id: auth.id||null,
		picture_id: params.id||null,
	})
	.then((r)=>({success:!!r.affectedRows}));
}