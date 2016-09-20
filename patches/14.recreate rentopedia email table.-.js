/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>psExec(`drop table if exists rent_o_pedia_emails`)
.then(()=>psExec(`
	create table rent_o_pedia_emails (
		user_id char(20), 
		email varchar(255) not null,
		bedrooms tinyint unsigned,
		full_bathrooms tinyint unsigned,
		half_bathrooms tinyint unsigned, 
		type_of_rental varchar(20),  
		furnishings varchar(20),  
		listing_condition varchar(50),
		
		unique key(email)
	);
`));