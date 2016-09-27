#!/usr/bin/nodejs
/* eslint-env node, es6 */
//The CityEcho API server.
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
const querystring = require('querystring');
const domain = require('domain');
const crypto = require('crypto');
const AWS = conf.developmentMode ? null : require('aws-sdk');
const mailGenerator = new (require('mailgen'))(conf.mailgen);
const QuickBooks = require('node-quickbooks');
const request = require('request');
const moment = require('moment');

const dump = (tag,dat)=>dat?
	(log.debug(tag,dat),dat):
	(dat=tag,log.debug(dat),dat);

const assertTruthy = (val,msg)=>{ if(val) return val; else throw new Error(msg||'falsey'); };

const newDatabaseId = ()=>Array.from(
	new Uint32Array(new Uint8Array(crypto.randomBytes(4*3)).buffer), 
	s=>('00000'+s.toString(36)).slice(-6)
).join('');




//Read in AWS configuration keys to use as env vars later for the AWS API. The AWS API looks in /var/www/.aws/ instead of /home/admin/.aws/ for config when running as a daemon.
let awsConfig = {};
if (AWS) {
	const awsConfigLines = fs.readFileSync(conf.awsConfigPath, 'utf8').split('\n');
	awsConfigLines.find(line => 
		awsConfig.AWS_SECRET_ACCESS_KEY = (/aws_secret_access_key = (.+)/.exec(line)||[])[1]);
	awsConfigLines.find(line => 
		awsConfig.AWS_ACCESS_KEY_ID = (/aws_access_key_id = (.+)/.exec(line)||[])[1]);
	awsConfigLines.find(line => 
		AWS.config.region = (/region = (.+)/.exec(line)||[])[1]);
	//log.warn(AWS.config.region, 'region');
	AWS.config.logger = log;
	AWS.config.accessKeyId = awsConfig.AWS_ACCESS_KEY_ID;
	AWS.config.secretAccessKey = awsConfig.AWS_SECRET_ACCESS_KEY;
	//AWS.config.credentials = AWS.Credentials(awsConfig.AWS_ACCESS_KEY_ID, awsConfig.AWS_SECRET_ACCESS_KEY); //refresh method not implemented
}
//log.info({awsConfig, AWS_config:AWS&&AWS.config}, 'aws config');

const ses = conf.developmentMode ? null : new AWS.SES({apiVersion: '2010-12-01'});



//Separate DB read/write connections, makes it easier for me to avoid accidentally updating something.
//log.info({localInstance:conf.db.localInstance}, 'connecting to DB');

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
		//log.info({type:'reader', threadId:conRead.threadId, sequenceId:conRead.sequenceId}, 'connected to DB'); //threadId seems to be populated after this call, so it's null here.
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
		//log.info({type:'writer', threadId:conWrite.threadId, sequenceId:conWrite.sequenceId}, 'connected to DB');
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
		const d = domain.create();
		d.on('error', reject);
		d.run(() => {
			try {
				conRead.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
			} catch(e) { reject(e); }
		});
	});
};
const psrFunc = func=>{
	return new Promise((resolve, reject)=>{
		conf.db.logQueries && log.info({func, type:'read'}, `sql funcion`);
		const d = domain.create();
		d.on('error', reject);
		d.run(() => {
			try {
				conRead[func]((e,val)=>e ? reject(e) : resolve(val) );
			} catch(e) { reject(e); }
		});
	});
};
const pswExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		massageParamsIn(params);
		conf.db.logQueries && log.info({query, params:params||{}, type:'write'}, 'sql query');
		const d = domain.create();
		d.on('error', reject);
		d.run(() => {
			try {
				conWrite.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
			} catch(e) { reject(e); }
		});
	});
};
const pswFunc = func=>{
	return new Promise((resolve, reject)=>{
		conf.db.logQueries && log.info({func, type:'write'}, `sql funcion`);
		const d = domain.create();
		d.on('error', reject);
		d.run(() => {
			try {
				conWrite[func]((e,val)=>e ? reject(e) : resolve(val) );
			} catch(e) { reject(e); }
		});
	});
};

