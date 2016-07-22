/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>(Promise.resolve(`
`)).then(()=>psExec(`
	alter table listing_address 
		drop foreign key listing_address_ibfk_1, #This was auto-named, the name is fine, but will auto-increment if not explicitly named.
		add constraint listing_address_ibfk_2 
			foreign key(id) references listing_primary_info(id) on delete cascade;
`)).then(()=>psExec(`	
	alter table listing_amenities 
		drop foreign key listing_amenities_ibfk_1,
		add constraint listing_amenities_ibfk_2 
			foreign key(id) references listing_primary_info(id) on delete cascade;
`)).then(()=>psExec(`
	alter table listing_application_documents 
		drop foreign key listing_application_documents_ibfk_1,
		add constraint listing_application_documents_ibfk_2 
			foreign key(id) references listing_primary_info(id) on delete cascade;
`)).then(()=>psExec(`
	alter table listing_desc 
		drop foreign key listing_desc_ibfk_1,
		add constraint listing_desc_ibfk_2 
			foreign key(id) references listing_primary_info(id) on delete cascade;
`)).then(()=>psExec(`
	alter table listing_house_rules 
		drop foreign key listing_house_rules_ibfk_1,
		add constraint listing_house_rules_ibfk_2 
			foreign key(id) references listing_primary_info(id) on delete cascade;
`)).then(()=>psExec(`
	alter table listing_lease_terms 
		drop foreign key listing_lease_terms_ibfk_1,
		add constraint listing_lease_terms_ibfk_2 
			foreign key(id) references listing_primary_info(id) on delete cascade;
`)).then(()=>psExec(`
	alter table listing_pictures 
		drop foreign key listing_pictures_ibfk_1,
		add constraint listing_pictures_ibfk_2 
			foreign key(id) references listing_primary_info(id) on delete cascade;
`));