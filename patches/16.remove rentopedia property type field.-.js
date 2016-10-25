/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>(Promise.resolve(`
`)).then(()=>psExec(`
	alter table rent_o_pedia_emails
		add type_of_rental varchar(20)
		after half_bathrooms;
`)).then(()=>psExec(`
	alter table rent_o_pedia_last_searches
		add type_of_rental varchar(20)
		after half_bathrooms;
`));