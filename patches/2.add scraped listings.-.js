/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>psExec(`
	alter table listing_primary_info
		drop 3rd_party_source,
		modify owner_account_id char(20) not null
`);