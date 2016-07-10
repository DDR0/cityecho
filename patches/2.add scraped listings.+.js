/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>psExec(`
	alter table listing_primary_info
		modify owner_account_id char(20),
		add 3rd_party_source varchar(500) after owner_account_id
`);