/* eslint-env node, es6 */
//The CityEcho API server state module.
"use strict";

const conf = require('./data-server-config.js');
const stateData = require('./data-server-state.node.js');
const log = require('bunyan').createLogger(conf.bunyan); log.level('debug');
const Promise = require('bluebird'); Promise.config(conf.bluebird);
const sql = require('mysql2');
const sqlPool = require('mysql2/promise').createPool(conf.db.credentials);
const jwt = require('jsonwebtoken'); //Use signedToken.encode/decode instead of jwt directly. They have some additional asserts which make it harder to mess up auth.
const crypto = require('crypto');
const scrypt = require('scrypt');
const fs = require('fs');
const spawn = require('child_process').spawn;
const AWS = conf.developmentMode ? null : require('aws-sdk');
const mailGenerator = new (require('mailgen'))(conf.mailgen);
const QuickBooks = require('node-quickbooks');
const request = require('request');
const moment = require('moment');
const moneris = require('moneris').bind(0,conf.moneris.credentials);



const dump = (tag,dat)=>dat?
	(log.debug(tag,dat),dat):
	(dat=tag,log.debug(dat),dat);

const assertTruthy = (val,msg)=>{ if(val) return val; else throw new Error(msg||'falsey'); };

//Check that {lat:±y, lng:±x} are within their standard ranges.
function assertLatLong(point) {
	if(point === undefined) { throw new Error('location point must be defined defined'); }
	if(point === null) { return point; }
	if(point && ((point.y || point.lat) < -90 || (point.y || point.lat) > 90 || (point.x || point.lng) < -180 || (point.x || point.lng) > 180)) {
		throw new Error('point lat or long out of bounds' + point ? ` (lat ${(point.y || point.lat)}° lng ${(point.x || point.lng)}°)` : ''); }
	return point;
}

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

