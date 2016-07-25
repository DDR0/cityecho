/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>(Promise.resolve(`
`)).then(()=>psExec(`
	alter table listing_primary_info
		add location_indexed point 
			generated always as (ifnull(location, st_geomFromText('point(0 0)'))) stored 
			comment "Spatial indicies must be not null, but we legitimately have listings we know not where they are too. This column contains the null values converted to 0,0 coordinates." 
			after location;
`)).then(()=>psExec(`
	alter table listing_primary_info
		modify location_indexed point 
			generated always as (ifnull(location, st_geomFromText('point(0 0)'))) stored 
			comment "Spatial indicies must be not null, but we legitimately have listings we know not where they are too. This column contains the null values converted to 0,0 coordinates." 
			not null; #not null must be done as separate step from creation, as the generated column can not provide a default (as it's computed) but also can't be not null without a default value.
`)).then(()=>psExec(`
	alter table listing_primary_info
		add spatial index listing_location (location_indexed);
`));