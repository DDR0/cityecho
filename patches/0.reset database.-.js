/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>Promise.resolve()
.then(()=>con.execute(`drop user 'ce-api-reader'@'localhost'`, ()=>{})) //no drop user if exists in 5.5 - just swallow the error silently
.then(()=>con.execute(`drop user 'ce-api-writer'@'localhost'`, ()=>{}))
.then(()=>psExec(`drop table if exists #Reverse order, need to destroy tables in the order their primary keys are referenced.
	listing_application_documents, listing_house_rules, listing_lease_terms, listing_amenities, listing_address, listing_desc, listing_pictures, listing_primary_info,
	property_searches,
	accounts
`));