/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>psExec(`create table quickbooks_authentication (
	consumer_key varchar(256) not null,
	consumer_secret varchar(256) not null,
	oauth_token varchar(256) not null,
	oauth_token_secret varchar(256) not null,
	realm varchar(256) not null
)`);