
/* eslint-env node */
//The CityEcho API server.
"use strict";

const conf = require('./data-server-config.js');
const stateData = require('./data-server-state.node.js');
const log = require('bunyan').createLogger(conf.bunyan); 
      log.level('debug'); 
      conf.moneris.credentials.logger = log.info.bind(log);
const url = require('url');
const http = require('http');
const srv = http.createServer(respondToHttpRequest);
const io = require('socket.io')(srv);
const Promise = require('bluebird'); Promise.config(conf.bluebird);
const sql = require('mysql2');
const sqlPool = require('mysql2/promise').createPool(conf.db.credentials);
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
const moneris = require('moneris').bind(0,conf.moneris.credentials);
const execFile = require('child_process').execFile;



const dump = (tag,dat)=>dat?
	(log.debug(tag,dat),dat):
	(dat=tag,log.debug(dat),dat);

const assertTruthy = (val,msg)=>{ if(val) return val; else throw new Error(msg||'falsey'); };


const convertToDatabaseDate = (obj, field) => 
	obj[field] = moment(new Date(assertTruthy(obj[field], `no date string input in ${field}`)))
		.format('YYYY-MM-DD');

const convertToDatabaseDateTime = (obj, field) => 
	obj[field] = moment(new Date(assertTruthy(obj[field], `no date string input in ${field}`)))
		.format('YYYY-MM-DD HH:mm:ss');


const newDatabaseId = (()=>{
	//Generate a random database ID of 20 characters. Don't use base64 because it requires two more non-alphanumeric characters.
	const dict = Object.freeze('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'.split(''));
	const dictLen = dict.length;

	const appendUint16AsChar = (str, uint16) => str.concat(dict[uint16 / 0x10000 * dictLen | 0]);
	const ID_LENGTH = 20;
	return () => Array.prototype.reduce.call(
		new Uint16Array(crypto.randomBytes(Uint16Array.BYTES_PER_ELEMENT * ID_LENGTH).buffer),
		appendUint16AsChar, '');
})();

