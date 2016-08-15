/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>Promise.all([
		['accounts', 'creation_date'],
		['listing_primary_info', 'creation_date'],
		['listing_pictures', 'id'],
		['listing_desc', 'id'],
		['listing_address', 'id'],
		['listing_amenities', 'id'],
		['listing_lease_terms', 'id'],
		['listing_house_rules', 'id'],
		['listing_application_documents', 'id'],
		['property_searches', 'creation_date'],
		['rent_o_pedia_emails', 'user_id'],
	].map(tup => psExec(`
		alter table ${tup[0]}
			add modification_date datetime default current_timestamp on update current_timestamp
			after ${tup[1]};
	`))
);