//sql chokes on stuff like true -> boolean, because boolean is a one-bit field that can be set to 0 or 1. Json is returned as a buffer containing the json string.
function massageParamsIn(params) {
	Object.keys(params||{}).forEach(function(key) {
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
	encodeShortTerm: data => new Promise(resolve=>jwt.sign(
		data,
		conf.jwtSecret, 
		{ algorithm: 'HS256', expiresIn: '2 hours' },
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



//Check that {lat:±y, lng:±x} are within their standard ranges.
function assertLatLong(point) {
	if(point === null) { return point; }
	if(point && ((point.y || point.lat) < -90 || (point.y || point.lat) > 90 || (point.x || point.lng) < -180 || (point.x || point.lng) > 180)) {
		throw new Error('point lat or long out of bounds' + point ? ` (lat ${(point.y || point.lat)}° lng ${(point.x || point.lng)}°)` : ''); }
	return point;
}



//Set up the http interface for nginx.
const srv = http.createServer(respondToHttpRequest);
srv.listen(conf.httpPort);
log.info({url:`http://localhost:${conf.httpPort}`, version:conf.version}, 'CityEcho API Started');

function respondToHttpRequest(req, res) {
	const requestStartTime = process.hrtime();
	const requestDuration = function () {
		const duration = process.hrtime(requestStartTime);
		return duration[0]*1000 + duration[1]/1e6;
	};
	
	const reqId = newDatabaseId();
		
	function shortResponse(cfg) {
		checkRequiredParamsExist(cfg, {status:true, msg:'defined'});
		res.writeHead(cfg.status, {'Content-Type':'text/json'}),
		res.write(JSON.stringify(cfg.msg)),
		res.end();
	}
		
	try {
		if(!haveDBReadConnection || !haveDBWriteConnection) { 
			log.info({read:haveDBReadConnection?'up':'down', write:haveDBWriteConnection?'up':'down'}, 'DB connection error');
			return shortResponse({status:500, msg:'{"reason": "database connection error"}'});
		}
		
		//Should be set to null by nginx.
		if(req.domain !== null) {
			log.warn({reqId}, 'API accessor domain not null');
			return shortResponse({status:403, msg:'{"reason": "incorrect API accessor"}'});
		}
		
		//Weak csrf check. Probably can be removed if causes troubles… or just skipped if undefined.
		if(!conf.accessorDomainWhitelist.find(regex=>regex.test(req.headers.referer))) {
			log.warn({reqId, referer:req.headers.referer}, `unknown API referrer ${req.headers.referer}`);
			return shortResponse({status:403, msg:'{"reason": "unknown referrer"}'});
		}
		
		const parsedUrl = parseQueryUrl(req.url);
		if(!(parsedUrl.action in actions)) { 
			log.info({reqId, action:parsedUrl.action}, `unknown API action ${parsedUrl.action}`);
			return shortResponse({status:500, msg:'{"reason": "unknown action"}'});
		}
		const actionData = actions[parsedUrl.action];
		
		if(0 > Object.keys(actionData).indexOf(req.method)) {
			log.info({reqId, action:parsedUrl.action, method:req.method}, 'unsupported HTTP method for action');
			return shortResponse({status:405, msg:'{"reason": "unsupported HTTP method"}'});
		}
		
		log.info({
			reqId, 
			url: req.url, 
			method: req.method, 
			action: parsedUrl.action, 
			referer: req.headers.referer,
		}, 'processing request');
		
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
			
			if(data._authTokenCookie !== undefined) {
				res.writeHead(200, { 
					'Content-Type': 'text/json', 
					'Set-Cookie': `authToken=${data._authTokenCookie}; path=/; expires=Sat, 01-Jan-2100 00:00:00 PST; ${conf.developmentMode?'':'secure;'} HttpOnly;`, //No 'secure' during development as it prevents the cookie from getting sent to http://localhost….
				});
			} else if(data._redirect) {
				res.writeHead(303, {
					'Location': data._redirect,
				});
			} else if(data._allowCors) {
				log.info('allowing cors');
				res.writeHead(data._http_status||200, { 'Content-Type': 'text/json', 'Access-Control-Allow-Origin': '*'});
			} else{
				res.writeHead(data._http_status||200, { 'Content-Type': 'text/json', });
			}
			
			//Do not send _'d properties, they're private - they're how the callback communicates 'out of band' data such as cookies or the http status code.
			for (let prop of Object.keys(data)) if (prop[0] === '_') {
				delete data[prop];
			}
			
			res.write(JSON.stringify(data));
			res.end();
			
			log.info({
				reqId, 
				elementCount:Object.keys(data).length, 
				url:req.url, 
				durationMs:requestDuration(),
			}, 'response successful');
		})
		.catch(reason=>{
			log.warn(reason, 'caught reason');
			if(reason.message === 'logged out') {
				shortResponse({status:403, msg:reason.message});
			} else {
				log.error({
					reqId, 
					action:parsedUrl.action, 
					err:reason, //see reason.stack for error stack?
					durationMs:requestDuration(),
				}, 'response promise failed'); 
				shortResponse({status:500, msg:reason._report||''});
			}
		});
		
	} catch (err) {
		log.error({reqId, err, durationMs:requestDuration()}, 'response preperation failed');
		shortResponse({status:500, msg:''});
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
		return bodyDataPromise.then(()=>resolve(authData)).error(reject);
	});
}



var parseQueryUrl = function(urlStr) {
	if(!urlStr) { throw new Error('undefined url'); }
	
	const urlObj = url.parse(urlStr);
	
	const path_parts = urlObj.pathname.split('/');
	if(path_parts[0] !== '' || path_parts[1] !== 'api' || path_parts[2] !== '0.1') {
		log.info(path_parts, 'bad api url');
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
			if(!paramsObj[key]) { throw new Error(`param ${key} is required to be non-empty. (eg, …&${key}=foo&…)`); }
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
		GET: {authed:false, action:()=>[0,1,0]},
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
	create3rdPartyListing: {
		POST: {authed:false, action:create3rdPartyListing},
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
	
	propertySearch: {
		GET: {authed:false, action:getPropertySearch},
		POST: {authed:true, action:createPropertySearch},
		DELETE: {authed:true, action:deletePropertySearch},
	},
	myPropertySearches: {
		GET: {authed:true, action:getMyPropertySearches},
	},
	
	ste: {
		GET: {authed:false, action:sendTestEmail},
	},
	
	verifyEmail: {
		GET: {authed:true, action:sendEmailVerification},
		POST: {authed:false, action:verifyUserEmail},
	},
	
	qboAppCenterBaseUrl: {
		GET: {authed:false, action:()=>QuickBooks.APP_CENTER_BASE},
	},
	qboRequestToken: {
		GET: {authed:false, action:qboRequestToken},
	},
	qboTokenCallback: {
		GET: {authed:false, action:qboTokenCallback},
	},
	qboTest: {
		GET: {authed:false, action:qboTest},
	},
	
	areaRent: {
		GET: {authed:false, action:getAreaRent},
	},
	
	saveSearchCriteriaForRentopedia: {
		POST: {authed:false, action:saveSearchCriteriaForRentopedia},
	},
	signUpForRentopediaEmail: {
		POST: {authed:false, action:signUpForRentopediaEmail},
	},
	verifyRentopediaSubscription: {
		POST: {authed:false, action:verifyRentopediaSubscription},
	},
	
	verifyRentopediaSubscriptionAndCreateAccount: {
		POST: {authed:false, action:verifyRentopediaSubscriptionAndCreateAccount},
	},
	
	sendUsAMessage: {
		POST: {authed:false, action:sendUsAMessage},
	},
	
	signUpForNewsletterEmail: {
		POST: {authed:false, action:signUpForNewsletterEmail},
	},
	verifyNewsletterSubscription: {
		POST: {authed:false, action:verifyNewsletterSubscription},
	},
	
	verifyNewsletterSubscriptionAndCreateAccount: {
		POST: {authed:false, action:verifyNewsletterSubscriptionAndCreateAccount},
	},
	
	cspReport: {
		POST: {authed:false, action:recordCSPReport},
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
			ifnull(a.available_not_taken, true) = true and
			a.location is not null and
			b.id = a.id and 
			c.id = a.id and 
			d.id = a.id and 
			e.id = a.id and 
			f.id = a.id and 
			g.id = a.id
		limit 100;
	`); 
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
const fieldDatabaseTable = (category, field) => 
	(conf.individuallySettableFields[category]||{})[field];

function setSingleValue(params, auth) {
	log.info({params, auth}, 'setting single value');
	checkRequiredParamsExist(params, {'field':true, 'category':true, 'id':true, 'value':'defined'});
	
	if(params.category === 'listing' && params.field === 'location') {
		assertLatLong(params.value); //Ensure no invalid values are set.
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
		const tableName = fieldDatabaseTable(params.category, params.field);
		const fieldName = params.field;
		if(!tableName) { throw new Error(`Unknown category/field: ${params.category}/${params.field}. If this is unexpected, try adding an entry to fieldDatabaseTable.`); }
		//tableName and fieldName are now trusted, tableName would have been undefined if either didn't exist.
		
		return pswExec(`
			update ${tableName}
			set ${fieldName} = :value
			where id = :id and owner_account_id = :owner_account_id;
		`, {
			id: params.id||null,
			owner_account_id: auth.id||null,
			value: params.value,
		});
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
	assertLatLong(params.location);
	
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

function create3rdPartyListing(params) {
	return new Promise((resolve, reject) => {
		if(params.key != conf.scraperKey) { //Vulnerable to timing attacks; but given createListing is public no big deal.
			log.info({params}, 'unauthed 3rd party listing');
			throw new Error('unauthorised');
		}
		log.info({params}, 'creating new 3rd party listing');
		
		//required parameters
		checkRequiredParamsExist(params, { '3rd_party_source':true, 'monthly_rent':true });
		params.third_party_source = params['3rd_party_source']; //can't sub in starting with a numeral
		//checkRequiredParamsExist(params.location, {x:true, y:true});
		
		//optional parameters
		params.address = params.address || null;
		params.city = params.city || null;
		params.province = params.province || null;
		params.postal_code = params.postal_code || null;
		params.listing_title = params.listing_title || null;
		params.bedrooms = params.bedrooms || null;
		params.square_feet = params.square_feet || null;
		params.smoking_allowed_inside = params.smoking_allowed_inside || null;
		params.wheelchair_accessible = params.wheelchair_accessible || null;
		params.pets_allowed = params.pets_allowed || null;
		params.type_of_rental = params.type_of_rental || null;
		params.listing_description_summary = params.listing_description_summary || null;
		
		params.location = assertLatLong(params.location || null);
		params.listing_description_full = params.listing_description_full || null;
		params.full_bathrooms = params.full_bathrooms || null;
		params.available_on = params.available_on ? moment(params.available_on) : null;
		params.available_until = params.available_until ? moment(params.available_until) : params.available_on ? moment(params.available_on).add(1, 'week') : null;
		params.pictures = params.pictures ? JSON.stringify(params.pictures) : '[]';
		
		params.furnishings = params.furnishings || null;
		params.laundry = params.laundry || null;
		
		//generated parameters
		params.newId = newDatabaseId();
		params.ownerId = null;
		params.now = new Date();
		
		var initialRowsCreated = false;
		psrExec(`
			select 
				id 
			from 
				listing_primary_info 
			where 
				listing_title = :listing_title 
				and ifnull(monthly_rent, -1) = ifnull(:monthly_rent, -1)
			limit 1
		`, params)
		.then(existing => {
			if(existing.length) {
				params.id = existing[0].id;
				return resolve(Promise.all([
					pswExec(`
						update listing_primary_info
						set 
							listing_title = coalesce(listing_title, :listing_title),
							monthly_rent = coalesce(monthly_rent, :monthly_rent),
							type_of_rental = coalesce(type_of_rental, :type_of_rental),
							listing_description_summary = coalesce(listing_description_summary, :listing_description_summary),
							available_on = coalesce(available_on, :available_on),
							available_until = coalesce(available_until, :available_until),
							pictures = coalesce(pictures, :pictures)
							${!params.location ? `` : `, location = st_geomFromText('point(${parseFloat(params.location.x)} ${parseFloat(params.location.y)})')`}
						where id = :id;
					`, params),
					pswExec(`
						update listing_house_rules
						set 
							pets_allowed = coalesce(pets_allowed, :pets_allowed),
							smoking_allowed_inside = coalesce(smoking_allowed_inside, :smoking_allowed_inside)
						where id = :id;
					`, params),
					pswExec(`
						update listing_amenities
						set 
							furnishings = coalesce(furnishings, :furnishings),
							laundry = coalesce(laundry, :laundry),
							bedrooms = coalesce(bedrooms, :bedrooms),
							wheelchair_accessible = coalesce(wheelchair_accessible, :wheelchair_accessible),
							full_bathrooms = coalesce(full_bathrooms, :full_bathrooms)
						where id = :id;
					`, params),
					pswExec(`
						update listing_address
						set 
							address = coalesce(address, :address),
							city = coalesce(city, :city),
							province = coalesce(province, :province),
							postal_code = coalesce(postal_code, :postal_code)
						where id = :id;
					`, params),
					pswExec(`
						update listing_desc
						set 
							square_feet = coalesce(square_feet, :square_feet),
							listing_description_full = coalesce(listing_description_full, :listing_description_full)
						where id = :id;
					`, params),
				])
				.then(()=>({ _allowCors:true, id:params.id, exists:true }) ));
			} else {
				return resolve(pswExec(`
					insert into listing_primary_info
						(id,     owner_account_id, 3rd_party_source,    creation_date, listing_title,  monthly_rent,  type_of_rental,  listing_description_summary,  available_on,  available_until, pictures, available_not_taken
						${!params.location ? `` : `, location`} )
					values
						(:newId, :ownerId,         :third_party_source, :now,          :listing_title, :monthly_rent, :type_of_rental, :listing_description_summary, :available_on, :available_until, :pictures, true
						${!params.location ? `` : `, st_geomFromText('point(${parseFloat(params.location.x)} ${parseFloat(params.location.y)})')`} );
				`, params)
				.then(r=>initialRowsCreated = assertTruthy(r.affectedRows))
				.then(()=>Promise.all([
					pswExec(`
						insert into listing_application_documents (id) values (:newId);
					`, params),
					pswExec(`
						insert into listing_house_rules 
							(id, pets_allowed, smoking_allowed_inside) 
						values 
							(:newId, :pets_allowed, :smoking_allowed_inside);
					`, params),
					pswExec(`
						insert into listing_lease_terms (id) values (:newId);
					`, params),
					pswExec(`
						insert into listing_amenities 
							(id,     furnishings,  laundry,  bedrooms,  wheelchair_accessible,  full_bathrooms) 
						values 
							(:newId, :furnishings, :laundry, :bedrooms, :wheelchair_accessible, :full_bathrooms);
					`, params),
					pswExec(`
						insert into listing_address 
							(id,     address,  city,  province,  postal_code) 
						values 
							(:newId, :address, :city, :province, :postal_code);
					`, params),
					pswExec(`
						insert into listing_desc 
							(id, square_feet, listing_description_full) 
						values 
							(:newId, :square_feet, :listing_description_full);
					`, params),
				]) )
				.then(res => {
					if(!res || !initialRowsCreated) { throw new Error('Could not create property.'); }
					return { _allowCors:true, id:params.newId, exists:false };
				}) );
			}
		});
	})
	.error(reason => {
		log.error(reason, 'failed adding 3rd party listing');
		return { _allowCors:true, _http_status:500, reason };
	});
}


function getLoginToken(params) {
	checkRequiredParamsExist(params, {'email':true, 'password':true});
	params.email = params.email.toLowerCase(); //Emails are suppose to be case-sensitive, but in practise they're not.

	return psrExec(
		`select id, email, password, name from accounts where email=:email;`,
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
							email: account.email,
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
	return Promise.resolve({ _authTokenCookie: '', success: true });
}

//TODO: Add in createLogin here. Don't forget to check if the user already exists, and, if they do, log them in to that account instead. Also, email verification.
function createAccount(params) {
	checkRequiredParamsExist(params, {'email':true, 'password':true});
	params.email = params.email.toLowerCase();
	
	return psrExec(
		`select id, email, password, name from accounts where email=:email;`,
		params
	).then(accounts => {
		//If the account exists, email a password reset link instead of an email confirmation email.
		//Password reset links should include the hash of the new password, as specified on the form, to be persisted to the DB.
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
					now: new Date(),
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
	if(image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff || (image[3]&0xf0) !== 0xe0) { //Sanity check for jpeggy 'magic bytes'.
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
	.then(()=>({id, _http_status:201})); //This leads to the url, on the front-end, of something like 'https://s3-us-west-2.amazonaws.com/cityecho-pictures/' + store.get('my/login/id') + '/' + detokenize(idToken).id + '.jpeg';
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



function getPropertySearch(params, auth) {
	return psrExec(`
		select 
			id, owner_account_id, name, start_date, end_date, bedrooms, full_bathrooms, half_bathrooms, space_house, space_apartment, space_townhouse, min_monthly_rent, min_monthly_rent_currency, max_monthly_rent, max_monthly_rent_currency, bldg_apartment, bldg_townhouse, bldg_house, unfurnished, partly_furnished, fully_furnished, near, parking_spots, parking_type, laundry, dishwasher, yard, kitchen, fireplace, gym, pool, hot_tub, patio_or_balcony, pets_allowed, home_office, roommate_ok, wheelchair_accessible, telecom_wifi, airbnb_ok, parties_ok, smart_home, green_building, professional_manager, professional_caretaker, seniors_only, lease_length_months, payment_mode, self_managed_utilities, all_inclusive_rent, split_rent_payment, special_discount, rent_includes_wifi, rent_includes_hot_water, rent_includes_heating, rent_includes_gas, rent_includes_electricity
		from 
			property_searches 
		where 
			id = :id;
	`, params)
	.then(r=>r[0]||{});
}

function getMyPropertySearches(params, auth) {
	return psrExec(`
		select 
			id, owner_account_id, name, start_date, end_date, bedrooms, full_bathrooms, half_bathrooms, space_house, space_apartment, space_townhouse, min_monthly_rent, min_monthly_rent_currency, max_monthly_rent, max_monthly_rent_currency, bldg_apartment, bldg_townhouse, bldg_house, unfurnished, partly_furnished, fully_furnished, near, parking_spots, parking_type, laundry, dishwasher, yard, kitchen, fireplace, gym, pool, hot_tub, patio_or_balcony, pets_allowed, home_office, roommate_ok, wheelchair_accessible, telecom_wifi, airbnb_ok, parties_ok, smart_home, green_building, professional_manager, professional_caretaker, seniors_only, lease_length_months, payment_mode, self_managed_utilities, all_inclusive_rent, split_rent_payment, special_discount, rent_includes_wifi, rent_includes_hot_water, rent_includes_heating, rent_includes_gas, rent_includes_electricity
		from 
			property_searches 
		where 
			owner_account_id = :id;
	`, auth);
}

function createPropertySearch(params, auth) {
	const newId = newDatabaseId();
	return pswExec(`
		insert into property_searches 
			(id,     owner_account_id, creation_date, name, start_date)
		values 
			(:newId, :owner,           :now,          :name, :start_date)
	`, {
		newId,
		owner: auth.id||null,
		now: new Date(),
		name: 'New Search',
		start_date: new Date(),
	}).then(r=>{
		if(!r.affectedRows) { 
			throw new Error('property search creation failed'); }
		return { id:newId, _http_status:201 };
	});
}

function deletePropertySearch(params, auth) {
	return pswExec(`
		delete from property_searches
		where
			id = :id
			and owner_account_id = :owner_account_id;
	`, {
		id: params.id||null,
		owner_account_id: auth.id||null,
	})
	.then(r=>{
		if(!r.affectedRows) { 
			throw new Error('property search deletion failed'); }
		return {};
	});
}



function sendTestEmail(params, auth) {
	return sendEmail('info+test@cityecho.ca', 'test email', {
		body: {
			intro: 'Welcome to Cityecho!',
			action: {
				instructions: 'To verify your email address, please click the button:',
				button: {
					color: 'green',
					text: 'Confirm Your Email',
					link: `${conf.domain}/back-door`,
				},
			},
			outro: 'Need help or have questions? Please reply to this email, we\'d quite like to hear from you!',
		},
	});
}



function sendEmail(destinationAddress, header, messageConfig) {
	messageConfig.body.name = messageConfig.body.name || destinationAddress;
	if(typeof header !== 'string') { throw new Error('header must be string'); }
	
	return new Promise((resolve, reject)=>{
		if(conf.developmentMode) {
			log.warn('dev mode on, not sending email', header+'\n\n'+mailGenerator.generatePlaintext(messageConfig));
			resolve({});
		} else {
			ses.sendEmail({
				Destination: {
					ToAddresses: [
						destinationAddress,
						//'info@cityecho.ca',
						//'bounce@simulator.amazonses.com',
					],
				},
				Message: {
					Body: {
						Html: { //use mailgen to make these
							Data: mailGenerator.generate(messageConfig),
							Charset: 'utf-8',
						},
						Text: {
							Data: mailGenerator.generatePlaintext(messageConfig),
							Charset: 'utf-8'
						}
					},
					Subject: {
						Data: header,
						Charset: 'utf-8'
					}
				},
				Source: 'info@cityecho.ca',
				ReturnPath: 'info@cityecho.ca', //TODO: Why is this emailing me complaints but not bounces at my personal address? Maybe if we go through Simple Notification Service we can automate the queue that way.
			}, function(err, data) {
				if (err) { 
					log.error('email', err, err.stack); 
					reject('Server could not send email.');
				}
				
				log.info('email', data);
				resolve({});
			});
		}
	});
}



function sendEmailVerification(params, auth) {
	log.info({params, auth}, 'verifying user email');
	
	return psrExec(
		`select email from accounts where id = :id;`,
		auth
	).then(res => signedToken.encodeShortTerm({ 
			email: assertTruthy(res[0].email), 
			id: auth.id,
			callback: 'verifyUserEmail',
		})
		.then(token => sendEmail(res[0].email, 'Cityecho Registration', {
			body: {
				intro: 'Welcome to Cityecho!',
				action: {
					instructions: 'To verify your email address, please click the button:',
					button: {
						color: 'green',
						text: 'Confirm Your Email',
						link: `${conf.domain}/confirm-email-address?token=${encodeURIComponent(token)}`,
					},
				},
				outro: 'If you did not request this email, you may safely ignore it. If you want any help or have questions, please reply to this email. We\'d quite like to hear from you!',
			},
		}))
	);
}

//Called when someone clicks the link in their activation email.
function verifyUserEmail(params) {
	//TODO: This function could really, really stand to be tested.
	log.info(params, 'verify params');
	
	if(!params.token) { return {verified:false, reason:'noToken', _http_status:400}; }
	
	return signedToken.decode(params.token)
	.catch(()=>({verified:false, reason:'badToken', _http_status:400}))
	.then(token => pswExec(`
		update accounts 
		set email_verified = true 
		where id = :id and email = :email; #Ensure email hasn't changed in the duration the token was issued for.
		`, {
			id:token.id||null, 
			email:token.email||null,
		}
	))
	.then((r)=>r.affectedRows?{verified:true}:{verified:false, reason:'badToken', _http_status:403});
}



//QUICKBOOKS/QBO STUFF
var requestTokenSecret;

var qboRequestTokenKey; scrypt.kdf(conf.qbo.accessKey, conf.scrypt.paramsObj).then(k=>qboRequestTokenKey=k);
function qboRequestToken(params) {
	checkRequiredParamsExist(params, {'key':true});
	return scrypt.verifyKdf(qboRequestTokenKey, params.key)
	.then(matches=>{
		if(!matches) { throw new Error('incorrect key'); }
		
		return new Promise((resolve, reject) => 
			request.post({
				url: QuickBooks.REQUEST_TOKEN_URL,
				oauth: {
					callback: `${conf.domain}/api/0.1/qboTokenCallback?key=${encodeURIComponent(conf.qbo.callbackKey)}`,
					consumer_key: conf.qbo.consumerKey,
					consumer_secret: conf.qbo.consumerSecret,
				}
			}, function (err, response, data) {
				var requestToken = querystring.parse(data);
				if(requestToken.oauth_problem) { 
					log.error(requestToken, 'oAuth fetch failed');
					return reject('oAuth fetch failed');
				}
				requestTokenSecret = requestToken.oauth_token_secret;
				//log.warn(requestToken, 'requestToken');
				return resolve({ _redirect:QuickBooks.APP_CENTER_URL+requestToken.oauth_token });
			})
		);
	});
}

var qboTokenCallbackKey; scrypt.kdf(conf.qbo.callbackKey, conf.scrypt.paramsObj).then(k=>qboTokenCallbackKey=k);
function qboTokenCallback(params) {
	checkRequiredParamsExist(params, {'key':true});
	return scrypt.verifyKdf(qboTokenCallbackKey, params.key)
	//return new Promise.resolve(true)
	.then(matches=>new Promise((resolve, reject) => {
		if(!matches) { return reject('incorrect key'); }
		
		request.post({
			url: QuickBooks.ACCESS_TOKEN_URL,
			oauth: {
				consumer_key: conf.qbo.consumerKey,
				consumer_secret: conf.qbo.consumerSecret,
				token: params.oauth_token,
				token_secret: requestTokenSecret,
				verifier: params.oauth_verifier,
				realmId: params.realmId,
			}
		}, function (e, r, data) {
			var accessToken = querystring.parse(data);
			
			pswExec(`delete from quickbooks_authentication`)
			.then(()=>pswExec(`
				insert into quickbooks_authentication 
					( consumer_key,  consumer_secret,  oauth_token,  oauth_token_secret,  realm)
				values 
					(:consumer_key, :consumer_secret, :oauth_token, :oauth_token_secret, :realm)
			`, {
				consumer_key: conf.qbo.consumerKey,
				consumer_secret: conf.qbo.consumerSecret,
				oauth_token: accessToken.oauth_token,
				oauth_token_secret: accessToken.oauth_token_secret,
				realm: params.realmId,
			}))
			.then(()=>log.info('updated qbo credentials'))
			.error((e)=>log.fatal(new Error(e), 'Failed to update qbo credentials, may have deleted existing credentials. Rent payments will stop happening now!'))
			.then(()=>{
				
				const qbo = new QuickBooks(
					conf.qbo.consumerKey,
					conf.qbo.consumerSecret,
					accessToken.oauth_token,
					accessToken.oauth_token_secret,
					params.realmId,
					true, //use the Sandbox
					true //turn debugging on
				);
				
				//test out account access
				qbo.findAccounts(function(err, accounts) {
					if(accounts.QueryResponse) {
						accounts.QueryResponse.Account.forEach(function(account) {
							log.info(account.Name);
						});
						resolve(accounts.QueryResponse.Account);
					} else {
						resolve({err, accounts});
					}
				});
			});
		});
	}) );
}

function qboTest() {
	return psrExec(`select * from quickbooks_authentication`)
	.then(auth_=>new Promise((resolve, reject) => {
		const auth = auth_[0];
		if(!auth) { 
			log.fatal('No quickbooks_authentication db record found. Create on by authenticating on ~/qbo.'); 
			return reject('QBO not integrated; please set up QBO.');
		}
		
		auth.sandbox = true;
		auth.debugging = true;
		
		const qbo = new QuickBooks(
			auth.consumer_key,
			auth.consumer_secret,
			auth.oauth_token,
			auth.oauth_token_secret,
			auth.realm,
			auth.sandbox,
			auth.debugging);
			
		//test out account access
		qbo.findAccounts(function(err, accounts) {
			if(accounts.QueryResponse) {
				accounts.QueryResponse.Account.forEach(function(account) {
					log.info(account.Name);
				});
				resolve(accounts.QueryResponse.Account);
			} else {
				resolve({err, accounts});
			}
		});
	}));
}



function getAreaRent(params) {
	log.info(params, 'getAreaRent');
	
	const around = assertLatLong(JSON.parse(params.around));
	return psrExec(`
		select 
			a.monthly_rent, a.type_of_rental, a.location,
			b.furnishings, b.bedrooms, b.full_bathrooms, b.half_bathrooms,
			c.listing_condition,
			ST_Distance_Sphere(a.location_indexed, st_geomFromText('point(${parseFloat(around.x)} ${parseFloat(around.y)})')) as distance 
		from 
			listing_primary_info a,
			listing_amenities b,
			listing_desc c
		where 
			a.location is not null and
			a.monthly_rent is not null and
			a.monthly_rent >= 300.00 and
			a.monthly_rent <= 30000.00 and
			2500 >= ST_Distance_Sphere(a.location_indexed, st_geomFromText('point(${parseFloat(around.x)} ${parseFloat(around.y)})')) and #measured in meters
			b.id = a.id and
			c.id = a.id
		order by distance 
		limit 500;
	`);
}



//This function saves the rentopedia search criteria a user has entered, as the user enters it. This is deduplicated with a random user-generated sessionStorage-backed ID.
function saveSearchCriteriaForRentopedia(params) {
	log.info(params, 'saveSearchCriteriaForRentopedia');
	
	checkRequiredParamsExist(params, {'user_id':true});
	const location = params.location || null;
	assertLatLong(location);
	
	//Update this to reflect the optional location; store it as a st_geomFromText if it exists or null otherwise.
	return psrExec(`
		select 
			user_id, email
		from 
			rent_o_pedia_last_searches
		where 
			user_id = :user_id 
			or email is not null and email = :email
		order by email desc, user_id #desc to bring null emails to the bottom if user_id is matched, since we sample from the top and want matching emails
		limit 5
	`, params)
	.then(resp=>{
		if(!resp.length) {
			return pswExec(`
				insert into rent_o_pedia_last_searches
					(user_id,  email,  rent,  address,  bedrooms,  full_bathrooms,  half_bathrooms,  type_of_rental,  furnishings,  targeted_at
					${!location ? `` : `, location`} )
				values
					(:user_id, :email, :rent, :address, :bedrooms, :full_bathrooms, :half_bathrooms, :type_of_rental, :furnishings, :targeted_at
					${!location ? `` : `, st_geomFromText('point(${parseFloat(location.lng)} ${parseFloat(location.lat)})')`} );
			`, params);
		} else {
			return pswExec(`
				update rent_o_pedia_last_searches
				set 
					user_id = coalesce(:user_id, user_id),
					email = coalesce(:email, email),
					rent = coalesce(:rent, rent),
					address = coalesce(:address, address),
					bedrooms = coalesce(:bedrooms, bedrooms),
					full_bathrooms = coalesce(:full_bathrooms, full_bathrooms),
					half_bathrooms = coalesce(:half_bathrooms, half_bathrooms),
					type_of_rental = coalesce(:type_of_rental, type_of_rental),
					furnishings = coalesce(:furnishings, furnishings),
					targeted_at = coalesce(:targeted_at, targeted_at)
					${!params.location ? `` : `, location = st_geomFromText('point(${parseFloat(location.lng)} ${parseFloat(location.lat)})')`}
				where user_id = :user_id;
			`, params);
		}
	})
	.then(()=>({}));
}



function getUserFromEmail(email) {
	return pswExec(`select * from accounts where email = :email;`, {email})
	.then(r=>r[0]);
}

function registerAccountForRentopediaEmails(serachParameters) {
	checkRequiredParamsExist(serachParameters, {user_id:true, email:true});
	const location = serachParameters.location || null;
	assertLatLong(location);
	
	return pswExec(`
		insert into rent_o_pedia_emails
			(user_id,  email,  rent,  address,  bedrooms,  full_bathrooms,  half_bathrooms,  type_of_rental,  furnishings,  targeted_at
			${!location ? `` : `, location`} )
		values
			(:user_id, :email, :rent, :address, :bedrooms, :full_bathrooms, :half_bathrooms, :type_of_rental, :furnishings, :targeted_at
			${!location ? `` : `, st_geomFromText('point(${parseFloat(location.lng)} ${parseFloat(location.lat)})')`} );
	`, serachParameters)
	.then(r=>{
		if(!r.affectedRows) { throw new Error('database error: could not sign up for search'); }
		return {};
	});
}



//This function saves the rentopedia search criteria a user has entered, when the user subscribes to the search with the 'sign up' button. This is not deduplicated, because a user could be interested in more than one thing, and it is not deduplicated by id because two different people might sign up one after the other during the same session.
const USER_EXISTS = true;
const USER_DOES_NOT_EXIST = false;
function signUpForRentopediaEmail(params) {
	log.info(params, 'signUpForRentopediaEmail');
	
	return getUserFromEmail(params.email)
	.then(account=>{
		if(account) {  //If the email is taken…
			if(account.id === params.user_id && account.email_verified) { //and it's the same as our verified account email (we're logged in here)
				//just subscribe now, no confirmation necessary
				return registerAccountForRentopediaEmails(params)
				.then(()=>({emailed:false}));
			} else { //and it's not verified or it isn't our account email
				//on email link clicked, subscribe and mark account as email confirmed account and log in
				params.email_account_id = account.id;
				return sendRentopediaSubscriptionEmail(params, USER_EXISTS)
				.then(()=>({emailed:true}));
			}
		} else { //If the email isn't taken, regardless of logged-in-status
			//on email link clicked, subscribe and create email confirmed account and log in user
			return sendRentopediaSubscriptionEmail(params, USER_DOES_NOT_EXIST)
				.then(()=>({emailed:true}));
		}
	});
}

function sendRentopediaSubscriptionEmail(searchParameters, userExists) {
	log.info({searchParameters}, userExists ? 'sending email to subscribe existing account' : 'sending email to subscribe new account');
	
	return signedToken.encodeShortTerm({ 
		searchParameters,
		callback: userExists?'verifyRentopediaSubscription':'verifyRentopediaSubscriptionAndCreateAccount',
	})
	.then(token => sendEmail(searchParameters.email, 'Cityecho Registration', {
		body: {
			title: 'Confirm subscription to search updates',
			intro: `You recently signed up for updates regarding a Cityecho Rentopeida search. These updates will arrive every few months, and contain news and information regarding how the average rent in your area has changed.`,
			action: {
				instructions: 'To verify your subscription, please click the button:',
				button: {
					color: 'green',
					text: 'Confirm Subscription',
					link: `${conf.domain}/confirm-email-address?token=${encodeURIComponent(token)}`,
				},
			},
			outro: 'If you did not request this email, you may safely ignore it. If you want help or have questions, please reply to this email. We\'d quite like to hear from you!',
		},
	}));
}

function verifyRentopediaSubscription(params) {
	//TODO: This function could really, really stand to be tested.
	log.info(params, 'verify params');
	
	if(!params.token) { return {verified:false, reason:'noToken', _http_status:400}; }
	
	let decodedToken;
	
	return signedToken.decode(params.token)
	.catch(()=>({verified:false, reason:'badToken', _http_status:400}))
	.then(token => decodedToken = token)
	.then(()=>pswExec(`
		update accounts 
		set email_verified = true 
		where id = :id and email = :email; #Ensure email hasn't changed in the duration the token was issued for.
		`, {
			id:decodedToken.searchParameters.email_account_id||null, 
			email:decodedToken.searchParameters.email||null,
		}
	))
	.then(r=>{
		if(!r.affectedRows) { throw new Error('database error: could not sign up for search'); }
		return {};
	})
	.then(()=>{
		decodedToken.searchParameters.user_id = decodedToken.searchParameters.email_account_id;
		return registerAccountForRentopediaEmails(decodedToken.searchParameters);
	});
	//TODO: log user in
}

function verifyRentopediaSubscriptionAndCreateAccount(params) {
	//TODO: This function could really, really stand to be tested.
	log.info(params, 'verify params');
	signedToken.decode(params.token).then(dump.bind(0,'decodedParams'));
	
	if(!params.token) { return {verified:false, reason:'noToken', _http_status:400}; }
	
	let decodedToken;
	
	return signedToken.decode(params.token)
	.catch(()=>({verified:false, reason:'badToken', _http_status:400}))
	.then(token => decodedToken = token)
	.then(()=>pswExec(`
		insert into accounts 
			(id,     creation_date, name,        email, email_verified)
		values 
			(:newId, :now,          'Anonymous', :email, true)
	`, {
		newId: decodedToken.searchParameters.user_id = newDatabaseId(),
		email: decodedToken.searchParameters.email,
		now: new Date(),
	} ) )
	.then(()=>registerAccountForRentopediaEmails(decodedToken.searchParameters))
	.catch(err=>{
		err.__report = err.code==='ER_DUP_ENTRY'?'email already registered':'database error';
		throw err;
	});
	//TODO: log user in
}



function sendUsAMessage(params) {
	return sendEmail('info+rentopedia-contact@cityecho.ca', 'website contact-us message', {
		body: {
			title: ' ',
			greeting: ' ',
			intro: [`${params.name} has sent CityEcho a message from ${params.url}.`, params.message],
			action: {
				button: {
					color: '#76CDC0',
					text: 'reply to '+params.address,
					link: 'mailto:'+params.address,
				}
			},
			signature: 'Automatically yours',
			product: { name: 'the Cityecho server' },
		}
	});
}



function registerNewsletterEmail(email) {
	return pswExec(`insert into newsletter_emails (email) values (:email)`, {email})
	//TODO: Send verification email.
	.catch(error=>{
		error._report = 'database error';
		throw error;
	})
	.then(r=>{
		if(!r.affectedRows) { 
			throw new Error('newsletter registration failed'); }
		return {};
	});
}



function signUpForNewsletterEmail(params) {
	log.info(params, 'signUpForRentopediaEmail');
	
	return getUserFromEmail(params.email)
	.then(account=>{
		if(account) {  //If the email is taken…
			if(account.id === params.user_id && account.email_verified) { //and it's the same as our verified account email (we're logged in here)
				//just subscribe now, no confirmation necessary
				return registerNewsletterEmail(params.email)
				.then(()=>({emailed:false}));
			} else { //and it's not verified or it isn't our account email
				//on email link clicked, subscribe and mark account as email confirmed account and log in
				params.email_account_id = account.id;
				return sendNewsletterSubscriptionEmail(params.email, USER_EXISTS)
				.then(()=>({emailed:true}));
			}
		} else { //If the email isn't taken, regardless of logged-in-status
			//on email link clicked, subscribe and create email confirmed account and log in user
			return sendNewsletterSubscriptionEmail(params.email, USER_DOES_NOT_EXIST)
				.then(()=>({emailed:true}));
		}
	});
}

function sendNewsletterSubscriptionEmail(email, userExists) {
	log.info({email}, userExists ? 'sending email to subscribe existing account' : 'sending email to subscribe new account');
	
	return signedToken.encodeShortTerm({ 
		email,
		callback: userExists?'verifyNewsletterSubscription':'verifyNewsletterSubscriptionAndCreateAccount',
	})
	.then(token => sendEmail(email, 'Cityecho Registration', {
		body: {
			title: 'Confirm your cityecho newsletter subscription',
			intro: `You recently signed up for the Cityecho newsletter. We will tell you all the cool stuff we're up to once every few months, as well as interesting facts we've found out along the way.`,
			action: {
				instructions: 'To verify your subscription, please click the button:',
				button: {
					color: 'green',
					text: 'Confirm Subscription',
					link: `${conf.domain}/confirm-email-address?token=${encodeURIComponent(token)}`,
				},
			},
			outro: 'If you did not request this email, you may safely ignore it. If you want help or have questions, please reply to this email. We\'d quite like to hear from you!',
		},
	}));
}



function verifyNewsletterSubscription(params) {
	//TODO: This function could really, really stand to be tested.
	log.info(params, 'verify params');
	
	if(!params.token) { return {verified:false, reason:'noToken', _http_status:400}; }
	
	let decodedToken;
	
	return signedToken.decode(params.token)
	.catch(()=>({verified:false, reason:'badToken', _http_status:400}))
	.then(token => decodedToken = token)
	.then(()=>pswExec(
		`update accounts set email_verified = true where email = :email;`,
		{ email:decodedToken.email }
	))
	.then(r=>{
		if(!r.affectedRows) { throw new Error('database error: could not sign up for newsletter'); }
		return {};
	})
	.then(()=>{
		return registerNewsletterEmail(decodedToken.email);
	});
	//TODO: log user in
}

function verifyNewsletterSubscriptionAndCreateAccount(params) {
	//TODO: This function could really, really stand to be tested.
	log.info(params, 'verify params');
	signedToken.decode(params.token).then(dump.bind(0,'decodedParams'));
	
	if(!params.token) { return {verified:false, reason:'noToken', _http_status:400}; }
	
	let decodedToken;
	
	return signedToken.decode(params.token)
	.catch(()=>({verified:false, reason:'badToken', _http_status:400}))
	.then(token => decodedToken = token)
	.then(()=>pswExec(`
		insert into accounts 
			(id,     creation_date, name,        email, email_verified)
		values 
			(:newId, :now,          'Anonymous', :email, true)
	`, {
		newId: newDatabaseId(),
		email: decodedToken.email,
		now: new Date(),
	} ) )
	.then(()=>registerNewsletterEmail(decodedToken.email))
	.catch(err=>{
		err.__report = err.code==='ER_DUP_ENTRY'?'email already registered':'database error';
		throw err;
	});
	//TODO: log user in
}







function recordCSPReport(params) {
	log.warn(params, 'csp report');
	return Promise.resolve({});
}