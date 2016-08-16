/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>psExec(`
	alter table accounts             modify creation_date datetime not null;
`).then(()=>psExec(`
	alter table listing_primary_info modify creation_date datetime not null;
`)).then(()=>psExec(`
	alter table property_searches    modify creation_date datetime not null;
`));