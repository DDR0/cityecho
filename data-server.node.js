#!/usr/bin/nodejs
/* eslint-env node, es6 */
// This server exposes the database to the web.

"use strict";
console.log(`Started CityEcho API 0.1 with NodeJS ${process.version}.`);

const url = require('url');

const http = require('http');
const httpPort = 8003; //Listen on localhost for Nginx.
const developmentAffordances = !!((process.env.CE_ENV||'').indexOf('development')+1);

const sql = require('mysql2');
const dbName = 'CityEcho';
const sqlStatementLogging = 0; //Print out each statement as it's queued to run.
const useLocalDB = !!((process.env.CE_ENV||'').indexOf('local')+1);

const jwt = require('jsonwebtoken'); //Use auth.issue and  instead, defined later in the file - it has some additional asserts which make it harder to mess up auth.
const jwtSecret = '6T;57U3Q4EOhLr#+:W)0oQX|SSK_N]'; //Changing this invalidates all tokens, thus logging everybody out.

const scrypt = require('scrypt');
const scryptParamExecutionTime = 0.1;
const scryptParams = scrypt.paramsSync(scryptParamExecutionTime);

const ERR_COULD_NOT_CONNECT_TO_DATABASE = -1; //Todo: Switch to reconnection-based failure handler instead of just bailing.

const info = console.info.bind(console);
const log = console.log.bind(console);
const warn = console.warn.bind(console);
const error = console.error.bind(console);
const dump = (tag,dat)=>dat?(log(tag,dat),dat):(dat=tag,log(dat),dat);

const assertTruthy = val=>{ if(val) return val; else throw new Error('falsey'); };

const crypto = require('crypto');
const newDatabaseId = ()=>crypto.randomBytes(12).toString('base64');


//Separate DB read/write connections, makes it easier for me to avoid accidentally updating something.
info(`Using local database: ${useLocalDB}. Connecting…`);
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
info('Connected to DB.');


// Promise Sql (Read/Write) Execution: Given a query and optional params, return a promise for an executed sql query.
// This works around the issue of having to manually check query success in each callback. Probably,
//   during normal use, this wouldn't be an issue because you'd perform one query to get the results you need.
conRead.config.namedPlaceholders = true;
const psrExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && info('sql psrExec executing:', query, 'with', params||{});
		conRead.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const psrFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && info(`sql psrFunc ${func}`);
		conRead[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};
conWrite.config.namedPlaceholders = true;
const pswExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && info('sql pswExec executing:', query, 'with', params||{});
		conWrite.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const pswFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && info(`sql pswFunc ${func}`);
		conWrite[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};


