#!/usr/bin/nodejs
/* eslint-env node */
//Insert a bunch of naughty strings into CE, for testing.

const conf = require('../data-server-config.js');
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




const readline = require('readline');

const rl = readline.createInterface({
  input: fs.createReadStream('blns.txt')
});

rl.on('line', ns => {
	log.info(`inserting ${ns}`);
	pswExec(`
		insert into chat_messages
			(message_id,    chat_id,  type,     viewed_by, text)
		values
			(:newMessageId, :chat_id, :msgType, "[]",      :msg);
	`, {
		newMessageId: newDatabaseId(),
		chat_id: 'jsdw4916bmlobakdet3s',
		msg: ns,
		msgType: 'user message',
	}).then(m => log.info(`inserted ${ns}`));
});