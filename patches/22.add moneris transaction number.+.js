/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";

action = ()=>psExec(`
	ALTER TABLE payment_parts
	ADD COLUMN charge_transaction_number VARCHAR(255)
`);