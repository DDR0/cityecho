/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>(Promise.resolve(`
`)).then(()=>psExec(`
	alter table rent_o_pedia_emails
		add creation_date datetime default current_timestamp
		after user_id;
`));