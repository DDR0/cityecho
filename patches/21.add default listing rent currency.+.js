/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";

action = ()=>psExec(`
	ALTER TABLE listing_primary_info
	CHANGE COLUMN monthly_rent_currency 
		monthly_rent_currency CHAR(5) DEFAULT 'CAD';`);