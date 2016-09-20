/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>psExec(`drop table rent_o_pedia_emails`)
.then(()=>psExec(`
	create table rent_o_pedia_emails (
		creation_date datetime default current_timestamp,
		user_id char(20) not null, #not necessarily one of our IDs
		email varchar(255) not null,
		rent decimal(7,2),
		rent_currency char(5) not null default "CAD",
		address varchar(255),
		location point,
		bedrooms tinyint unsigned,
		full_bathrooms tinyint unsigned,
		half_bathrooms tinyint unsigned, 
		type_of_rental varchar(20),  
		furnishings varchar(20),  
		targeted_at char(8),
		
		index(user_id),
		index(email)
	);
`));