const transactionalQuery = (undo, callback) => {
	if(!callback) { throw new Error('callback must be a function(conn) → promise'); }
	conf.db.logTransactions && log.info({type:'sql2/promise', transaction:'started'}, `sql transaction`);
	
	let inTransaction = true;
	return Promise.using(
		Promise.resolve(sqlPool.getConnection())
			.disposer(conn => {
				if(inTransaction) {
					conf.db.logTransactions && log.info({type:'sql2/promise', transaction:'comitted'}, `sql transaction`);
					inTransaction=false;
					return conn.query('COMMIT')
					.then(()=>conn.release())
					.catch(e=>{
						conn.release(); 
						throw e;
					});
				} else {
					return conn.release();
				}
			}),
		conn => {
			undo.push(()=>{
				if(inTransaction) {
					conf.db.logTransactions && log.info({type:'sql2/promise', transaction:'reverted'}, `sql transaction`);
					inTransaction=false;
					return conn.query('ROLLBACK');
				} else {
					return Promise.resolve();
				}
			});
			
			return conn.query('START TRANSACTION')
			.then(callback.bind(0, (query, args) => 
				new Promise((res, rej) => conn.query(query, args).then(res).catch(rej))
			));
		}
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



let _qboObj;
function getQbo() {
	return _qboObj
	? Promise.resolve(_qboObj)
	: query(`SELECT * FROM quickbooks_authentication`)
		.spread(_auth=>new Promise((resolve, reject) => {
			const auth = _auth[0];
			if(!auth) { 
				log.fatal('No quickbooks_authentication db record found. Create on by authenticating on ~/qbo. See README.txt for details.');
				return reject('QuickBooks is not set up.');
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


const assertObjShape = (typedef, paramsObj, overflow) => checkRequiredParamsExist(paramsObj, typedef, overflow);
function checkRequiredParamsExist(paramsObj, typedef, overflow) {
	if(typeof overflow !== 'undefined') { throw new Error('too many arguments'); }
	if(typeof paramsObj !== 'object') { throw new Error('paramsObj must be an object'); }
	if(typeof typedef !== 'object') { throw new Error('typedef must be an object'); }
	
	let keysToCheck = Object.keys(typedef);
	try {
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
				case typeof(typeOfCheck) === 'function': {
					let err;
					try {
						err = !typedef[key](paramsObj[key]);
					} catch(e) {
						log.error(`error when verifying param ${key}`);
						throw e;
					}
					if(err) { 
						throw new Error(`param ${key} is invalid`); }
					break;
				}
				case typeOfCheck === true: 
					if(!paramsObj[key]) { 
						throw new Error(`param ${key} is required to be non-empty`); }
					break;
				case typeOfCheck === false: break; //Key is explicitly optional.
				default: 
					throw new Error(`unknown type value in typedef: ${key}:${typedef[key]}`);
			}
		});
	} catch(e) {
		log.info('checkRequiredParamsExist just choked on the following object', paramsObj);
		throw e;
	}
	
	return paramsObj;
}


//Run each promise, reporting errors but not throwing them.
const runEachPromise = (promises, callback) => 
	promises[0]
		? Promise.try(promises.pop())
			.catch(e=>log.error('error reverting action', e))
			.then(()=>runEachPromise(promises, callback))
		: callback && callback();


//Very specifically not named startTransaction, since there are no transactional guarantees here.
exports.startAction = () => {
	const undo = [];
	const callWithUndo = {
		get: (target, name) => {
			switch(typeof target[name]) {
				case 'object': return new Proxy(target[name], callWithUndo);
				case 'function': return target[name].bind(0,undo);
				default: return target[name];
			}
		},
		set: () => { throw new TypeError(`State actions can't be mutated.`); }
	};
	return {
		step: new Proxy(fns, callWithUndo),
		undo:   e => new Promise((resolve, reject) => runEachPromise(undo, ()=>(log.error(e), resolve(e)))),
		revert: e => new Promise((resolve, reject) => runEachPromise(undo, ()=>reject(e))), //obsolete, use abort instead
		abort:  e => new Promise((resolve, reject) => runEachPromise(undo, ()=>reject(e))),
	};
};



const fns = {
	account: {
		getByAccountId: (undo, params) => {
			assertObjShape({ id:'id' }, params);
			return query(`SELECT * FROM accounts WHERE id = :id`, params);
		},
		
		setLegalName: (undo, params) => {
			assertObjShape({ id:'id', legal_name:'defined'}, params);
			
			let oldAccountRecord;
			let newAccountRecord = {};
			return fns.account.getByAccountId(undo, params)
			.spread(rows => {
				oldAccountRecord = assertTruthy(rows[0], 'could not find account ${params.id}');
				Object.assign(newAccountRecord, oldAccountRecord);
				newAccountRecord.legal_name = params.legal_name;
			})
			.then(()=>query(`
				UPDATE accounts SET legal_name = :legal_name WHERE id = :id
			`, params))
			.then(ensureRowsAffected)
			.then(()=>undo.push(query.bind(0,`
				UPDATE accounts SET legal_name = :oldLegalName WHERE id = :id
			`, {
				id: params.id,
				oldLegalName: oldAccountRecord.legal_name,
			})))
			.then(()=>newAccountRecord);
		},
		
		markEmailVerified: (undo, params) => {
			assertObjShape({ id:'id' }, params);
			
			let oldAccountRecord;
			let newAccountRecord = {};
			return fns.account.getByAccountId(undo, params)
			.spread(rows => {
				oldAccountRecord = assertTruthy(rows[0], 'could not find account ${params.id}');
				Object.assign(newAccountRecord, oldAccountRecord);
				newAccountRecord.email_verified = true;
			})
			.then(()=>query(`
				UPDATE accounts SET email_verified = true WHERE id = :id
			`, params))
			.then(ensureRowsAffected)
			.then(()=>undo.push(query.bind(0,`
				UPDATE accounts SET email_verified = :email_verifed WHERE id = :id
			`, {
				id: params.id,
				email_verifed: oldAccountRecord.email_verifed,
			})))
			.then(()=>newAccountRecord);
		},
		
		registerVendorWithQBO: (undo, params) => {
			assertObjShape({ //account
				email: 'strlen',
				id: 'id',
				legal_name: false,
				name: false,
			}, params);
			
			return getQbo().then(qbo=>qbo.createVendorAsync({
				AcctNum: params.id,
				PrimaryEmailAddr: { Address:params.email.slice(0,100) },
				WebAddr: { URI: `https://cityecho.ca/profile?id=${params.id}` },
				PrintOnCheckName: (params.legal_name||params.name||'').slice(0,100)||undefined,
				DisplayName: `${conf.qbo.devPrefix}${params.name.slice(0,100-23)} (${params.id})`,
				CompanyName: `${conf.qbo.devPrefix}${params.legal_name||params.name||params.email}`.slice(0,50),
			}))
			.then(r=>{
				log.info('created account', r);
				undo.push(()=>{ throw new Error('undo register vendor with qbo not implemented'); });
				
				const idPair = {
					id: params.id,
					qboId: r.Id,
				};
				
				return query(`
					UPDATE accounts 
					SET qbo_vendor_id = :qboId
					WHERE id = :id
						AND qbo_vendor_id IS NULL;
				`, idPair)
				.then(ensureRowsAffected)
				.then(()=>undo.push(()=>{ throw new Error('undo note property registration with qbo not implemented'); }))
				.then(r=>{
					log.info('accounts updated', r);
					return idPair;
				});
			})
			.catch(e=>{
				log.info('errored creating account', e);
				throw new Error('account creation');
			});
		},
		
		getOrCreateByEmail: (undo, params) => { //Created account does not have a password.
			assertObjShape({ //account
				email: 'strlen',
				legal_name: true,
			}, params);
			
			params.email = params.email.trim().normalize().toLowerCase();
			
			return query(`SELECT * FROM accounts WHERE email = :email`, params)
			.spread(rows => rows[0] || fns.account.create(undo, params));
		},
			
		//Ported from data-server.
		//TODO: Add in createLogin here. Don't forget to check if the user already exists, and, if they do, log them in to that account instead. Also, email verification.
		create: (undo, params) => {
			checkRequiredParamsExist(params, {
				email: true, 
				password: false, 
				name: false, 
			});
			
			params.email = params.email.trim().normalize().toLowerCase();
			
			return query( //DDR 2017-04-09 This has saved me at least 4 times so far. It's not a redundant check.
				`SELECT 1 FROM accounts WHERE email=:email;`,
				params
			).spread(accounts => {
				//If the account exists, email a password reset link instead of an email confirmation email.
				//Password reset links should include the hash of the new password, as specified on the form, to be persisted to the DB.
				if(accounts.length) { 
					throw new Error(`can't create ${params.email} - it already exists`);
				}
				const newAccount = {
					id: newDatabaseId(),
					email: params.email,
					name: params.name || 'Anonymous',
				};
				return (params.password ? scrypt.kdf(params.password, conf.scrypt.paramsObj) : Promise.resolve(null))
				.then(maybeHashedPass => 
					query(`
						INSERT INTO accounts 
							(id,     name,  email,  password)
						VALUES 
							(:id, :name, :email, :password)
					`, {
						id: newAccount.id,
						email: newAccount.email,
						name: newAccount.name,
						password: maybeHashedPass,
					} ) )
				.then(()=>newAccount);
			});
		},
	},
	
	draft: {
		createRentPayment: (undo, params) => {
			assertObjShape({
				tenantId: 'id',
				landlordId: 'id',
				paymentDetails: 'obj',
			}, params);
			
			const draft_id = newDatabaseId();
			
			return fns.chat.create(undo, { topic:"rent payment" })
			.then(chatId => query(`
				INSERT INTO drafts 
					(draft_id, type,  initiator_id, target_id, initial_state, chat_id)
				VALUES 
					(:draft_id, :type, :initiatorId, :targetId, :initialState, :chatId)
			`, {
				draft_id,
				type: 'payment.1',
				initiatorId: params.tenantId,
				targetId: params.landlordId,
				initialState: JSON.stringify(params.paymentDetails),
				chatId,
			}))
			.then(ensureRowsAffected)
			.then(()=>query(`
				INSERT INTO draft_verifiers 
					(draft_id, account_id)
				VALUES
					(:draft_id, :initiatorId),
					(:draft_id, :targetId)
			`, {
				draft_id,
				initiatorId: params.tenantId,
				targetId: params.landlordId,
			}))
			.then(()=>{
				undo.push(()=>{ throw new Error('undo draft create not implemented'); });
			})
			.then(()=>({draft_id}));
		},
		
		getOpenRentPayment: (undo, params) =>
			query(`
				SELECT 
					initial_state AS paymentDetails, 
					target_id AS landlordId, 
					initiator_id AS tenantId,
					draft_id
				FROM drafts
				WHERE draft_id = :draft_id
					AND is_finished = false
			`, assertObjShape({ draft_id:'id' }, params) )
			.spread(rows => assertTruthy(rows[0], 'unknown or previously processed payment')),
		
		markOkayedBy: (undo, params) =>
			query(`
				UPDATE draft_verifiers 
				SET has_okayed = true
				WHERE draft_id = :draft_id 
					AND account_id = :user_id
			`, assertObjShape({
				draft_id: 'id',
				user_id: 'id',
			}, params) )
			.then(ensureRowsAffected)
			.then(()=>undo.push(()=>
				query(`
					UPDATE draft_verifiers 
					SET has_okayed = false
					WHERE draft_id = :draft_id 
						AND account_id = :user_id
				`, params)
			))
			.then(r=>({})),
			
		finish: (undo, params) => 
			query(
				`UPDATE drafts SET is_finished = true WHERE draft_id = :draft_id`,
				assertObjShape({ draft_id:'id' }, params)
			).then(ensureRowsAffected),
	},
	
	
	
	chat: {
		create: (undo, params) => {
			params.chatId = newDatabaseId();
			
			return query(`
				INSERT INTO chats 
					(chat_id, topic)
				VALUES 
					(:chatId, :topic)
			`, assertObjShape({
				chatId: 'id',
				topic: 'str',
			}, params))
			.then(ensureRowsAffected)
			.then(()=>{
				undo.push(()=>{ throw new Error('undo chat create not implemented'); });
			})
			.then(()=>params.chatId);
		},
	},
	
	
	
	echopay: {
		assertCanCreateCheque: assertObjShape.bind(0, {
			accountId: 'id',
			displayName: false,
			legalName: 'strlen',
			address: 'strlen',
			suite: false,
			city: 'strlen',
			province: 'strlen',
			postalCode: RegExp.prototype.test.bind(/^[A-Z]\d[A-Z]\d[A-Z]\d$/),
		}),
		
		//Returns a deposit object, like {type:'cheque', name:'whatever', address:…}
		createOrGetPreferredDepositMethod: (undo, params) => {
			fns.echopay.assertCanCreateCheque(params);
			
			return fns.echopay.getPreferredDepositMethodId(undo, params)
			.then(preferredDepositMethodId => preferredDepositMethodId
				? fns.echopay.getDeposit(undo, { depositId:preferredDepositMethodId })
				: fns.echopay.createChequeDeposit(undo, params)
					.then(newDepositMethod => 
						fns.echopay.setPreferredDepositMethod(undo, { 
							depositChequeId: newDepositMethod.deposit_cheque_id,
							accountId: params.accountId,
						}).then(()=>newDepositMethod)
					)
			);
		},
		getPreferredDepositMethodId: (undo, params) =>
			query(`
				SELECT preferred_deposit_method_id AS id
				FROM accounts
				WHERE id = :accountId
			`, assertObjShape({
				accountId: 'id',
			}, params))
			.spread(rows => rows[0].id),
		setPreferredDepositMethod: (undo, params) =>
			query(`
				UPDATE accounts 
				SET preferred_deposit_method_id=:depositChequeId 
				WHERE id=:accountId;
			`, assertObjShape({
				depositChequeId: 'id',
				accountId: 'id',
			}, params))
			.then(()=>{
				undo.push(()=>{ throw new Error('undo preferred deposit not implemented'); });
			}),
		createChequeDeposit: (undo, params) => {
			fns.echopay.assertCanCreateCheque(params);
			
			const newChequeRecord = {
				deposit_cheque_id: newDatabaseId(),
				account_id: params.accountId,
				display_name: params.displayName || `cheque to ${params.suite?`#${params.suite} `:''}${params.address}`,
				legal_name: params.legalName,
				address: params.address,
				suite: params.suite || null,
				city: params.city,
				province: params.province,
				postal_code: params.postalCode,
				type: 'cheque',
			};
			
			return query(`
				INSERT INTO deposit_chequing 
					(deposit_cheque_id,  account_id,  display_name,  legal_name,  address,  suite,  city,  province,  postal_code)
				VALUES 
					(:deposit_cheque_id, :account_id, :display_name, :legal_name, :address, :suite, :city, :province, :postal_code)
			`, newChequeRecord)
			.then(ensureRowsAffected)
			.then(()=>{
				undo.push(()=>{ throw new Error('undo cheque deposit not implemented'); });
			})
			.then(()=>newChequeRecord);
		},
		createDirectDeposit: (undo, params) => {
			throw new Error('create direct deposit not implemented');
		},
		getDeposit: (undo, params) => {
			//TODO: Support direct deposits.
			assertObjShape({ depositId:'id' }, params);
			
			return query(`
				SELECT *, 'cheque' AS type 
				FROM deposit_chequing 
				WHERE deposit_cheque_id = :depositId;
			`, params)
			.spread(rows => assertTruthy(rows[0]));
		},
		
		createPayment: (undo, params) => {
			log.info('creating payment with params', params);
			assertObjShape({ 
				property: assertObjShape.bind(0, {
					id: 'id',
					qbo_customer_id: false,
				}),
				amount: num => typeof num === 'number' && num > 0,
				recurring: 'strlen',
				dueOn: 'strlen',
				depositChequeId: !params.depositDirectId,
				depositDirectId: !params.depositChequeId,
			}, params);
			
			const newPaymentRecord = {
				payment_id: newDatabaseId(),
				listing_id: params.property.id,
				amount: params.amount,
				recurring: params.recurring,
				due_on: params.dueOn,
				deposit_cheque_id: params.depositChequeId,
				deposit_direct_id: params.depositDirectId,
			};
			
			return query(`
				INSERT INTO payments
					(payment_id,  listing_id,  amount,  recurring,  due_on,  deposit_cheque_id,  deposit_direct_id)
				VALUES 
					(:payment_id, :listing_id, :amount, :recurring, :due_on, :deposit_cheque_id, :deposit_direct_id)
			`, newPaymentRecord)
			.then(ensureRowsAffected)
			.then(()=>{
				undo.push(()=>{ throw new Error('undo create payment not implemented'); });
			})
			.then(()=>newPaymentRecord);
		},
		createPaymentPart: (undo, params) => {
			assertObjShape({
				listing: assertObjShape.bind(0, {
					id: 'id',
					owner_account_id: 'id',
					qbo_customer_id: 'strlen',
				}),
				payment: assertObjShape.bind(0, {
					payment_id: 'id',
					listing_id: 'id',
					amount: true,
					recurring: 'defined',
					due_on: date => assertTruthy(date, "You can't pay towards a rent that is never due."),
				}),
				tenantAccount: assertObjShape.bind(0, {
					id: 'id',
					email: 'strlen',
					email_verified: true,
					legal_name: 'strlen',
				}),
				
				paymentPartAmount: true,
				recurring: 'defined',
				paymentMethodId: 'id',
			}, params);
			
			params.tenantAccount.email = params.tenantAccount.email.trim().normalize().toLowerCase();
			
			log.info('due on date', params.payment.due_on);
			
			const newPaymentPartId = newDatabaseId();
			const newPaymentPartRecord = {
				payment_part_id: newPaymentPartId,
				payment_id: params.payment.payment_id,
				payment_method_id: params.paymentMethodId,
				qbo_sub_customer_id: undefined, //filled in from createCustomerAsync
				name: params.tenantAccount.legal_name,
				amount: params.paymentPartAmount,
				recurring: params.recurring,
				status: 'scheduled',
			};
			
			return getQbo().then(qbo=>qbo.createCustomerAsync({
				DisplayName: `${conf.qbo.devPrefix}${`$${(+params.paymentPartAmount).toFixed(2)} for ${params.listing.listing_title || `a listing`}`.slice(0,100-23)} (${newPaymentPartRecord.payment_part_id})`, 
				//.replace('"', '“').replace(':', '꞉'), //"Account.Name attribute must not contain double quotes (") or colon (:)." -https://developer.intuit.com/docs/api/accounting/account
				BillWithParent: false,
				PrintOnCheckName: params.tenantAccount.legal_name,
				PrimaryEmailAddr: { Address: params.tenantAccount.email },
				WebAddr: { URI: `https://cityecho.ca/profile?id=${params.tenantAccount.id}` },
				Notes: `Due On: ${params.payment.due_on}`,
				Job: true,
				ParentRef: {value: params.listing.qbo_customer_id},
			}))
			.then(r=>{
				log.info('created customer', r);
				assertTruthy(r.Id);
				newPaymentPartRecord.qbo_sub_customer_id = r.Id;
				undo.push(()=>{ throw new Error('undo upload payment part to qbo not implemented'); });
				
				return query(`
					INSERT INTO payment_parts 
						(payment_part_id,  payment_id,  payment_method_id,  qbo_sub_customer_id,  name,  amount,  recurring,  status)
					VALUES
						(:payment_part_id, :payment_id, :payment_method_id, :qbo_sub_customer_id, :name, :amount, :recurring, :status)
				`, newPaymentPartRecord);
			})
			.then(ensureRowsAffected)
			.then(()=>{
				undo.push(()=>{ throw new Error('undo create payment part not implemented'); });
			})
			.then(()=>newPaymentPartRecord)
			.catch(e=>{
				log.info('errored creating payment part', e);
				throw e;
			});
		},
		
		getDueToExpireCreditCards: (undo, params) => {
			//todo
		},
		
		getNewlyExpiredCreditCards: (undo, params) => {
			//todo
		},
		
		getDueToBePreauthedRentPayments: (undo, params) =>
			query(`
				SELECT 
					a.payment_part_id
				FROM 
					payment_parts a,
					payment_methods b,
					payments c
				WHERE 
					a.preauth_date IS NULL
					AND a.status = 'scheduled'
					AND b.payment_method_id = a.payment_method_id
					AND c.payment_id = a.payment_id
					AND c.due_on < NOW() + INTERVAL 10 DAY
					AND c.due_on > NOW()
			`)
			.spread(rows=>rows),
		
		getDueToBeChargedRentPayments: (undo, params) => 
			query(`
				SELECT 
					a.payment_part_id
				FROM 
					payment_parts a,
					payment_methods b,
					payments c
				WHERE 
					a.charge_date IS NULL
					AND a.status = 'scheduled'
					AND b.payment_method_id = a.payment_method_id
					AND c.payment_id = a.payment_id
					AND c.due_on < NOW() + INTERVAL 4 DAY
					AND c.due_on > NOW()
			`)
			.spread(rows=>rows),
			//Get all pending rent payments which are due to be charged and have not been processed.
		
		preauthCreditCard: (undo, params) => {
			//The FOR UPDATE part of the select below, along with the transactional query, should ensure that we can't be processing the credit card twice at once. (Note, we still have to check if it's already been processed.)
			
			assertObjShape({ payment_part_id:'id' }, params);
			log.debug('preauthing credit card', params.payment_part_id);
			
			let paymentInfo;
			return transactionalQuery(undo, query => 
				query(`
					SELECT 
						a.payment_id,
						a.payment_method_id,
						a.qbo_sub_customer_id,
						a.preauth_date,
						a.amount,
						a.amount_currency,
						b.moneris_vault_token,
						b.expdate,
						c.id as account_id
					FROM 
						payment_parts a,
						payment_methods b,
						accounts c
					WHERE 
						a.payment_part_id = :payment_part_id
						AND b.payment_method_id = a.payment_method_id
						AND c.id = b.account_id
					FOR UPDATE
				`, params)
				.spread(rows => assertTruthy(rows[0]))
				.then(res => {
					paymentInfo = res;
					console.warn('is in future?', paymentInfo.expdate); //Format is like YYYY-MM-DD?
					assertTruthy(!paymentInfo.preauth_date, 'Credit card has already been preauthed.');
					
					return moneris({
						type: 'res_preauth_cc',
						crypt_type: '7',
						order_id: conf.qbo.devPrefix + params.payment_part_id,
						data_key: paymentInfo.moneris_vault_token,
						cust_id: paymentInfo.account_id,
						amount: paymentInfo.amount,
					});
				}).then(r => {
					log.info('moneris RPC response', r);
					
					//cc preauth failure
					if(!(parseInt(r.ResponseCode[0], 10) < 50)) { //'null' is an option, so parseInt may return NaN in case of failure, which is why we negate the comparison so it all works out.
						const err = new Error('cc preauth failure');
						err._report = (conf.moneris.financialResponseCodes[r.ResponseCode[0]]||{description:"Unknown financial response code "+r.ResponseCode[0]}).description;
						throw err;
					}
					assertTruthy(r.TransID[0], 'Moneris transaction completed without giving a required transaction ID.');
					
					return query(`
						UPDATE payment_parts 
						SET preauth_date = NOW(),
							charge_transaction_number = :charge_transaction_number
						WHERE payment_part_id = :payment_part_id
					`, {
						payment_part_id: params.payment_part_id,
						charge_transaction_number: r.TransID[0], //This gets fed into the txn_number field when completing the pre-authorized transaction.
					});
				})
			);
		},
		
		chargeCreditCard: (undo, params) => {
			//The FOR UPDATE part of the select below, along with the transactional query, should ensure that we can't be processing the credit card twice at once. (Note, we still have to check if it's already been processed.)
			
			assertObjShape({ payment_part_id:'id' }, params);
			log.debug('charging credit card', params.payment_part_id);
			
			let paymentInfo;
			return transactionalQuery(undo, query => 
				query(`
					SELECT 
						a.payment_id,
						a.payment_method_id,
						a.qbo_sub_customer_id,
						a.preauth_date,
						a.charge_date,
						a.amount,
						a.amount_currency,
						a.charge_transaction_number,
						b.moneris_vault_token,
						b.expdate,
						c.id as account_id,
						c.qbo_vendor_id
					FROM 
						payment_parts a,
						payment_methods b,
						accounts c
					WHERE 
						a.payment_part_id = :payment_part_id
						AND b.payment_method_id = a.payment_method_id
						AND c.id = b.account_id
					FOR UPDATE
				`, params)
				.spread(rows => assertTruthy(rows[0]))
				.then(res => {
					paymentInfo = res;
					console.warn('is in future?', paymentInfo.expdate);
					assertTruthy(paymentInfo.preauth_date, 'Credit card has not been preauthed.');
					assertTruthy(!paymentInfo.charge_date, 'Credit card has already been charged.');
					
					return getQbo().then(qbo=>qbo.createSalesReceiptAsync({
						CustomerRef: { value:paymentInfo.qbo_sub_customer_id },
						Line: [{
							LineNum: 1,
							Description: `Rent Payment, $${paymentInfo.amount} (Credit Card)`,
							Amount: paymentInfo.amount,
							DetailType: "SalesItemLineDetail",
							SalesItemLineDetail: {
								UnitPrice: paymentInfo.amount,
								Qty: 1,
								TaxCodeRef: { value:2 }
							},
						}],
					}));
				}).then(r => { //TODO DDR 2017-03-22: Should the salesReceipt be split up, or is that the payments side of things? (It seems like it should be the payments to me.)
					log.info('created paid invoice', r);
					assertTruthy(r.Id);
					
					return moneris({
						type: 'completion',
						crypt_type: '7',
						order_id: conf.qbo.devPrefix + params.payment_part_id,
						data_key: paymentInfo.moneris_vault_token,
						cust_id: paymentInfo.account_id,
						comp_amount: paymentInfo.amount,
						txn_number: paymentInfo.charge_transaction_number,
					});
				}).then(r => {
					log.info('moneris RPC response', r);
					if(!(parseInt(r.ResponseCode[0], 10) < 50)) { //cc preauth failure - 'null' is an option, so parseInt may return NaN in case of failure, which is why we negate the comparison so it all works out.
						const err = new Error('cc preauth failure');
						err._report = (conf.moneris.financialResponseCodes[r.ResponseCode[0]]||{description:"Unknown financial response code "+r.ResponseCode[0]}).description;
						throw err;
					}
					return query(`
						UPDATE payment_parts 
						SET charge_date = NOW() 
						WHERE payment_part_id = :payment_part_id
					`, params);
				})
			);
		},
		
		//[DIRECT PAYMENT]
		purchaseWithCreditCard: (undo, params) => {
			//The FOR UPDATE part of the select below, along with the transactional query, should ensure that we can't be processing the credit card twice at once. (Note, we still have to check if it's already been processed.)
			
			assertObjShape({ payment_part_id:'id' }, params);
			log.debug('charging credit card', params.payment_part_id);
			
			let paymentInfo;
			return transactionalQuery(undo, query => 
				query(`
					SELECT 
						a.payment_id,
						a.payment_method_id,
						a.qbo_sub_customer_id,
						a.charge_date,
						a.amount,
						a.amount_currency,
						a.charge_transaction_number,
						b.moneris_vault_token,
						b.expdate,
						c.id as account_id,
						c.qbo_vendor_id
					FROM 
						payment_parts a,
						payment_methods b,
						accounts c
					WHERE 
						a.payment_part_id = :payment_part_id
						AND b.payment_method_id = a.payment_method_id
						AND c.id = b.account_id
					FOR UPDATE
				`, params)
				.spread(rows => assertTruthy(rows[0]))
				.then(res => {
					paymentInfo = res;
					console.warn('is in future?', paymentInfo.expdate);
					assertTruthy(!paymentInfo.charge_date, 'Credit card has already been charged.');
					
					return getQbo().then(qbo=>qbo.createSalesReceiptAsync({
						CustomerRef: { value:paymentInfo.qbo_sub_customer_id },
						Line: [{
							LineNum: 1,
							Description: `Rent Payment, $${paymentInfo.amount} (Credit Card)`,
							Amount: paymentInfo.amount,
							DetailType: "SalesItemLineDetail",
							SalesItemLineDetail: {
								UnitPrice: paymentInfo.amount,
								Qty: 1,
								TaxCodeRef: { value:2 }
							},
						}],
					}));
				}).then(r => { //TODO DDR 2017-03-22: Should the salesReceipt be split up, or is that the payments side of things? (It seems like it should be the payments to me.)
					log.info('created paid invoice', r);
					assertTruthy(r.Id);
					
					return moneris({
						type: 'res_purchase_cc',
						crypt_type: '7',
						order_id: conf.qbo.devPrefix + params.payment_part_id,
						data_key: paymentInfo.moneris_vault_token,
						cust_id: paymentInfo.account_id,
						amount: paymentInfo.amount,
					});
				}).then(r => {
					log.info('moneris RPuC response', r);
					if(!(parseInt(r.ResponseCode[0], 10) < 50)) { //cc preauth failure - 'null' is an option, so parseInt may return NaN in case of failure, which is why we negate the comparison so it all works out.
						const err = new Error('cc preauth failure');
						err._report = (conf.moneris.financialResponseCodes[r.ResponseCode[0]]||{description:"Unknown financial response code "+r.ResponseCode[0]}).description;
						throw err;
					}
					
					assertTruthy(r.TransID[0], 'Moneris transaction completed without giving a required transaction ID.');
					
					return query(`
						UPDATE payment_parts 
						SET charge_date = NOW(),
							charge_transaction_number = :charge_transaction_number
						WHERE payment_part_id = :payment_part_id
					`, {
						payment_part_id: params.payment_part_id,
						charge_transaction_number: r.TransID[0], //This gets fed into the txn_number field when completing the pre-authorized transaction.
					});
				})
			);
		},
		
		//params: An object containing at most one of payment_part_id, payment_id, tenant_account_id, landlord_account_id, or listing_id.
		//        Otherwise, defaults to listing all.
		//Returns a list of payment objects.
		getPaymentPartStatus: (undo, params) =>
			query(`
				SELECT 
					a.payment_part_id,
					a.payment_id,
					a.payment_method_id,
					a.qbo_sub_customer_id,
					a.name AS payment_part_name,
					a.amount AS payment_part_amount,
					a.recurring AS payment_part_recurring,
					a.status AS payment_part_status,
					a.creation_date AS payment_part_creation_date,
					a.preauth_date AS payment_part_preauth_date,
					a.charge_date AS payment_part_charge_date,
					a.charged_date AS payment_part_charged_date,
					a.accepted_date AS payment_part_accepted_date,
					a.charge_transaction_number,
					b.payment_id,
					b.listing_id,
					b.amount as payment_total,
					b.recurring,
					b.due_on,
					b.deposit_cheque_id,
					b.deposit_direct_id,
					c.payment_method_id,
					c.moneris_vault_token,
					c.masked_pan AS tenant_cc_masked_pan,
					c.expdate AS tenant_cc_expdate,
					d.id AS tenant_account_id,
					d.creation_date AS tenant_creation_date,
					d.email AS tenant_email,
					d.email_verified AS tenant_email_verified,
					d.name AS tenant_username,
					d.legal_name AS tenant_legal_name,
					d.qbo_vendor_id AS tenant_qbo_vendor_id,
					d.preferred_payment_method_id AS tenant_preferred_payment_method_id,
					d.preferred_deposit_method_id AS tenant_preferred_deposit_method_id,
					e.id AS landlord_account_id,
					e.creation_date AS landlord_creation_date,
					e.email AS landlord_email,
					e.email_verified AS landlord_email_verified,
					e.name AS landlord_username,
					e.legal_name AS landlord_legal_name,
					e.qbo_vendor_id AS landlord_qbo_vendor_id,
					e.preferred_payment_method_id AS landlord_preferred_payment_method_id,
					e.preferred_deposit_method_id AS landlord_preferred_deposit_method_id,
					f.id AS listing_id,
					f.creation_date AS listing_creation_date,
					f.modification_date AS listing_modification_date,
					f.monthly_rent AS listing_monthly_rent,
					f.listing_title,
					f.listing_description_summary,
					f.location AS listing_location,
					f.qbo_customer_id,
					g.modification_date AS listing_address_modification_date,
					g.address AS listing_address,
					g.city AS listing_city,
					g.province AS listing_province,
					g.postal_code AS listing_postal_code,
					h.picture_id,
					i.deposit_cheque_id, 
					j.deposit_direct_id,
					COALESCE(i.display_name, j.display_name) AS deposit_name,
					COALESCE(i.legal_name, j.legal_name) AS deposit_legal_name,
					COALESCE(
						COALESCE(i.modification_date, i.creation_date),
						COALESCE(j.modification_date, j.creation_date)
					) AS deposit_modification_date,
					i.address AS deposit_address,
					i.suite AS deposit_suite,
					i.city AS deposit_city,
					i.province AS deposit_province,
					i.postal_code AS deposit_postal_code,
					j.transit_number AS deposit_transit_number,
					j.institution_number AS deposit_institution_number,
					j.account_number AS deposit_account_number
				FROM 
					payment_parts AS a,
					payments AS b
					LEFT JOIN deposit_chequing i
						ON i.deposit_cheque_id = b.deposit_cheque_id
					LEFT JOIN deposit_direct j
						ON j.deposit_direct_id = b.deposit_direct_id,
					payment_methods as c,
					accounts as d, #tenant
					accounts as e, #landlord
					listing_primary_info AS f
                    LEFT JOIN listing_pictures h
						ON h.id = f.id,
					listing_address AS g
				WHERE
					b.payment_id = a.payment_id
					AND c.payment_method_id = a.payment_method_id
					AND d.id = c.account_id
					AND e.id = f.owner_account_id
					AND f.id = b.listing_id
					AND g.id = f.id
					${params.payment_part_id ? `AND a.payment_part_id = :payment_part_id` : ``}
					${params.payment_id ? `AND b.payment_id = :payment_id` : ``}
					${params.tenant_account_id ? `AND d.id = :tenant_account_id` : ``}
					${params.landlord_account_id ? `AND e.id = :landlord_account_id` : ``}
					${params.listing_id ? `AND f.id = :listing_id` : ``}
				ORDER BY a.creation_date DESC
				LIMIT 100
			`, params)
			.spread(r=>r),
	},
	
	
	
	listing: {
		getOrCreateWithQboByAddress: (undo, params) => {
			assertObjShape({
				owner: 'id',
				address: 'strlen',
				suite: false,
				city: 'strlen',
				province: 'strlen',
				postalCode: RegExp.prototype.test.bind(/^[A-Z]\d[A-Z]\d[A-Z]\d$/),
			}, params);
			
			return fns.listing.getorCreateByAddress(undo, params)
			.then(listing => listing.qbo_customer_id 
				? listing 
				: fns.listing.registerPropertyWithQBO(undo, listing)
					.then(idPair => listing.qbo_customer_id = idPair.qboId)
					.then(()=>listing) );
		},
		
		getorCreateByAddress: (undo, params) => {
			assertObjShape({
				owner: false, //If owner is supplied, limit search to his properties.
				address: 'strlen',
				suite: false,
				city: 'strlen',
				province: 'strlen',
			}, params);
			
			return query(`
					SELECT a.id AS listing_id, a.*, b.*
					FROM listing_primary_info AS a,
					     listing_address AS b
					WHERE a.id = b.id
						${params.owner ? `AND a.owner_account_id = :owner` : ``}
						${params.suite ? `AND a.unit_number = :suite` : ``}
						AND b.address = :address
						AND b.city = :city
						AND b.province = :province
					ORDER BY creation_date DESC
				`, params)
			.spread(rows => {
				log.info(`get or create by address found`, { existing_properties:rows.length });
				
				if (rows.length === 0) { return fns.listing.create(undo, params); }
				if (rows.length === 1) { return rows[0]; }
				
				rows = rows.filter(row => row.unit_number === params.suite);
				if (rows.length === 0) { return fns.listing.create(undo, params); }
				if (rows.length === 1) { return rows[0]; }
				
				return rows[0]; //Use the most recently created property if address is truly ambiguous.
			});
		},
		
		registerPropertyWithQBO: (undo, params) => {
			assertObjShape({
				id: 'id', //listing id
				listing_title: 'strlen',
			}, params);
			
			return getQbo().then(qbo=>qbo.createCustomerAsync({
				DisplayName: `${conf.qbo.devPrefix}${params.listing_title.slice(0,100-23)} (${params.id})`, 
				//.replace('"', '“').replace(':', '꞉'), //"Account.Name attribute must not contain double quotes (") or colon (:)." -https://developer.intuit.com/docs/api/accounting/account
				Notes: `Link: https://cityecho.ca/property?id=${params.id}\n`,
			}))
			.then(r=>{
				log.info('created property', r);
				undo.push(()=>{ throw new Error('undo register property with qbo not implemented'); });
				
				const idPair = {
					id: params.id,
					qboId: r.Id,
				};
				
				return query(`
					UPDATE listing_primary_info 
					SET qbo_customer_id = :qboId
					WHERE id = :id
						AND qbo_customer_id IS NULL;
				`, idPair)
				.then(ensureRowsAffected)
				.then(()=>undo.push(()=>{ throw new Error('undo note property registration with qbo not implemented'); }))
				.then(()=>idPair);
			})
			.catch(e=>{
				log.info('errored creating property', e);
				throw e;
			});
		},
		
		create: (undo, params) => {
			params.postal_code = params.postal_code || params.postalCode;
			
			assertObjShape({
				owner_account_id: params.owner ? false : 'id',
				owner: params.owner_account_id ? false : 'id',
				address: 'strlen',
				unit_number: false,
				suite: false,
				city: 'strlen',
				province: 'strlen',
				postal_code: RegExp.prototype.test.bind(/^[A-Z]\d[A-Z]\d[A-Z]\d$/),
			}, params);
			
			//optional parameters
			params.location && assertLatLong(params.location);
			params.location = params.location || null;
			
			params.type_of_rental = params.type_of_rental || null;
			params.listing_title = params.listing_title || `rental at ${params.address}`;
			params.monthly_rent = params.monthly_rent || null;
			params.location = params.location || null;
			params.image = params.image || null;
			
			params.address = params.address || null;
			params.city = params.city || null;
			params.province = params.province || null;
			params.postal_code && assertObjShape({ postal_code:RegExp.prototype.test.bind(/^[A-Z]\d[A-Z]\d[A-Z]\d$/) }, params);
			params.postal_code = params.postal_code || null;
			
			//generated parameters
			params.id = newDatabaseId();
			params.owner_account_id = params.owner_account_id || params.owner;
			params.unit_number = params.unit_number || params.suite || null;
			
			var initialRowsCreated = false;
			return query(`
				INSERT INTO listing_primary_info
					(id,  owner_account_id, listing_title,  monthly_rent,  type_of_rental,  unit_number
					${params.location ? `, location` : ``})
				VALUES
					(:id, :owner_account_id, :listing_title, :monthly_rent, :type_of_rental, :unit_number
					${params.location ? `, ST_GeomFromText('POINT(${parseFloat(params.location.x)} ${parseFloat(params.location.y)})')` : ``} );
			`, params)
			.then(ensureRowsAffected)
			.then(()=>Promise.all([
				query(`
					INSERT INTO listing_application_documents (id) VALUES (:id);
				`, params),
				query(`
					INSERT INTO listing_house_rules (id) VALUES (:id);
				`, params),
				query(`
					INSERT INTO listing_lease_terms (id) VALUES (:id);
				`, params),
				query(`
					INSERT INTO listing_amenities (id) VALUES (:id);
				`, params),
				query(`
					INSERT INTO listing_address 
						(id,     address,  city,  province,  postal_code) 
					VALUES 
						(:id, :address, :city, :province, :postal_code);
				`, params),
				query(`
					INSERT INTO listing_desc (id) VALUES (:id);
				`, params),
				//fns.listing.addPicture(undo, {id:params.id, image:params.image}),
			]))
			.then(()=>params);
		},
		
		addPicture: (undo, params) => {
			throw new Error('TODO: adding pictures is not yet supported by this method');
			//Should be a *proper* reimplementation of data-server.node.js:addPropertyPicture(), not just a port here. That function has some issues, such as not handling EXIF rotation data. Let's do it right with a library this time.
		},
	},
};