const regexTest = Function.prototype.bind.bind(RegExp.prototype.test);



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
		if(err.code === 'PROTOCOL_CONNECTION_LOST' || err.code === 'ECONNRESET') { //Thrown by the database when the connection was lost.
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
		if(err.code === 'PROTOCOL_CONNECTION_LOST' || err.code === 'ECONNRESET') { //Thrown by the database when the connection was lost.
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

const ensureRowsAffected = r => {
	if(!r.affectedRows && !(r[0]||{}).affectedRows) { throw new Error('database error'); }
	return {}; //Return, successfully. An empty object is our API's 'all ok' response, because we can extend the object later if we need to.
};

const query = (query, params) => {
	conf.db.logQueries && log.info({query, params, type:'sql2/promise'}, `sql query`);
	
	return Promise.using(
		Promise.resolve(sqlPool.getConnection()).disposer(conn => conn.release()),
		conn => conn.query(query, params)
	);
};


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
	encodeMediumTerm: data => new Promise(resolve=>jwt.sign(
		data,
		conf.jwtSecret, 
		{ algorithm: 'HS256', expiresIn: '4 days' }, //Leave enough time from Friday for Monday to roll around.
		resolve
	)),
	encodeLongTerm: data => new Promise(resolve=>jwt.sign(
		data,
		conf.jwtSecret, 
		{ algorithm: 'HS256' },
		resolve
	)),
	login: data => new Promise(resolve=>jwt.sign( //Provide some asserts for id/role, since they're rather important.
		{ id: assertTruthy(data.id), role: assertTruthy(data.role) }, //Role can probably be one of 'user' or 'admin', with a few categories perhaps denoting whether the user has a verified email or something.
		conf.jwtSecret, 
		{ algorithm: 'HS256', expiresIn: '48 hours' }, //If this gets left somewhere unintentional, it won't remain volatile forever.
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
	if(point === undefined) { throw new Error('location point must be defined defined'); }
	if(point === null) { return point; }
	if(point && ((point.y || point.lat) < -90 || (point.y || point.lat) > 90 || (point.x || point.lng) < -180 || (point.x || point.lng) > 180)) {
		throw new Error('point lat or long out of bounds' + point ? ` (lat ${(point.y || point.lat)}° lng ${(point.x || point.lng)}°)` : ''); }
	return point;
}



function assert(statement, internalError, errorMessage) {
	if(!statement) {
		const err = new Error(internalError);
		err._report = errorMessage;
		throw err;
	}
	return statement;
}



let _qboObj;
function getQbo() {
	return _qboObj
	? Promise.resolve(_qboObj)
	: psrExec(`SELECT * FROM quickbooks_authentication`)
		.then(_auth=>new Promise((resolve, reject) => {
			const auth = _auth[0];
			if(!auth) { 
				log.fatal('No quickbooks_authentication db record found. Create on by authenticating on ~/qbo. See README.txt for details.');
				return reject(new Error('QuickBooks is not set up.'));
			}
			
			_qboObj = Promise.promisifyAll(new QuickBooks(
				auth.consumer_key,
				auth.consumer_secret,
				auth.oauth_token,
				auth.oauth_token_secret,
				auth.realm,
				conf.qbo.sandbox,
				conf.qbo.debugging ));
			
			resolve(_qboObj);
		}) );
}



//Set up the http interface for nginx.
srv.listen(conf.publicHttpPort);
log.info({url:`http://localhost:${conf.publicHttpPort}`, version:conf.version}, 'CityEcho API Started');

function respondToHttpRequest(req, res) {
	const requestStartTime = process.hrtime();
	const requestDuration = function () {
		const duration = process.hrtime(requestStartTime);
		return duration[0]*1000 + duration[1]/1e6;
	};
	
	const reqId = newDatabaseId();
		
	function shortResponse(cfg) {
		checkRequiredParamsExist(cfg, {status:true, data:'defined'});
		res.writeHead(cfg.status, {'Content-Type':'application/json'}),
		res.write(JSON.stringify(cfg.data)),
		res.end();
	}
		
	try {
		if(!haveDBReadConnection || !haveDBWriteConnection) { 
			log.error({read:haveDBReadConnection?'up':'down', write:haveDBWriteConnection?'up':'down'}, 'DB connection error');
			return shortResponse({status:500, data:{"reason": "database connection error"}});
		}
		
		//Should be set to null by nginx.
		if(req.domain !== null) {
			log.warn({reqId}, 'API accessor domain not null');
			return shortResponse({status:403, data:{"reason": "incorrect API accessor"}});
		}
		
		//Weak csrf check. Probably can be removed if causes troubles… or just skipped if undefined.
		if(req.headers.referer && !conf.accessorDomainWhitelist.find(regex=>regex.test(req.headers.referer))) {
			log.warn({reqId, referer:req.headers.referer}, `unknown API referrer ${req.headers.referer}`);
			return shortResponse({status:403, data:{"reason": "unknown referrer"}});
		}
		
		const parsedUrl = parseQueryUrl(req.url);
		if(req.method === 'OPTIONS') {
			const options = Object.keys(actions[parsedUrl.action]||{});
			options[0] && options.push('OPTIONS');
			return res.writeHead(200, {'Allow':options.join(', ')}), res.end();
		}
		if(!(parsedUrl.action in actions)) { 
			log.info({reqId, action:parsedUrl.action}, `unknown API action ${parsedUrl.action}`);
			return shortResponse({status:500, data:{"reason": "unknown action"}});
		}
		const actionData = actions[parsedUrl.action];
		
		if(!actionData[req.method]) {
			log.info({reqId, action:parsedUrl.action, method:req.method}, 'unsupported HTTP method for action');
			return shortResponse({status:405, data:{"reason": "unsupported HTTP method"}});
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
		
		let auth;		
		getAuthTokenData
		.then(getRequestBodyContent(req, parsedUrl.params))
		.then(_auth=>auth=_auth) //passed through getRequestBodyContent
		.then(()=>actionData[req.method].action(parsedUrl.params, auth)) //Note: params isn't filled from body if we bind() here.
		.then(data=>{
			if(data === undefined) { throw new Error('No data produced from API action. (Must be at least an empty map.)'); }
			
			if(data._authTokenCookie !== undefined) {
				res.writeHead(200, { 
					'Content-Type': 'application/json', 
					'Set-Cookie': `authToken=${data._authTokenCookie}; path=/; expires=Sat, 01-Jan-2100 00:00:00 PST; ${conf.developmentMode?'':'Secure;'} HttpOnly; SameSite=Strict`, //No 'secure' during development as it prevents the cookie from getting sent to http://localhost….
				});
			} else if(data._redirect) {
				res.writeHead(303, {
					'Location': data._redirect,
				});
			} else if(data._allowCors) {
				log.info({reqId}, 'allowing cors');
				res.writeHead(data._http_status||200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'});
			} else{
				res.writeHead(data._http_status||200, { 'Content-Type': 'application/json', });
			}
			
			//Do not send _'d properties, they're private - they're how the callback communicates 'out of band' data such as cookies or the http status code.
			for (let prop of Object.keys(data)) if (prop[0] === '_') {
				delete data[prop];
			}
			
			res.write(JSON.stringify(data));
			res.end();
			
			log.info({
				reqId, 
				elementCount: Object.keys(data).length, 
				method: req.method,
				url: req.url,
				durationMs: requestDuration(),
				userId: auth.id,
			}, 'response successful');
		})
		//This doesn't seem to be needed any more, it seems to be redundant with the catch block after.
		.catch(reason=>{
			if(reason.message === 'logged out') {
				log.info({reqId}, 'user action failed; logged out');
				shortResponse({status:reason._http_status||403, data:{message:reason.message}});
			} else {
				log.error({
					reqId, 
					action:parsedUrl.action, 
					err:reason, //see reason.stack for error stack?
					durationMs:requestDuration(),
				}, 'response promise failed'); 
				shortResponse({status:reason._http_status||500, data:{message:reason._report||''}});
			}
			return {};
		});
		
	} catch (err) {
		if(err.message === 'logged out') {
			log.info({reqId}, 'user action failed; logged out');
			shortResponse({status:err._http_status||403, data:{message:'logged out'}});
		} else {
			log.error({reqId, err, durationMs:requestDuration()}, 'response preparation failed');
			shortResponse({status:err._http_status||500, data:{message:err._report||''}});
		}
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


const assertObjShape = (typedef, paramsObj) => checkRequiredParamsExist(paramsObj, typedef);
function checkRequiredParamsExist(paramsObj, typedef) {
	if(typeof paramsObj !== 'object') { throw new Error('paramsObj must be an object'); }
	if(typeof typedef !== 'object') { throw new Error('typedef must be an object'); }
	
	let keysToCheck = Object.keys(typedef);
	keysToCheck.forEach((key)=>{
		const typeOfCheck = typedef[key];
		
		switch(true) {
			case typeOfCheck === 'defined': 
				if(!paramsObj[key] === undefined) { 
					throw new Error(`param ${key} is required`); }
				break;
			case typeOfCheck === 'str': 
			case typeOfCheck === 'string': 
				if(typeof paramsObj[key] !== 'string') { 
					throw new Error(`param ${key} is required to be a string`); }
				break;
			case typeOfCheck === 'strlen': 
				if(typeof paramsObj[key] !== 'string' || !paramsObj[key].length) { 
					throw new Error(`param ${key} is required to be a non-empty string`); }
				break;
			case typeOfCheck === 'id': 
				if(typeof paramsObj[key] !== 'string' || paramsObj[key].length !== 20 && paramsObj[key].length !== 18) { 
					throw new Error(`param ${key} is required to be a Cityecho ID`); }
				break;
			case typeOfCheck === 'num': 
			case typeOfCheck === 'number': 
				if(typeof paramsObj[key] !== 'number') { 
					throw new Error(`param ${key} is required to be a number`); }
				break;
			case typeOfCheck === 'obj': 
			case typeOfCheck === 'object': 
				if(typeof paramsObj[key] !== 'object') { 
					throw new Error(`param ${key} is required to be an object`); }
				break;
			case typeof(typeOfCheck) === 'function':
				if(!typedef[key](paramsObj[key])) { 
					throw new Error(`param ${key} is invalid`); }
				break;
			case typeOfCheck === true: 
				if(!paramsObj[key]) { 
					throw new Error(`param ${key} is required to be non-empty`); }
				break;
			case typeOfCheck === false: break; //Key is explicitly optional.
			default: 
				throw new Error(`unknown type value in typedef: ${key}:${typedef[key]}`);
		}
	});
	
	return paramsObj;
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
		POST: {authed:false, action:getLoginTokenFromEmail},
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
	
	inviteTenantToPayForProperty: {
		POST: {authed:true, action:inviteTenantToPayForProperty},
	},
	
	cspReport: {
		POST: {authed:false, action:recordCSPReport},
	},
	
	restart: {
		GET: {authed:true, action:canRestartApi},
		POST: {authed:true, action:restartApi},
	},
	
	
	//Admin-centric functions, list out data we've collected.
	rentopediaEmailSignups: {
		GET: {authed:true, action:recentRentopediaSignups},
	},
	newsletterEmailSignups: {
		GET: {authed:true, action:recentNewsletterSignups},
	},
	rentopediaPastSearches: {
		GET: {authed:true, action:getRentopediaPastSearches},
	},
	triggerEchopayBatch: {
		GET: {authed:true, action:getEchopayBatchInfo},
		POST: {authed:true, action:triggerEchopayBatch},
	},
	
	
	//Payment-related functions.
	savePaymentToken: {
		POST: {authed:true, action:savePaymentToken},
	},
	addEchopayPayment: {
		POST: {authed:true, action:addEchopayPayment},
	},
	verifyEchopayPayment: {
		POST: {authed:false, action:verifyEchopayPayment}, //acts as login link, as invitee may not have a password set up yet
	},
	paymentPartStatus: {
		GET: {authed:true, action:getPaymentPartStatus},
	},
	
	
	
	
	shouldReload: conf.developmentMode ? {
		POST: {authed:false, action:p=>(io.sockets.emit('dev-reload',p),true)},
	} : {},
});
if('toString' in actions) {
	throw new Error('Can\'t start server: The “actions” map contains some built-in properties, such as toString, which could probably be used to exfilterate data. Please make sure that window.actions has no prototype.');
}







//===============================//
//    SERVER CALLS BEGIN HERE    //
//===============================//

//These take params (taken from the URL and body), and return promises of data from the database. Register with window.actions.
//f(user-supplied-params, auth-token||{}) -> promise-of-data



function getOpenListings(params) { return psrExec(`
	SELECT 
		a.id, a.owner_account_id, a.listing_title, a.listing_description_summary, a.monthly_rent, a.monthly_rent_currency, a.location, a.type_of_rental, a.type_of_space, a.available_not_taken, a.for_sale, a.status_change_date, a.status_change_target, a.management_type, a.floor_number, a.unit_number, a.showing_times, a.unlisted,
		b.listing_description_full, b.square_feet, b.square_feet_breakdown, b.year_built, b.listing_condition, b.smart_home, b.green_building, b.near,
		c.address, c.city, c.province, c.postal_code,
		d.furnishings, d.laundry, d.parking_spots, d.parking_type, d.heating_type, d.cooling_type, d.kitchen_type, d.bedrooms, d.home_office, d.full_bathrooms, d.half_bathrooms, d.shared_bathroom, d.bathtub, d.dishwasher, d.fireplace, d.storage, d.gym, d.pool, d.hot_tub, d.yard, d.patio_or_balcony, d.wheelchair_accessible, d.other_amenities, 
		e.lease_length_months_min, e.lease_length_months_max, e.utility, e.included_in_rent, e.included_in_rent_other, e.security_deposit, e.security_deposit_currency, e.pet_deposit, e.pet_deposit_currency, e.move_in_fee, e.move_in_fee_currency, e.other_fees, e.other_fees_currency, e.other_fees_description, e.payment_echopay, e.payment_manual, e.payment_echopay_id, e.coapply, e.telecom_wifi, e.telecom_cable, e.special_discount,
		f.pets_allowed, f.smoking_allowed_inside, f.roommate_ok, f.sublease_ok, f.airbnb_ok, f.parties_ok, f.noise_level, f.seniors_only, 
		g.tenant_resume, g.id_copy, g.personal_references, g.credit_report, g.letter_of_employment, g.pay_stub, g.tenant_insurance,
		IF(a.available_not_taken, 'occupied', 'vacant') AS status,
		DATE_FORMAT(e.special_discount_expires, @@date_format) AS special_discount_expires, #Date format must match pikaday\`s format. Dates are being formatted as datetimes here.
		DATE_FORMAT(a.available_on, @@date_format) AS available_on,
		DATE_FORMAT(a.available_until, @@date_format) AS available_until,
		(	SELECT picture_id 
			FROM listing_pictures 
			WHERE listing_pictures.id = a.id 
			LIMIT 1
		) AS picture_id
	FROM
		listing_primary_info a,
		listing_desc b,
		listing_address c,
		listing_amenities d,
		listing_lease_terms e,
		listing_house_rules f,
		listing_application_documents g
	WHERE 
		IFNULL(a.available_not_taken, TRUE) = TRUE AND
		a.location IS NOT NULL AND
		b.id = a.id AND 
		c.id = a.id AND 
		d.id = a.id AND 
		e.id = a.id AND 
		f.id = a.id AND 
		g.id = a.id
	LIMIT 100;
`); 
}



//Select the basic info of all listings of an account.
function getListingsByAccount(params) { return psrExec(`
	SELECT id, owner_account_id, listing_title, listing_description_summary, monthly_rent, monthly_rent_currency, location, type_of_rental, for_sale, available_not_taken, unlisted,
	(	SELECT picture_id 
		FROM listing_pictures 
		WHERE listing_pictures.id = listing_primary_info.id 
		LIMIT 1
	) AS picture_id
	FROM listing_primary_info
	WHERE owner_account_id = :id;
`, params); 
}



function getListingById(params) { 
	return psrExec(`
		SELECT 
			a.owner_account_id, a.listing_title, a.listing_description_summary, a.monthly_rent, a.monthly_rent_currency, a.location, a.type_of_rental, a.type_of_space, a.available_not_taken, a.for_sale, a.status_change_date, a.status_change_target, a.management_type, a.floor_number, a.unit_number, a.showing_times, a.unlisted,
			b.listing_description_full, b.square_feet, b.square_feet_breakdown, b.year_built, b.listing_condition, b.smart_home, b.green_building, b.near,
			c.address, c.city, c.province, c.postal_code,
			d.furnishings, d.laundry, d.parking_spots, d.parking_type, d.heating_type, d.cooling_type, d.kitchen_type, d.bedrooms, d.home_office, d.full_bathrooms, d.half_bathrooms, d.shared_bathroom, d.bathtub, d.dishwasher, d.fireplace, d.storage, d.gym, d.pool, d.hot_tub, d.yard, d.patio_or_balcony, d.wheelchair_accessible, d.other_amenities, 
			e.lease_length_months_min, e.lease_length_months_max, e.utility, e.included_in_rent, e.included_in_rent_other, e.security_deposit, e.security_deposit_currency, e.pet_deposit, e.pet_deposit_currency, e.move_in_fee, e.move_in_fee_currency, e.other_fees, e.other_fees_currency, e.other_fees_description, e.payment_echopay, e.payment_manual, e.payment_echopay_id, e.coapply, e.telecom_wifi, e.telecom_cable, e.special_discount,
			f.pets_allowed, f.smoking_allowed_inside, f.roommate_ok, f.sublease_ok, f.airbnb_ok, f.parties_ok, f.noise_level, f.seniors_only, 
			g.tenant_resume, g.id_copy, g.personal_references, g.credit_report, g.letter_of_employment, g.pay_stub, g.tenant_insurance,
			IF(a.available_not_taken, 'occupied', 'vacant') AS status,
			DATE_FORMAT(e.special_discount_expires, @@date_format) AS special_discount_expires, #Date format must match pikaday\`s format. Dates are being formatted as datetimes here.
			DATE_FORMAT(a.available_on, @@date_format) AS available_on,
			DATE_FORMAT(a.available_until, @@date_format) AS available_until
		FROM
			listing_primary_info a,
			listing_desc b,
			listing_address c,
			listing_amenities d,
			listing_lease_terms e,
			listing_house_rules f,
			listing_application_documents g
		WHERE 
			a.id = :id AND 
			b.id = :id AND 
			c.id = :id AND 
			d.id = :id AND 
			e.id = :id AND 
			f.id = :id AND 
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
			UPDATE listing_primary_info
			SET location = ST_GeomFromText('POINT(${parseFloat(params.value.x)} ${parseFloat(params.value.y)})')
			WHERE id = :id AND owner_account_id = :owner_account_id;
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
			UPDATE ${tableName}
			SET ${fieldName} = :value
			WHERE id = :id AND owner_account_id = :owner_account_id;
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
		UPDATE 
			${tableName} listing_table
			INNER JOIN listing_primary_info
				ON listing_table.id = listing_primary_info.id
		SET
			listing_table.${field} = :value 
		WHERE
			listing_table.id = :id #Only the authed user can only edit their own stuff.
			AND listing_primary_info.owner_account_id = :owner_account_id;
	`, {
		id: params.id,
		owner_account_id: auth.id||'',
		value: params.value,
	})
	.then((r)=>({success:!!r.affectedRows}));
}

function createListing(params, auth) {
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
		INSERT INTO listing_primary_info
			(id,     owner_account_id, creation_date, listing_title,  monthly_rent,  type_of_rental,  
			location)
		VALUES
			(:newId, :ownerId,         :now,          :listing_title, :monthly_rent, :type_of_rental, 
			ST_GeomFromText('POINT(${parseFloat(params.location.x)} ${parseFloat(params.location.y)})') );
	`, params)
	.then(r=>initialRowsCreated = assertTruthy(r.affectedRows))
	.then(()=>Promise.all([
		pswExec(`
			INSERT INTO listing_application_documents (id) VALUES (:newId);
		`, params),
		pswExec(`
			INSERT INTO listing_house_rules (id) VALUES (:newId);
		`, params),
		pswExec(`
			INSERT INTO listing_lease_terms (id) VALUES (:newId);
		`, params),
		pswExec(`
			INSERT INTO listing_amenities (id) VALUES (:newId);
		`, params),
		pswExec(`
			INSERT INTO listing_address 
				(id,     address,  city,  province,  postal_code) 
			VALUES 
				(:newId, :address, :city, :province, :postal_code);
		`, params),
		pswExec(`
			INSERT INTO listing_desc (id) VALUES (:newId);
		`, params),
		addPropertyPicture({id:params.newId, image:params.image}, auth),
	]) )
	.then(res => {
		if(!res || !initialRowsCreated) { throw new Error('Could not create property.'); }
	})
	.then(()=>({ id:params.newId, _http_status:201 }));
}

let _scraperKey; scrypt.kdf(conf.scraperKey, conf.scrypt.paramsObj).then(k=>_scraperKey=k);
function create3rdPartyListing(params) {
	return scrypt.verifyKdf(_scraperKey, params.key)
	.then(matches=>{
		if(!matches) { throw new Error('unauthed 3rd party listing'); }
		checkRequiredParamsExist(params, { '3rd_party_source':true, 'monthly_rent':true });
		
		params.third_party_source = params['3rd_party_source']; //can't sub in starting with a numeral
		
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
		params.half_bathrooms = params.half_bathrooms || null;
		params.shared_bathroom = params.shared_bathroom || null;
		//call .format('YYYY-MM-DD HH:mm:ss')?
		params.available_on = params.available_on ? moment(params.available_on) : null;
		params.available_until = params.available_until ? moment(params.available_until) : params.available_on ? moment(params.available_on).add(1, 'week') : null;
		params.pictures = params.pictures ? JSON.stringify(params.pictures) : '[]';
		
		params.furnishings = params.furnishings || null;
		params.laundry = params.laundry || null;
		
		params.parking_type = params.parking_type || null;
		params.parking_spots = params.parking_spots || null;
		
		//generated parameters
		params.newId = newDatabaseId();
		params.ownerId = null;
		params.now = new Date();
		
		
		
		var initialRowsCreated = false;
		return psrExec(`
			SELECT 
				id 
			FROM 
				listing_primary_info 
			WHERE 
				listing_title = :listing_title 
				${!params.location ? `` : `AND location <=> ST_GeomFromText('POINT(${parseFloat(params.location.x)} ${parseFloat(params.location.y)})')`} 
				AND creation_date > CURRENT_DATE() - INTERVAL 1 MONTH
			LIMIT 1;
		`, params)
		.then(existing => {
			if(existing.length) {
				params.id = existing[0].id;
				log.info({ id:existing[0].id }, 'updating 3rd party listing');
				return Promise.all([
					pswExec(`
						UPDATE listing_primary_info
						SET 
							listing_title = COALESCE(listing_title, :listing_title),
							monthly_rent = COALESCE(monthly_rent, :monthly_rent),
							type_of_rental = COALESCE(type_of_rental, :type_of_rental),
							listing_description_summary = COALESCE(listing_description_summary, :listing_description_summary),
							available_on = COALESCE(available_on, :available_on),
							available_until = COALESCE(available_until, :available_until),
							pictures = COALESCE(pictures, :pictures)
							${!params.location ? `` : `, location = ST_GeomFromText('POINT(${parseFloat(params.location.x)} ${parseFloat(params.location.y)})')`}
						WHERE id = :id;
					`, params),
					pswExec(`
						UPDATE listing_house_rules
						SET 
							pets_allowed = COALESCE(pets_allowed, :pets_allowed),
							smoking_allowed_inside = COALESCE(smoking_allowed_inside, :smoking_allowed_inside)
						WHERE id = :id;
					`, params),
					pswExec(`
						UPDATE listing_amenities
						SET 
							furnishings = COALESCE(furnishings, :furnishings),
							laundry = COALESCE(laundry, :laundry),
							bedrooms = COALESCE(bedrooms, :bedrooms),
							wheelchair_accessible = COALESCE(wheelchair_accessible, :wheelchair_accessible),
							full_bathrooms = COALESCE(full_bathrooms, :full_bathrooms),
							half_bathrooms = COALESCE(half_bathrooms, :half_bathrooms),
							shared_bathroom = COALESCE(shared_bathroom, :shared_bathroom),
							parking_spots = COALESCE(parking_spots, :parking_spots),
							parking_type = COALESCE(parking_type, :parking_type)
						WHERE id = :id;
					`, params),
					pswExec(`
						UPDATE listing_address
						SET 
							address = COALESCE(address, :address),
							city = COALESCE(city, :city),
							province = COALESCE(province, :province),
							postal_code = COALESCE(postal_code, :postal_code)
						WHERE id = :id;
					`, params),
					pswExec(`
						UPDATE listing_desc
						SET 
							square_feet = COALESCE(square_feet, :square_feet),
							listing_description_full = COALESCE(listing_description_full, :listing_description_full)
						WHERE id = :id;
					`, params),
				])
				.then(()=>({ _allowCors:true, id:params.id, exists:true }) );
			} else {
				log.info('creating 3rd party listing');
				return pswExec(`
					INSERT INTO listing_primary_info
						(id,     owner_account_id, 3rd_party_source,    creation_date, listing_title,  monthly_rent,  type_of_rental,  listing_description_summary,  available_on,  available_until, pictures, available_not_taken
						${!params.location ? `` : `, location`} )
					VALUES
						(:newId, :ownerId,         :third_party_source, :now,          :listing_title, :monthly_rent, :type_of_rental, :listing_description_summary, :available_on, :available_until, :pictures, true
						${!params.location ? `` : `, ST_GeomFromText('point(${parseFloat(params.location.x)} ${parseFloat(params.location.y)})')`} );
				`, params)
				.then(r=>initialRowsCreated = assertTruthy(r.affectedRows))
				.then(()=>Promise.all([
					pswExec(`
						INSERT INTO listing_application_documents (id) VALUES (:newId);
					`, params),
					pswExec(`
						INSERT INTO listing_house_rules 
							(id, pets_allowed, smoking_allowed_inside) 
						VALUES 
							(:newId, :pets_allowed, :smoking_allowed_inside);
					`, params),
					pswExec(`
						INSERT INTO listing_lease_terms (id) VALUES (:newId);
					`, params),
					pswExec(`
						INSERT INTO listing_amenities 
							(id,     furnishings,  laundry,  bedrooms,  wheelchair_accessible,  full_bathrooms) 
						VALUES 
							(:newId, :furnishings, :laundry, :bedrooms, :wheelchair_accessible, :full_bathrooms);
					`, params),
					pswExec(`
						INSERT INTO listing_address 
							(id,     address,  city,  province,  postal_code) 
						VALUES 
							(:newId, :address, :city, :province, :postal_code);
					`, params),
					pswExec(`
						INSERT INTO listing_desc 
							(id, square_feet, listing_description_full) 
						VALUES 
							(:newId, :square_feet, :listing_description_full);
					`, params),
				]) )
				.then(res => {
					if(!res || !initialRowsCreated) { throw new Error('Could not create property.'); }
					return { _allowCors:true, id:params.newId, exists:false };
				});
			}
		});
	})
	.catch(reason => {
		log.error(reason, 'failed adding 3rd party listing');
		return { _allowCors:true, _http_status:500, reason };
	});
}


function getLoginTokenFromEmail(params) {
	checkRequiredParamsExist(params, {'email':true, 'password':true});
	params.email = params.email.toLowerCase(); //Emails are suppose to be case-sensitive, but in practise they're not.

	return query(
		`SELECT id, email, password, name FROM accounts WHERE email=:email;`,
		params )
	.spread(accounts => {
		const account = accounts[0];
		
		if(!account) {
			return new Promise(resolve => setTimeout( //Timing should be roughly the same as with scrypt.verifyKdf for feel.
				() => resolve({ success:false }), 
				conf.scrypt.executionTime
			) ); 
		}
		
		if(!account.password) {
			log.info('this account has no password and must use an email link'); //TODO: Should we send out an email link here? Only if they've got no password?
			return new Promise(resolve => setTimeout(
				() => resolve({ success:false }),
				conf.scrypt.executionTime
			) ); 
		}
		
		return scrypt.verifyKdf(account.password, params.password)
		.then(correctPassword => correctPassword
			? getLoginToken(account)
			: { success:false } );
	})
	.then(resp => {
		log.info({ email:params.email, success:resp.success }, 'user logged in');
		return resp;
	});
}

function getLoginToken(params) {
	assertObjShape({
		id: 'id',
		email: 'strlen',
		name: 'strlen',
	}, params); //params is an account
	params.role = params.role || 'user';
	
	return signedToken.login({id:params.id, role:'user'})
	.then(cred => ({
		action: 'login',
		success: true,
		_authTokenCookie: cred,
		id: params.id,
		email: params.email,
		name: params.name,
	}));
}

function getLogoutToken() {
	return Promise.resolve({ _authTokenCookie: '', success: true });
}

//TODO: Add in createLogin here. Don't forget to check if the user already exists, and, if they do, log them in to that account instead. Also, email verification.
function createAccount(params) {
	checkRequiredParamsExist(params, {'email':true, 'password':true});
	params.email = params.email.normalize().toLowerCase();
	
	return psrExec(
		`SELECT id, email, password, name FROM accounts WHERE email=:email;`,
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
					INSERT INTO accounts 
						(id,     creation_date, name,        email,  password)
					VALUES 
						(:newId, :now,          'Anonymous', :email, :password)
				`, {
					newId: newDatabaseId(),
					email: params.email,
					password: hashedPass,
					now: new Date(),
				} ) )
			.then(()=>getLoginTokenFromEmail(params))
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
	return psrExec(`SELECT picture_id AS id FROM listing_pictures WHERE id = :id;`, params);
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
		SELECT owner_account_id FROM listing_primary_info WHERE id=:id;
	`, { id:params.id })
	.then(id=>new Promise((resolve, reject) => 
		id[0].owner_account_id === auth.id ? 
			resolve() : 
			reject(new Error('not owner of target property')) 
	))
	.then(()=>pswExec(`
		INSERT INTO listing_pictures (id, picture_id) VALUES (:id, :picture_id);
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
		DELETE FROM listing_pictures 
			USING listing_pictures INNER JOIN listing_primary_info 
				ON listing_pictures.id = listing_primary_info.id
		WHERE
			listing_pictures.picture_id = :picture_id
			AND listing_primary_info.owner_account_id = :owner_account_id;
	`, {
		owner_account_id: auth.id||null,
		picture_id: params.id||null,
	})
	.then((r)=>({success:!!r.affectedRows}));
}



function getPropertySearch(params, auth) {
	return psrExec(`
		SELECT 
			id, owner_account_id, name, start_date, end_date, bedrooms, full_bathrooms, half_bathrooms, space_house, space_apartment, space_townhouse, min_monthly_rent, min_monthly_rent_currency, max_monthly_rent, max_monthly_rent_currency, bldg_apartment, bldg_townhouse, bldg_house, unfurnished, partly_furnished, fully_furnished, near, parking_spots, parking_type, laundry, dishwasher, yard, kitchen, fireplace, gym, pool, hot_tub, patio_or_balcony, pets_allowed, home_office, roommate_ok, wheelchair_accessible, telecom_wifi, airbnb_ok, parties_ok, smart_home, green_building, professional_manager, professional_caretaker, seniors_only, lease_length_months, payment_mode, self_managed_utilities, all_inclusive_rent, split_rent_payment, special_discount, rent_includes_wifi, rent_includes_hot_water, rent_includes_heating, rent_includes_gas, rent_includes_electricity
		FROM 
			property_searches 
		WHERE 
			id = :id;
	`, params)
	.then(r=>r[0]||{});
}

function getMyPropertySearches(params, auth) {
	return psrExec(`
		SELECT 
			id, owner_account_id, name, start_date, end_date, bedrooms, full_bathrooms, half_bathrooms, space_house, space_apartment, space_townhouse, min_monthly_rent, min_monthly_rent_currency, max_monthly_rent, max_monthly_rent_currency, bldg_apartment, bldg_townhouse, bldg_house, unfurnished, partly_furnished, fully_furnished, near, parking_spots, parking_type, laundry, dishwasher, yard, kitchen, fireplace, gym, pool, hot_tub, patio_or_balcony, pets_allowed, home_office, roommate_ok, wheelchair_accessible, telecom_wifi, airbnb_ok, parties_ok, smart_home, green_building, professional_manager, professional_caretaker, seniors_only, lease_length_months, payment_mode, self_managed_utilities, all_inclusive_rent, split_rent_payment, special_discount, rent_includes_wifi, rent_includes_hot_water, rent_includes_heating, rent_includes_gas, rent_includes_electricity
		FROM 
			property_searches 
		WHERE 
			owner_account_id = :id;
	`, auth);
}

function createPropertySearch(params, auth) {
	const newId = newDatabaseId();
	return pswExec(`
		INSERT INTO property_searches 
			(id,     owner_account_id, creation_date, name, start_date)
		VALUES 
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
		DELETE FROM property_searches
		WHERE
			id = :id
			AND owner_account_id = :owner_account_id;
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
			log.warn(`Dev mode on, not sending email as follows:\nAddress: ${destinationAddress}\nSubject: ${header}\n\nBody: ${mailGenerator.generatePlaintext(messageConfig)}`);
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
		`SELECT email FROM accounts WHERE id = :id;`,
		auth
	).then(res => signedToken.encodeShortTerm({ 
			email: assertTruthy(res[0].email), 
			id: auth.id,
			callback: 'verifyEmail',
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
		UPDATE accounts 
		SET email_verified = true 
		WHERE id = :id AND EMAIL = :email; #Ensure email hasn't changed in the duration the token was issued for.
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
				INSERT INTO quickbooks_authentication 
					( consumer_key,  consumer_secret,  oauth_token,  oauth_token_secret,  realm)
				VALUES 
					(:consumer_key, :consumer_secret, :oauth_token, :oauth_token_secret, :realm)
			`, {
				consumer_key: conf.qbo.consumerKey,
				consumer_secret: conf.qbo.consumerSecret,
				oauth_token: accessToken.oauth_token,
				oauth_token_secret: accessToken.oauth_token_secret,
				realm: params.realmId,
			}))
			.then(() => log.info('updated qbo credentials'))
			.catch(e => log.fatal(new Error(e), 'Failed to update qbo credentials, may have deleted existing credentials. Rent payments will stop happening now!'))
			.then(() => {
				//test out account access
				return getQbo().then(qbo => qbo.findAccounts(function(err, accounts) {
					if(accounts.QueryResponse) {
						accounts.QueryResponse.Account.forEach(function(account) {
							log.info(account.Name);
						});
						resolve(accounts.QueryResponse.Account);
					} else {
						resolve({err, accounts});
					}
				}));
			});
		});
	}) );
}

function qboTest() {
	return psrExec(`SELECT * FROM quickbooks_authentication`)
	.then(auth_=>new Promise((resolve, reject) => {
		//test out account access
		return getQbo().then(qbo => qbo.findAccounts(function(err, accounts) {
			if(accounts.QueryResponse) {
				accounts.QueryResponse.Account.forEach(function(account) {
					log.info(account.Name);
				});
				resolve(accounts.QueryResponse.Account);
			} else {
				resolve({err, accounts});
			}
		}));
	}));
}



function getAreaRent(params) {
	log.info(params, 'getAreaRent');
	
	const around = assertLatLong(JSON.parse(params.around));
	return psrExec(`
		SELECT 
			a.monthly_rent, a.location,
			b.furnishings, b.bedrooms, b.full_bathrooms, b.half_bathrooms,
			c.listing_condition,
			ST_Distance_Sphere(a.location_indexed, ST_GeomFromText('POINT(${parseFloat(around.x)} ${parseFloat(around.y)})')) AS distance,
			LEFT(a.id, 10) AS disambiguator 
		FROM 
			listing_primary_info a,
			listing_amenities b,
			listing_desc c
		WHERE 
			a.location is not null AND
			a.monthly_rent is not null AND
			a.monthly_rent >= 300.00 AND
			a.monthly_rent <= 30000.00 AND
			2500 >= ST_Distance_Sphere(a.location_indexed, ST_GeomFromText('POINT(${parseFloat(around.x)} ${parseFloat(around.y)})')) AND #measured in meters
			b.id = a.id AND
			c.id = a.id
		ORDER BY distance 
		LIMIT 500;
	`).then(r=>r.filter((listing, index, listings)=>
		!listings.slice(index+1).find(other_listing=>
			other_listing.location.x===listing.location.x && other_listing.location.y===listing.location.y )
	));
}



//This function saves the rentopedia search criteria a user has entered, as the user enters it. This is deduplicated with a random user-generated sessionStorage-backed ID.
function saveSearchCriteriaForRentopedia(params) {
	log.info(params, 'saveSearchCriteriaForRentopedia');
	checkRequiredParamsExist(params, {
		user_id:true,
		email:'defined', address:'defined', location:'defined', rent:'defined', bedrooms:'defined', full_bathrooms:'defined', half_bathrooms:'defined', furnishings:'defined', targeted_at:'defined',
	});
    
	const location = params.location || null;
	assertLatLong(location);
	
	//Update this to reflect the optional location; store it as a ST_GeomFromText if it exists or null otherwise.
	return psrExec(`
		SELECT 
			user_id, email
		FROM 
			rent_o_pedia_last_searches
		WHERE 
			user_id = :user_id 
			OR email = :email
		ORDER BY email desc, user_id #desc to bring null emails to the bottom if user_id is matched, since we sample from the top and want matching emails
		LIMIT 5
	`, params)
	.then(resp=>{
		if(!resp.length) {
			return pswExec(`
				INSERT INTO rent_o_pedia_last_searches
					(user_id,  email,  rent,  address,  bedrooms,  full_bathrooms,  half_bathrooms,  furnishings,  targeted_at
					${!location ? `` : `, location`} )
				VALUES
					(:user_id, :email, :rent, :address, :bedrooms, :full_bathrooms, :half_bathrooms, :furnishings, :targeted_at
					${!location ? `` : `, ST_GeomFromText('POINT(${parseFloat(location.lng)} ${parseFloat(location.lat)})')`} );
			`, params);
		} else {
			return pswExec(`
				UPDATE rent_o_pedia_last_searches
				SET 
					user_id = COALESCE(:user_id, user_id),
					email = COALESCE(:email, email),
					rent = COALESCE(:rent, rent),
					address = COALESCE(:address, address),
					bedrooms = COALESCE(:bedrooms, bedrooms),
					full_bathrooms = COALESCE(:full_bathrooms, full_bathrooms),
					half_bathrooms = COALESCE(:half_bathrooms, half_bathrooms),
					furnishings = COALESCE(:furnishings, furnishings),
					targeted_at = COALESCE(:targeted_at, targeted_at)
					${!params.location ? `` : `, location = ST_GeomFromText('POINT(${parseFloat(location.lng)} ${parseFloat(location.lat)})')`}
				WHERE user_id = :user_id;
			`, params);
		}
	})
	.then(r=>{
		if(!r.affectedRows) { return {}; }
		
		if(params.location) {
			params.location.x = params.location.lng;
			params.location.y = params.location.lat;
		}
		io.sockets.to('/admin/rentopedia-events')
			.emit('rentopediaSearch', params);
		
		return {};
	});
}

function getRentopediaPastSearches(_, auth) {
	const authed = 1+conf.adminIds.indexOf(auth.id);
	assert(authed, 'authenticationError', 'You are not an admin.');
	return psrExec(`SELECT * FROM rent_o_pedia_last_searches`);
}



function getUserFromEmail(email) {
	return pswExec(`SELECT * FROM accounts WHERE email = :email;`, {email})
	.then(r=>r[0]);
}

function registerAccountForRentopediaEmails(searchParameters) {
	checkRequiredParamsExist(searchParameters, {
		user_id:true, email:true,
		address:'defined', location:'defined', rent:'defined', bedrooms:'defined', full_bathrooms:'defined', half_bathrooms:'defined', furnishings:'defined', targeted_at:'defined',
	});
	const location = searchParameters.location || null;
	assertLatLong(location);
	
	return pswExec(`
		INSERT INTO rent_o_pedia_emails
			(user_id,  email,  rent,  address,  bedrooms,  full_bathrooms,  half_bathrooms,  furnishings,  targeted_at
			${!location ? `` : `, location`} )
		VALUES
			(:user_id, :email, :rent, :address, :bedrooms, :full_bathrooms, :half_bathrooms, :furnishings, :targeted_at
			${!location ? `` : `, ST_GeomFromText('POINT(${parseFloat(location.lng)} ${parseFloat(location.lat)})')`} );
	`, searchParameters)
	.then(r=>{
		if(!r.affectedRows) { throw new Error('database error: could not sign up for search'); }
		
		if(searchParameters.location) {
			searchParameters.location.x = searchParameters.location.lng;
			searchParameters.location.y = searchParameters.location.lat;
		}
		io.sockets.to('/admin/rentopedia-events')
			.emit('rentopediaEmailSignup', searchParameters);
		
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
			greeting: `Hi`,
			name: `friend`,
			//title: ` `,
			intro: `This email was recently used with our Rentopedia tool at Cityecho.ca. To verify that this is really you, please click the button:`,
			action: {
				//instructions: ` `,
				button: {
					color: 'green',
					text: 'Confirm Subscription',
					link: `${conf.domain}/confirm-email-address?token=${encodeURIComponent(token)}`,
				},
			},
			outro: `If you didn't request this email, you can just ignore it.`,
			signature: `Cheers`,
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
		UPDATE accounts 
		SET email_verified = TRUE 
		WHERE id = :id AND email = :email; #Ensure email hasn't changed in the duration the token was issued for.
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
	
	if(!params.token) { return {verified:false, reason:'noToken', _http_status:400}; }
	
	signedToken.decode(params.token).then(dump.bind(0,'decodedParams'));
	
	let decodedToken;
	
	return signedToken.decode(params.token)
	.catch(()=>({verified:false, reason:'badToken', _http_status:400}))
	.then(token => decodedToken = token)
	.then(()=>pswExec(`
		INSERT INTO accounts 
			(id,     creation_date, name,        email, email_verified)
		VALUES 
			(:newId, :now,          'Anonymous', :email, TRUE)
	`, {
		newId: decodedToken.searchParameters.user_id = newDatabaseId(),
		email: decodedToken.searchParameters.email,
		now: new Date(),
	} ) )
	.then(()=>registerAccountForRentopediaEmails(decodedToken.searchParameters))
	.catch(err=>{
		err._report = err.code==='ER_DUP_ENTRY'?'email already registered':'database error';
		throw err;
	});
	//TODO: log user in
}

function recentRentopediaSignups(_, auth) {
	const authed = 1+conf.adminIds.indexOf(auth.id);
	assert(authed, 'authenticationError', 'You are not an admin.');
	return psrExec(`SELECT * FROM rent_o_pedia_emails`);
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
	return pswExec(`INSERT INTO newsletter_emails (email) VALUES (:email)`, {email})
	//TODO: Send verification email.
	.catch(error=>{
		error._report = 'database error';
		throw error;
	})
	.then(r=>{
		if(!r.affectedRows) { 
			throw new Error('newsletter registration failed'); }
		io.sockets.to('/admin/rentopedia-events')
			.emit('newsletterEmailSignup', { email, creation_date:new Date() });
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
			greeting: `Hi`,
			name: `friend`,
			//title: ` `,
			intro: `This email was recently used with our newsletter at Cityecho.ca. To verify that this is really you, please click the button:`,
			action: {
				//instructions: ` `,
				button: {
					color: 'green',
					text: `Confirm Subscription`,
					link: `${conf.domain}/confirm-email-address?token=${encodeURIComponent(token)}`,
				},
			},
			outro: `If you didn't request this email, you can just ignore it.`,
			signature: `Cheers`,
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
		`UPDATE accounts SET email_verified = TRUE WHERE email = :email;`,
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
		INSERT INTO accounts 
			(id,     creation_date, name,        email, email_verified)
		VALUES 
			(:newId, :now,          'Anonymous', :email, true)
	`, {
		newId: newDatabaseId(),
		email: decodedToken.email,
		now: new Date(),
	} ) )
	.then(()=>registerNewsletterEmail(decodedToken.email))
	.catch(err=>{
		err._report = err.code==='ER_DUP_ENTRY'?'email already registered':'database error';
		throw err;
	});
	//TODO: log user in
}

function recentNewsletterSignups(_, auth) {
	const authed = 1+conf.adminIds.indexOf(auth.id);
	assert(authed, 'authenticationError', 'You are not an admin.');
	return psrExec(`SELECT * FROM newsletter_emails`);
}



function inviteTenantToPayForProperty(params, auth) {
	checkRequiredParamsExist(params, {
		propertyId:'str', tenantEmail:regexTest(/^[^@]+@[^\.]+\..+$/),
	});
	
	return Promise.all([
		psrExec(`
			SELECT id, email, email_verified, name, legal_name, qbo_vendor_id
			FROM accounts
			WHERE id = :id
		`, auth),
		psrExec(`
			SELECT id, listing_title, qbo_customer_id
			FROM listing_primary_info
			WHERE id = :propertyId AND owner_account_id = :ownerId
		`, {
			propertyId: params.propertyId,
			ownerId: auth.id,
		})
	]).spread((userRow, propRow) => {
		assert(userRow[0], 'invalid user or property', 'invalid user or property');
		assert(userRow[0].email, 'no email', "Sorry, we don't have an email on file for you. We need yours so we know where to send the receipts.");
		assert(userRow[0].email_verified, 'email unverified', `You have not verified your email yet. We've sent a message with a button on it to your email address, ${userRow[0].email}.`);
		
		return Promise.resolve()
		.then(userRow[0].qbo_vendor_id ? ()=>{} : () => {
			const action = stateData.startAction();
			return action.step.account.registerVendorWithQBO(userRow[0])
			.catch(action.revert);
		})
		.then(propRow[0].qbo_customer_id ? ()=>{} : () => {
			const action = stateData.startAction();
			return action.step.echopay.registerPropertyWithQBO(propRow[0])
			.catch(action.revert);
		})
		.then(()=>query({
			
		}, params))
		.then(token => sendEmail(params.landlordEmail, "Echopay: Set up rent payment.", {
			body: {
				greeting: `Hello`,
				name: "tenant",
				//title: ` `,
				intro: `You've been invited to set up an online rent payment for ${propRow.listing_title}.`,
				action: {
					//instructions: ` `,
					button: {
						color: 'green',
						text: `Set Up Payment`,
						link: `${conf.domain}/echopay?property=${propRow.id}`,
					},
				},
				outro: `If you didn't request this email, you can just ignore it.`,
				signature: `Cheers`,
			},
		}));
	});
}





//Test:
//Credit Card Credentials: Use 4761739012345603 1234 123 or another card from https://developer.moneris.com/en/More/Testing/E-Fraud%20Simulator
//Users:
//  - Setup:
//		- Create info+test18r@cityecho.ca and info+test18l@cityecho.ca. These are our renter and landlord, respectively.
//		- Confirm their email addresses. (Copy the email links from the server logs.)
//		- test1l: Create a property and invite info+test1r@cityecho.ca. (Start here if reapplying patch 19.)
//		- test1r: Open the email link.
//		- test1r: Create a new payment in echopay. Click 'confirm'. http://localhost:8002/echopay#confirmation
//			- If you are reapplying patch 19, you may skip entering your CC details. Make sure the prepopulated cc id matches the one in the db.
//		- test1l: Open the email link.
//	- Teardown:
//		- Delete database rows if needed. (the users, any drafts, etc.)
//		- Delete info+test1l@cityecho.ca from QBO. (Start here if reapplying patch 19.)
//			- Go to https://developer.intuit.com/v2/ui#/sandbox. Log in.
//			- Go to company "Cityecho Canada".
//			- Make inactive any created vendors. Two active vendors can't share the same name.
//			- Same for any created customers.
//			- Wait about a minutes for these changes to take effect.
/*	- Deletion Scripts: (increment conf.devPrefix so external refs don't duplicate)
		DELETE FROM draft_changes;
		DELETE FROM draft_verifiers;
		DELETE FROM drafts;
		DELETE FROM payment_parts;
		DELETE FROM payment_methods;
		DELETE FROM deposit_direct;
		DELETE FROM deposit_chequing;
		DELETE FROM payments;
		UPDATE accounts SET preferred_deposit_method_id = null, preferred_payment_method_id = null, qbo_vendor_id = null;
		UPDATE listing_primary_info SET qbo_customer_id = null;
*/
function savePaymentToken(params, auth) {
	checkRequiredParamsExist(params, {
		temporaryToken: 'str', email: 'str',
	});
	
	log.info('temporary token', params.temporaryToken);
	log.info('moneris credentials', conf.moneris.credentials);
	
	if(!/^ot-.{25}$/.test(params.temporaryToken)) { throw new Error('invalid moneris payment temporary token'); }
	
	const paymentMethodId = newDatabaseId();
	
	// res_add_token documentation: https://developer.moneris.com/Documentation/NA/E-Commerce%20Solutions/API/Vault?lang=php#vualtaddtoken
	// This request conforms to section 4 of https://github.com/Moneris/eCommerce-Canada-DTDforXML/blob/master/Vault/eSELECTplus_RES_XML_DTD_Field_Definition.pdf
	return moneris({
		type: 'res_add_token',
		data_key: params.temporaryToken,
		cust_id: auth.id,
		email: params.email,
		crypt_type: '7',
	}).then(r => {
		log.info('moneris RAT response', r);
		
		const responseMessages = r.ResponseCode.map(code=>(conf.moneris.financialResponseCodes[code]||{}).description||'');
		log.info('bank response codes', responseMessages);
		
		log.info('resolve data', r.ResolveData);
		
		if(!(1+r.ResSuccess.indexOf('true'))) { 
			const err = new Error('payment not successful');
			err._report = [].concat(r.message, responseMessages);
			err._http_status = 400;
			throw err;
		}
		
		if(1+r.PaymentType.indexOf('null')) {
			throw new Error('payment type not credit card');
		}
		
		
		return query(`
			INSERT INTO payment_methods 
				(payment_method_id, account_id, moneris_vault_token, email,  masked_pan,  expdate)
			VALUES 
				(:newId,            :userId, :token,              :email, :masked_pan, :expdate)
		`, {
			newId: paymentMethodId,
			userId: auth.id,
			token: r.DataKey[0],
			email: params.email,
			masked_pan: r.ResolveData[0].masked_pan[0],
			expdate: moment(r.ResolveData[0].expdate[0], 'YYMM').format('YYYY-MM-DD'), //Or .format("YYYY-MM-DD HH:mm:ss") for full DATETIME.
		} )
		.then(ensureRowsAffected)
		.then(()=>query(`
			UPDATE accounts 
			SET preferred_payment_method_id = :paymentMethodId
			WHERE id = :userId;
		`, {
			userId: auth.id,
			paymentMethodId,
		} ));
	}).then(()=>({ preferred_payment_method_id:paymentMethodId }));
}



function addEchopayPayment(params, auth) {
	//assume landlord exists and is email-verified and is set up in qbo (which can be done by inviting someone from the properties page)
	checkRequiredParamsExist(params, {
		rent: 'number',
		dueOn: true,
		frequency: true,
		email: true,
		name: true,
		landlordName: true,
		landlordEmail: true,
		chequeDestAddress: true,
		chequeDestSuite: 'defined',
		chequeDestCity: true,
		chequeDestProvince: true,
		chequeDestPostalCode: true,
		chequeSrcAddress: true,
		chequeSrcSuite: 'defined',
		chequeSrcCity: true,
		chequeSrcProvince: true,
		chequeSrcPostalCode: true,
		preferredPaymentMethodId: true,
	});
	
	convertToDatabaseDateTime(params, 'dueOn');
	
	const action = stateData.startAction();
	
	return action.step.account.getOrCreateByEmail({ 
		email: params.landlordEmail,
		legal_name: params.landlordName,
	})
	.then(landlord =>
		action.step.draft.createRentPayment({
			tenantId: auth.id,
			landlordId: landlord.id,
			paymentDetails: params,
		})
		.then(draft => Promise.all([
			action.step.draft.markOkayedBy({
				draft_id: draft.draft_id,
				user_id: landlord.id,
			}),
			signedToken.encodeMediumTerm({ 
				email: params.landlordEmail,
				callback: 'verifyEchopayPayment',
				draft_id: draft.draft_id,
			}),
		]))
	)
	.spread((_, token) => sendEmail(params.landlordEmail, 'Echopay: Acknowledge a Rent Payment', {
		body: {
			greeting: `Hi`,
			name: params.landlordName,
			//title: ` `,
			intro: `Please confirm you are expecting a rent payment of ${+params.rent}, mailed to you at ${params.chequeDestAddress}.`,
			action: {
				//instructions: ` `,
				button: {
					color: 'green',
					text: `Confirm Payment`,
					link: `${conf.domain}/confirm-echopay-payment?token=${encodeURIComponent(token)}`,
				},
			},
			outro: `If you didn't request this email, you can just ignore it.`,
			signature: `Cheers`,
		},
	}))
	.catch(action.revert);
}

function verifyEchopayPayment(params) {
	//This function marks the landlord's email as verified, since it should be only accessible through the link we email to them.
	
	log.info(params, 'create echopay payment with params');
	signedToken.decode(params.token).then(dump.bind(0,'decodedParams'));
	
	if(!params.token) { return {verified:false, reason:'noToken', _http_status:400}; }
	
	let paymentPart, draft, depositMethod, property, tenantAccount, landlordAccount;
	const action = stateData.startAction();
	return signedToken.decode(params.token)
	.catch(()=>({verified:false, reason:'badToken', _http_status:400}))
	.then(action.step.draft.getOpenRentPayment)
	.then(_draft => {
		draft = _draft;
		return action.step.account.markEmailVerified({ id:draft.landlordId });
	})
	.then(_landlord => {
		landlordAccount = _landlord;
		return landlordAccount.qbo_vendor_id 
			? { id:landlordAccount.id, qboId:landlordAccount.qbo_vendor_id }
			: action.step.account.registerVendorWithQBO(landlordAccount);
	})
	.then(()=>{
		return action.step.echopay.createOrGetPreferredDepositMethod({
			accountId: draft.landlordId,
			legalName: draft.paymentDetails.landlordName,
			address: draft.paymentDetails.chequeDestAddress,
			suite: draft.paymentDetails.chequeDestSuite,
			city: draft.paymentDetails.chequeDestCity,
			province: draft.paymentDetails.chequeDestProvince,
			postalCode: draft.paymentDetails.chequeDestPostalCode,
		});
	})
	.then(_depositMethod => {
		depositMethod = _depositMethod;
		return action.step.account.setLegalName({
			id: draft.tenantId,
			legal_name: draft.paymentDetails.name,
		});
	})	
	.then(_tenantAccount=>{
		tenantAccount = _tenantAccount;
		return action.step.listing.getOrCreateWithQboByAddress({
			owner: draft.landlordId,
			address: draft.paymentDetails.chequeSrcAddress,
			suite: draft.paymentDetails.chequeSrcSuite,
			city: draft.paymentDetails.chequeSrcCity,
			province: draft.paymentDetails.chequeSrcProvince,
			postalCode: draft.paymentDetails.chequeSrcPostalCode,
		}); 
	})
	.then(_property => {
		log.info('property is', _property);
		property = _property;
		return action.step.echopay.createPayment({
			property,
			amount: draft.paymentDetails.rent,
			recurring: draft.paymentDetails.frequency,
			dueOn: draft.paymentDetails.dueOn,
			depositChequeId: depositMethod.type === 'cheque' ? depositMethod.deposit_cheque_id : null,
			depositDirectId: depositMethod.type === 'direct' ? depositMethod.deposit_direct_id : null,
		});
	})
	.then(payment => {
		return action.step.echopay.createPaymentPart({
			listing: property,
			payment: payment,
			tenantAccount,
			paymentPartAmount: draft.paymentDetails.rent,
			recurring: draft.paymentDetails.frequency !== 'once',
			paymentMethodId: draft.paymentDetails.preferredPaymentMethodId,
		});
	})
	.then(_paymentPart => {
		paymentPart = _paymentPart;
		return Promise.all([
			action.step.draft.markOkayedBy({
				draft_id: draft.draft_id,
				user_id: landlordAccount.id,
			}),
			action.step.draft.finish(draft),
		]);
	})
	.catch(action.revert)
	.then(()=>{
		const action = stateData.startAction();
		
		action.step.echopay.getPaymentPartStatus({ 
			payment_part_id: paymentPart.payment_part_id 
		}).then(record =>
			io.sockets.to('/admin/rentopedia-events')
				.emit('echapayTransactionUpdate', record) );
		
		//[DIRECT PAYMENT]
		//return action.step.echopay.preauthCreditCard(paymentPart)
		//.catch(action.revert);
	})
	.then(()=>getLoginToken(landlordAccount));
}



function getPaymentPartStatus(params, auth) {
	const authed = 1+conf.adminIds.indexOf(auth.id);
	assert(authed, 'authenticationError', 'You are not an admin.');
	
	return stateData.startAction().step.echopay.getPaymentPartStatus(params);
}




function recordCSPReport(params) {
	log.warn(params, 'csp report');
	return Promise.resolve({});
}



//This is a hack, so that if the server gets stuck in a bad state but is still able to process a request, we can restart it.
//Mostly useful for if the old database code, psrExec and friends, jams up. It should be fixed, but just in case…
function restartApi(params, auth) {
	const authed = 1+conf.adminIds.indexOf(auth.id);
	assert(authed, 'authenticationError', 'You are not an admin.');
	srv.close(), io.close(()=>(process.exit(0))); //should be auto-restarted by the service
	return {};
}
function canRestartApi(params, auth) {
	return 1+conf.adminIds.indexOf(auth.id) && !numActiveBatches;
}








//=====================================//
//    WEBSOCKET HANDLERS BEGIN HERE    //
//=====================================//

io.on('connection', function (socket) {
	const whenAuthed = new Promise(resolve=>{
		const req = socket.request;
		const _userToken = parseCookies(req.headers.cookie).authToken;
		if(_userToken) {
			signedToken
				.decode(_userToken)
				.then(resolve)
				.catch(()=>{});
		}
	});
	
	const whenAdmin = whenAuthed.then(auth => new Promise(resolve=>{
		const admin = 1+conf.adminIds.indexOf(auth.id);
		if(admin) { resolve(auth); }
	}));
	
	
	
	// Debug pings for back-door.js.
	//const socketPinger = setInterval(()=>{
	//	socket.emit('!');
	//}, 2*60*1000);
	//socket.on('disconnect', function() {
	//	clearInterval(socketPinger);
	//});
	
	
	const joins = {};
	socket.on('subscribe', params => {
		checkRequiredParamsExist(params, { group:'str' });
		
		whenAuthed.then(auth=>{
			log.debug('joining authed', params.group, !!joins[params.group]);
			
			if (params.group === 'chat') { 
				if(!joins[params.group]) {
					joins[params.group] = true;
					initialiseChat(socket, params, auth); 
				}
			}
		});
		
		whenAdmin.then(auth=>{
			log.debug('joining admin', params.group);
			
			if(params.group === 'admin-panel') { initialiseAdmin(socket, params, auth); }
		});
	});
});



//Test admin panel events by sending a bunch of fake events to it.
0&&setInterval(()=>{
	const events = ['newsletterEmailSignup','rentopediaEmailSignup','rentopediaSearch'];
	const rand = Math.random();
	io.sockets.to('/admin/rentopedia-events').emit(events[rand*3|0], { 
			user_id: rand.toString(32).slice(2,3),
			email:`info+test${rand.toString(32).slice(2)}@cityecho.ca`,
			creation_date:new Date() });
}, 2000);


function initialiseChat(socket, params, auth) {
	psrExec(`
		SELECT * FROM chat_subscriptions
		JOIN chats USING (chat_id)
		WHERE chat_subscriptions.user_id = :id;
	`, auth)
	.then(subscribedChats => {
		subscribedChats.forEach(chat => 
			socket.join(chat.chat_id) );
		
		socket.emit('loadSubscribedChats', subscribedChats);
		subscribedChats.forEach(chat => 
			Promise.all([
				psrExec(`
					SELECT * FROM chat_messages
					WHERE chat_id = :chat_id
					ORDER BY creation_date
					#LIMIT 25;
				`, chat),
				psrExec(`
					SELECT accounts.id, accounts.name, accounts.email
					FROM accounts
					INNER JOIN chat_subscriptions
						ON chat_subscriptions.chat_id = :chat_id
							AND chat_subscriptions.accepted = TRUE
							AND accounts.id = chat_subscriptions.user_id
					WHERE accounts.email_verified = TRUE;
				`, chat),
			])
			.spread((chatMessages, speakers) => socket.emit('loadChatHistory', { 
				//oldest: 25, 
				chat_id: chat.chat_id, 
				messages: chatMessages, 
				speakers: speakers.map(s => ({ 
					id: s.id, 
					name: s.name || `Anon #${s.id.slice(0,6)}`, 
				})),
			} ))
		);
	});
	
	socket.on('publishChat', params => {
		checkRequiredParamsExist(params, { chat_id:'str', msg:'str' });
		if(params.chat_id.length != 20) { throw new Error('invalid chat id'); }
		log.info('new chat message', params);
		
		let msgType = 'user message';
		if(params.msg[0] === '/') {
			if(params.msg.slice(0,4) === '/me ') {
				msgType = 'user emote';
				params.msg = params.msg.slice(4);
			} else {
				return log.info('unknown command', { commandLine:params.msg, chat_id:params.chat_id, user_id:auth.id });
			}
		}
		
		if(params.msg.slice(0,1) === '*' && params.msg.slice(-1) === '*') {
			msgType = 'user emote';
			params.msg = params.msg.slice(1,-1);
		}
		
		const newMessageId = newDatabaseId();
		
		pswExec(`
			insert into chat_messages
				(message_id,    user_id,  chat_id,  type,     viewed_by, text)
			values
				(:newMessageId, :user_id, :chat_id, :msgType, :onlyMe,   :msg);
		`, {
			newMessageId: newMessageId,
			chat_id: params.chat_id,
			msg: params.msg,
			onlyMe: JSON.stringify([auth.id]),
			user_id: auth.id,
			msgType,
		}); //TODO error checking
		
		//Emit a synthetic message, as opposed to the results of a db query. Faster, and writing-then-reading seems a bit of a waste.
		const newMessage = {
			chat_id: params.chat_id,
			creation_date: new Date(),
			message_id: newMessageId,
			modification_date: null,
			text: params.msg,
			type: msgType,
			user_id: auth.id,
			viewed_by: [auth.id],
		};
		io.sockets.to(params.chat_id).emit('newChatMessage', newMessage);
		io.sockets.to('/admin/rentopedia-events').emit('userChatMessage', newMessage);
	});
}



function initialiseAdmin(socket, params, auth) {
	socket.join('/admin/rentopedia-events');
	
	const recentChatMessages = psrExec(`
		SELECT * FROM chat_messages
		ORDER BY creation_date
		LIMIT 5000;
	`);
	
	recentChatMessages
		.then(chatMessages => Object.keys(
			chatMessages.reduce((accum,chatMessage)=>(accum[chatMessage.chat_id]=true, accum), {})
		))
		.each(chat_id => 
			psrExec(`SELECT * FROM chats WHERE chat_id = :chat_id`, {chat_id})
			.spread(chat => socket.emit('loadUserChat', chat))
		);
	
	recentChatMessages.then(chatMessages => 
		chatMessages.forEach(chatMessage =>
			socket.emit('loadUserChatMessage', chatMessage) ) );
	
	socket.emit('batchStateChange', { numActiveBatches, previousBatchRuns });
}









//=====================//
//    BATCH HANDLER    //
//=====================//
//Runs on the hour.

//TODO: Replace batch history list here with a database table.
const PREVIOUS_BATCH_RUNS_HISTORY_SIZE = 24;
const MAX_BATCH_RUN_TIME = moment.duration(30, 's').as('ms'); //TODO: Should be 15 minutes.

let previousBatchRuns = [];
let numActiveBatches = 0;
const runEchopayBatch = () => {
	log.info('started echopay batch');
	numActiveBatches++;
	io.sockets.to('/admin/rentopedia-events')
		.emit('batchStateChange', { numActiveBatches });
	const startHrTime = process.hrtime();
	const batchRecord = { start:moment().toISOString() };
	const batch = execFile('nodejs', ['--harmony-async-await', 'batch-echopay-functions.js'], {}, (error, stdout, stderr)=>{
		clearTimeout(timeout);
		batchRecord.error = error && error.code;
		const dur = process.hrtime(startHrTime);
		batchRecord.duration = `${dur[0]}.${dur[1]}s`;
		previousBatchRuns.push(batchRecord);
		previousBatchRuns = previousBatchRuns.slice(-PREVIOUS_BATCH_RUNS_HISTORY_SIZE);
		log.info('finished echopay batch', batchRecord);
		numActiveBatches--;
		
		io.sockets.to('/admin/rentopedia-events')
			.emit('batchStateChange', { numActiveBatches, previousBatchRuns });
		
		const action = stateData.startAction();
		action.step.echopay.getPaymentPartStatus({}).then(records =>
			io.sockets.to('/admin/rentopedia-events')
				.emit('echapayTransactionUpdate', records) );
	});
	//Echo the ran output; it gets swallowed silently otherwise.
	batch.stdout.on('data', data => process.stdout.write(data));
	batch.stderr.on('data', data => process.stderr.write(data));
	const timeout = setTimeout(()=>batch.kill(), MAX_BATCH_RUN_TIME);
};

setTimeout(()=>{
	runEchopayBatch();
	setInterval(runEchopayBatch, moment.duration(1, 'hour').as('ms'));
}, moment().endOf('hour').diff());


function triggerEchopayBatch(params, auth) {
	const authed = 1+conf.adminIds.indexOf(auth.id);
	assert(authed, 'authenticationError', 'You are not an admin.');
	runEchopayBatch();
	return {};
}

function getEchopayBatchInfo(params, auth) {
	const authed = 1+conf.adminIds.indexOf(auth.id);
	assert(authed, 'authenticationError', 'You are not an admin.');
	return {
		previousBatchRuns,
		scheduledInMinutes: Math.round(moment.duration(moment().endOf('hour').diff()).as('minutes')),
	};
}


/*
if(conf.developmentMode) {
	setInterval(()=>{
		const s = stateData.startAction();
		const c = query(`select 5`);
		debugger;
	}, 1000);
}
//*/