/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>psExec(`
	create table newsletter_emails (
		creation_date datetime default current_timestamp,
		email varchar(255) not null,
		verified bool default false
	);
`);