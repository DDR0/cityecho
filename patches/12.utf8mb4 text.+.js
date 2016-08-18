/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";

action = ()=>Promise.resolve()
//run manually .then(()=>psExec(`alter database CityEcho character set = utf8mb4 collate = utf8mb4_unicode_ci;`))
.then(()=>psExec(`set FOREIGN_KEY_CHECKS=0;`))
.then(()=>psExec(`alter table listing_address convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table listing_amenities convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table listing_desc convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table listing_house_rules convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table listing_lease_terms convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table listing_primary_info convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table patch_version convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table property_searches convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table quickbooks_authentication convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`alter table rent_o_pedia_emails convert to character set utf8mb4 collate utf8mb4_unicode_ci;`))
.then(()=>psExec(`
	alter table listing_address 
		modify address varchar(500) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify city varchar(200) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify province varchar(200) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify postal_code varchar(50) character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(`	
	alter table listing_amenities 
		modify furnishings varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify laundry varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify parking_type varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify heating_type varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify cooling_type varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify kitchen_type varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify other_amenities varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(` #listing_application_documents needs no modification
	alter table listing_desc 
		modify listing_description_full text character set utf8mb4 collate utf8mb4_unicode_ci,
		modify square_feet_breakdown varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify listing_condition varchar(50) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify near varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(`
	alter table listing_house_rules 
		modify pets_allowed char(5) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify noise_level varchar(50) character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(`
	alter table listing_lease_terms 
		modify utility char(12) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify included_in_rent varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify included_in_rent_other varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify security_deposit_currency char(5) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify pet_deposit_currency char(5) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify move_in_fee_currency char(5) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify other_fees_currency char(5) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify other_fees_description varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify coapply char(7) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify special_discount varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(`
	alter table listing_primary_info #listing_pictures needs no modification
		modify 3rd_party_source varchar(500) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify listing_title varchar(500) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify listing_description_summary text character set utf8mb4 collate utf8mb4_unicode_ci,
		modify monthly_rent_currency char(5) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify type_of_rental varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify type_of_space varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify status_change_target varchar(50) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify management_type varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify unit_number varchar(50) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify showing_times varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify pictures varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(`
	alter table patch_version
		modify md5 char(32) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify name varchar(256) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify revert longtext character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(`
	alter table property_searches
		modify name varchar(255) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify min_monthly_rent_currency char(5) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify max_monthly_rent_currency char(5) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify near varchar(2000) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify parking_type varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify payment_mode char(7) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify self_managed_utilities varchar(50) character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(`
	alter table quickbooks_authentication
		modify consumer_key varchar(256) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify consumer_secret varchar(256) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify oauth_token varchar(256) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify oauth_token_secret varchar(256) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify realm varchar(256) character set utf8mb4 collate utf8mb4_unicode_ci;
`)).then(()=>psExec(`
	alter table rent_o_pedia_emails
		modify email varchar(255) character set utf8mb4 collate utf8mb4_unicode_ci,
		modify type_of_rental varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,  
		modify furnishings varchar(20) character set utf8mb4 collate utf8mb4_unicode_ci,  
		modify listing_condition varchar(50) character set utf8mb4 collate utf8mb4_unicode_ci;
`))
.then(()=>psExec(`set FOREIGN_KEY_CHECKS=1;`));