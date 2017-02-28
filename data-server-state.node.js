/* eslint-env node, es6 */
//The CityEcho API server state module.
"use strict";

const conf = require('./data-server-config.js');
const log = require('bunyan').createLogger(conf.bunyan); log.level('debug');
const Promise = require('bluebird'); Promise.config(conf.bluebird);
const sql = require('mysql2');
const sqlPool = require('mysql2/promise').createPool(conf.db.credentials);
const crypto = require('crypto');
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
	
	return Promise.resolve().then(()=>
		sqlPool.getConnection()
		.then(conn => {
			const res = conn.query(query, params||[]);
			conn.release();
			return res;
		})
	);
};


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
		undo: () => Promise.mapSeries(undo),
		revert: e => {
			Promise.mapSeries(undo);
			throw e;
		}
	};
};



const fns = {
	draft: {
		createRentPayment: (undo, params) => {
			assertObjShape({
				tenantId: 'id',
				landlordId: 'id',
				paymentDetails: 'obj',
			}, params);
			
			const draftId = newDatabaseId();
			
			return fns.chat.create(undo, { topic:"rent payment" })
			.then(chatId => query(`
				INSERT INTO drafts 
					(draft_id, type,  initiator_id, target_id, initial_state, chat_id)
				VALUES 
					(:draftId, :type, :initiatorId, :targetId, :initialState, :chatId)
			`, {
				draftId,
				type: 'payment.1',
				initiatorId: params.tenantId,
				targetId: params.landlordId,
				initialState: JSON.stringify(params.paymentDetails),
				chatId,
			}))
			.then(ensureRowsAffected)
			.then(()=>{
				undo.push(()=>{ throw new Error('undo draft create not implemented'); });
			})
			.then(()=>draftId);
		}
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
		//Returns a deposit object, like {type:'cheque', name:'whatever', address:…}
		assertCanCreateCheque: assertObjShape.bind(0, {
			accountId: 'id',
			displayName: false,
			legalName: 'strlen',
			address: 'strlen',
			suite: false,
			city: 'strlen',
			province: 'strlen',
			postalCode: 'strlen',
		}),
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
		}
	}
};