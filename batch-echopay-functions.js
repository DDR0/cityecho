/* eslint-env node, es7 */
//The CityEcho API server state module.
"use strict";

const conf = require('./data-server-config.js');
const stateData = require('./data-server-state.node.js');
const bunyan = require('bunyan');
const Promise = require('bluebird'); Promise.config(conf.bluebird);
const sql = require('mysql2');
const sqlPool = require('mysql2/promise').createPool(conf.db.credentials);
const AWS = conf.developmentMode ? null : require('aws-sdk');
const mailGenerator = new (require('mailgen'))(conf.mailgen);
const QuickBooks = require('node-quickbooks');
const moment = require('moment');
const moneris = require('moneris').bind(0,conf.moneris.credentials);

const log = bunyan.createLogger({
	name: 'ce-batch',
	src: conf.developmentMode,
	serializers: {
		err: bunyan.stdSerializers.err,
		req: bunyan.stdSerializers.req,
	}
});
log.level('debug');



//just abort, the batch has probably hung
process.on('SIGTERM', ()=>{
    process.exit(-1);
});


const dump = (tag,dat)=>dat?
	(log.debug(tag,dat),dat):
	(dat=tag,log.debug(dat),dat);

const assertTruthy = (val,msg)=>{ if(val) return val; else throw new Error(msg||'falsey'); };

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
			
			auth.sandbox = true;
			auth.debugging = true;
			
			_qboObj = Promise.promisifyAll(new QuickBooks(
				auth.consumer_key,
				auth.consumer_secret,
				auth.oauth_token,
				auth.oauth_token_secret,
				auth.realm,
				auth.sandbox,
				auth.debugging ));
			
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















(async function batchFunctions() {
	let errorCount = 0;
	const readEchopay = stateData.startAction().step.echopay;
	
	
	
	//preauth credit card
	//[DIRECT PAYMENT]
	//await Promise.mapSeries(readEchopay.getDueToBePreauthedRentPayments(), async rentPayment => {
	//	const action = stateData.startAction();
	//	try {
	//		return await action.step.echopay.preauthCreditCard(rentPayment);
	//	} catch(e) { 
	//		log.error(e, 'preauthing rent payment');
	//		errorCount++;
	//		action.undo(e);
	//	}
	//});
	
	
	
	//charge credit card
	await Promise.mapSeries(readEchopay.getDueToBeChargedRentPayments(), async rentPayment => {
		const action = stateData.startAction();
		try {
			return await action.step.echopay.purchaseWithCreditCard(rentPayment); //[DIRECT PAYMENT]
		} catch(e) { 
			log.error(e, 'charging rent payment');
			errorCount++;
			action.undo(e);
		}
	});
	
	
	
	sqlPool.end();
	if(errorCount) { log.error(errorCount, 'errors encountered running batch'); }
	return !!errorCount;
})().then(e=>process.exit(-e)); //The event loop seems to never be drained, so call exit explicitly.