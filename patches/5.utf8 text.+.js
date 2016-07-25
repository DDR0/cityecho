/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>(Promise.resolve(`
`)).then(()=>psExec(`
	alter table listing_address 
		modify address varchar(500) character set utf8,
		modify city varchar(200) character set utf8,
		modify province varchar(200) character set utf8,
		modify postal_code varchar(50) character set utf8;
`)).then(()=>psExec(`	
	alter table listing_amenities 
		modify furnishings varchar(20) character set utf8,
		modify laundry varchar(20) character set utf8,
		modify parking_type varchar(20) character set utf8,
		modify heating_type varchar(20) character set utf8,
		modify cooling_type varchar(20) character set utf8,
		modify kitchen_type varchar(20) character set utf8,
		modify other_amenities varchar(2000) character set utf8;
`)).then(()=>psExec(` #listing_application_documents needs no modification
	alter table listing_desc 
		modify listing_description_full text character set utf8,
		modify square_feet_breakdown varchar(2000) character set utf8,
		modify listing_condition varchar(50) character set utf8,
		modify near varchar(2000) character set utf8;
`)).then(()=>psExec(`
	alter table listing_house_rules 
		modify pets_allowed char(5) character set utf8,
		modify noise_level varchar(50) character set utf8;
`)).then(()=>psExec(`
	alter table listing_lease_terms 
		modify utility char(12) character set utf8,
		modify included_in_rent varchar(2000) character set utf8,
		modify included_in_rent_other varchar(2000) character set utf8,
		modify security_deposit_currency char(5) character set utf8,
		modify pet_deposit_currency char(5) character set utf8,
		modify move_in_fee_currency char(5) character set utf8,
		modify other_fees_currency char(5) character set utf8,
		modify other_fees_description varchar(2000) character set utf8,
		modify coapply char(7) character set utf8,
		modify special_discount varchar(2000) character set utf8;
`)).then(()=>psExec(`
	alter table listing_primary_info #listing_pictures needs no modification
		modify 3rd_party_source varchar(500) character set utf8,
		modify listing_title varchar(500) character set utf8,
		modify listing_description_summary text character set utf8,
		modify monthly_rent_currency char(5) character set utf8,
		modify type_of_rental varchar(20) character set utf8,
		modify type_of_space varchar(20) character set utf8,
		modify status_change_target varchar(50) character set utf8,
		modify management_type varchar(20) character set utf8,
		modify unit_number varchar(50) character set utf8,
		modify showing_times varchar(2000) character set utf8,
		modify pictures varchar(2000) character set utf8;
`)).then(()=>psExec(`
	alter table patch_version
		modify md5 char(32) character set utf8,
		modify name varchar(256) character set utf8,
		modify revert longtext character set utf8;
`)).then(()=>psExec(`
	alter table property_searches
		modify name varchar(255) character set utf8,
		modify min_monthly_rent_currency char(5) character set utf8,
		modify max_monthly_rent_currency char(5) character set utf8,
		modify near varchar(2000) character set utf8,
		modify parking_type varchar(20) character set utf8,
		modify payment_mode char(7) character set utf8,
		modify self_managed_utilities varchar(50) character set utf8;
`)).then(()=>psExec(`
	alter table quickbooks_authentication
		modify consumer_key varchar(256) character set utf8,
		modify consumer_secret varchar(256) character set utf8,
		modify oauth_token varchar(256) character set utf8,
		modify oauth_token_secret varchar(256) character set utf8,
		modify realm varchar(256) character set utf8;
`));