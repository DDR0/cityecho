/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>psExec(`
	alter table listing_primary_info
		drop index listing_location;
`)
.catch((e)=>{ console.warn(e); console.warn('Continuing…'); })
.then(()=>psExec(`
	alter table listing_primary_info
		drop location_indexed;
`));