//Default parameters for JWT. Get a cryptographically signed authentication token for CE. TODO: Unit tests.
//Using this over the standard 'send a random token', since this is functionally a database row for the login state stored by the user's session.
const authToken = {
	issue: data => new Promise(resolve=>jwt.sign(
		{ id: assertTruthy(data.id), role: assertTruthy(data.role) }, //Role can probably be one of 'user' or 'admin', with a few categories perhaps denoting whether the user has a verified email or something.
		jwtSecret, 
		{ algorithm: 'HS256', expiresIn: '48 hours' }, 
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
info(`Started listening on “http://localhost:${httpPort}”.`);

function respondToHttpRequest(req, res) {
	try {
		
		log(`Processing request for “${req.url}”…`);
		//log('Headers are:', req.headers);
		
		if(req.domain !== null) {
			warn('Incorrect API accessor domain; accessed by something other than nginx?', req.url);
			res.writeHead(500, { 'Content-Type': 'text/plain', }),
			res.write('incorrect API accessor'),
			res.end();
			return;
		}
		if(0 > ['GET', 'POST'].indexOf(req.method)) {
			warn('unsupported HTTP method');
			res.writeHead(500, { 'Content-Type': 'text/plain', }),
			res.write('unsupported HTTP method'),
			res.end();
			return;
		}
		
		if(req.headers.referer) {
			const reqUrl = url.parse(req.headers.referer); //This ought to be the page that kicked off the request, and checking this /ought/ to prevent xsrf.
			if(!['cityecho.in', 'cityecho.ca', 'localhost', '70.79.49.115'].find(n=>n===reqUrl.hostname)) { 
				warn(`Unknown referrer domain ${reqUrl.hostname}.`);
				res.writeHead(500, { 'Content-Type': 'text/plain', }),
				res.write('unknown domain'),
				res.end();
				return;
			}
		}
		
		const _userToken = parseCookies(req.headers.cookie).authToken;
		const authPromise = _userToken ?
			authToken.decode(_userToken).catch((e)=>(info('authToken error', e),{})) :
			Promise.resolve({});
		
		
		const parsedUrl = parseQueryUrl(req.url);
		const responsePromise = parsedUrl.action in actions ? 
			actions[parsedUrl.action] : 
			rejectApiCall.bind(null, parsedUrl.action);
		
		authPromise
		.then(getBodyPromise(req, parsedUrl.params))
		.then(auth=>responsePromise(parsedUrl.params, auth))
		.then(data=>{
			if(!data) { throw new Error('No data produced from API action. (Must be at least an empty map.)'); }
			sqlStatementLogging && info('response successful:', data);
			
			if(data._authTokenCookie) {
				res.writeHead(200, { 'Content-Type': 'text/json', 'Set-Cookie': dump(`authToken=${data._authTokenCookie}; path=/; expires=Sat, 01-Jan-2100 00:00:00 PST; ${developmentAffordances?'':'secure;'} HttpOnly;`) }); //No 'secure' during development as it prevents the cookie from getting sent to http://localhost….
				delete data._authTokenCookie;
			} else {
				res.writeHead(200, { 'Content-Type': 'text/json', });
			}
			res.write(JSON.stringify(data));
			res.end();
			
			info(`Sent ${Object.keys(data).length} elements in response to “${req.url}”.`);
		})
		.catch(reason=>{
			error('response generation failed:', reason.code || 'no_code', reason, reason.stack);
			res.writeHead(500, { 'Content-Type': 'text/plain', }), res.end();
		});
		
	} catch (e) {
		error('response preparation failed:', e, e.stack);
		res.writeHead(500, { 'Content-Type': 'text/plain', }), res.end();
		//if(developmentAffordances) { throw e; } //Otherwise, NodeJS swallows the line number + call stack.
	}
}


//Return a promise which resolves only when the paramsObject has been filled with the post data. The promise itself is an identity function.
function getBodyPromise(req, paramsObject) {
	const bodyDataPromise = new Promise((resolve, reject) => {
		if(req.method !== 'POST') { resolve(); } //TODO: Figure out why late binding here breaks stuff.
		else {
			let body = '';
			let bodyLength = 0;
			
			req.on('data', data => {
				body += data;
				bodyLength += data.length;
				//console.log('data chunk:', data);
				if (bodyLength > 1e6) { //If the body is larger than ~1mb, abort.
					req.connection.destroy();
					reject('body too long');
				}
			});

			req.on('end', function () {
				let postData = body?JSON.parse(body):{};
				//console.log('post data:', postData);
				for (let key of Object.keys(postData)) {
					paramsObject[key] = postData[key];
				}
				resolve();
			});
		}
	});
	
	//Wait for the body to arrive, and be read into params, before passing along the auth data and generating the response.
	return authData => new Promise((resolve, reject) => {
		return bodyDataPromise.then(()=>resolve(authData));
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
	open_listings: getOpenListings,
	version: ()=>Promise.resolve([0,1,0]),
	
	getListingsByAccount: getListingsByAccount,
	getListingsById: getListingsById,
	//getAccountByEmail: getAccountByEmail, //unsafe, allows account enumeration
	//userIds: getUserIds, //unsafe, is account enumeration
	setSingleValue: setSingleValue,
	createListing: createListing,
	login: getLoginToken,
	logout: getLogoutToken,
	createAccount: createAccount,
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
		id, owner_account_id, listing_title, listing_description_summary, monthly_rent, monthly_rent_currency, lat, lng, type_of_rental, for_sale, if(available_not_taken, 'Occupied', 'Vacant') as status
	from
		listing_primary_info
	where 
		owner_account_id = :id;
`, params); }



function getListingsById(params) { return psrExec(`
	select 
		id, owner_account_id, listing_title, listing_description_summary, monthly_rent, monthly_rent_currency, lat, lng, type_of_rental, for_sale, if(available_not_taken, 'occupied', 'vacant') as status
	from
		listing_primary_info
	where 
		id = :id;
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



const fieldDatabaseTable = (category, field) => ({ //proto must be null or else built-in objects would be allowed to be looked up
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
		'monthly_rent': 'listing_primary_info',
	},
}[category]||{})[field];

function setSingleValue(params, auth) {
	console.log('set', params, '\nwith', auth);
	checkRequiredParamsExist(params, {'field':true, 'category':true, 'id':true, 'value':'str'});
	
	const field = params.field;
	const category = params.category;
	const tableName = fieldDatabaseTable(params.category, params.field);
	if(!tableName) { throw new Error(`Unknown category/field: ${params.category}/${params.field}. If this is unexpected, try adding an entry to fieldDatabaseTable.`); }
	//tableName, category, and field are now trusted, having been verified by fieldDatabaseTable.
	
	return pswExec(`
		update ${tableName} set ${field}=:value 
		where id=:id and owner_account_id=:owner_account_id; #Only the authed user can only edit their own stuff.
	`, {
		id: params.id,
		owner_account_id: auth.id||'',
		value: params.value,
	})
	.then((r)=>({success:!!r.affectedRows}));
}

function createListing(params, auth) {
	console.log('creating new listing', params, auth);
	assertTruthy(auth.id);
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
	
	return pswExec(`
		insert into listing_primary_info
			(id,     owner_account_id, creation_date, monthly_rent,  type_of_rental,  lat,  lng)
		values
			(:newId, :ownerId,         :now,          :monthly_rent, :type_of_rental, :lat, :lng)
	`, params)
	.then(r=>!!r.affectedRows)
	.then(r=>r
		? { success:true, id:params.newId }
		: { success:false } );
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
			]).then(i=>{
				const account = i[0];
				const correctPassword = i[1];
				if(correctPassword) { 
					return authToken.issue({id:account.id, role:'user'})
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
	).then(accounts=>{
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
					now: new Date(),
					email: params.email,
					password: hashedPass,
				} ) )
			.then(()=>getLoginToken(params));
		}
	});
}