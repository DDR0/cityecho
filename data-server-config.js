/* eslint-env node, es6 */
//Config options for the cityecho API.

"use strict";

const conf = exports;
const bunyan = require('bunyan');
const scrypt = require('scrypt');

conf.version = '0.1';

const developmentMode = !!((process.env.CE_ENV||'').indexOf('development')+1);
conf.developmentMode = developmentMode;
conf.devPrefix = developmentMode ? '12-' : '', //If in dev mode, this prefixes external names created to avoid duplicates. Duplicates, after being marked inactive, seems to take a while to get removed from the QBO system so you can create another one with the same name. Also useful for repeat runs with Moneris' Vault.

conf.publicHttpPort = 8003;
conf.secretHttpPort = 8005; //used by test_init.frag.node.js
conf.domain = developmentMode ? 'http://localhost:8002' : 'https://cityecho.ca';
conf.accessorDomainWhitelist = [
	/^https?:\/\/cityecho\.in/, 
	/^https?:\/\/cityecho\.ca/, 
	/^https?:\/\/localhost/, 
	/^https?:\/\/24\.85\.31\.226/, 
	/^https?:\/\/174\.6\.132\.180/,
	/^https?:\/\/24\.85\.23\.206/, //DDR's home IP http://24.85.23.206:8002/
	/^https?:\/\/192\.168\./, //Any local IP
	
	/^https?:\/\/.*?\.craigslist\.ca/, //For the web scraper.
	/^https?:\/\/renthello\.com/,
	/^https?:\/\/www\.kijiji\.ca/,
	/^https?:\/\/www\.padmapper\.com/,
	
	/^https:\/\/appcenter\.intuit\.com\/Connect\//, //Allow QBO to call back to us to authenticate.
];

conf.socketio = developmentMode ? {
	transports: ['websocket']
} : {
};

conf.bunyan = {
	name: 'ce-api',
	src: conf.developmentMode,
	serializers: {
		err: bunyan.stdSerializers.err,
		req: bunyan.stdSerializers.req,
	}
};

conf.bluebird = developmentMode ? {
	warnings: true,
	longStackTraces: true,
	monitoring: true,
} : {
	//bluebird defaults are fine in production
};



//Taken from https://github.com/mysqljs/mysql#custom-format - gives us ":word"-style replacement in queries, as was in mysql2 0.12. Modified to throw errors if it can't do the :word replacement.
function dbFormatQuery(query, values) {
	if (!values) return query;
	return query.replace(/\:(\w+)/g, function(_, key) {
		if (Object.prototype.hasOwnProperty.call(values, key)) {
			return this.escape(values[key]);
		} else {
			console.error(`missing key ${key} for query:\n${query}`);
			throw new Error('missingKey');
		}
	}.bind(this));
}

conf.db = {
	logQueries: false,
	logTransactions: true,
	localInstance: developmentMode,
	name: 'CityEcho',
	development: {
		user: 'ce-setup-script',
		password: 'cKGOaaDh69uYURp4aYsmNDbpcbxVgl',
		charset: 'utf8mb4_unicode_ci',  //my.cnf doesn't seem to affect this on Ubuntu.
	},
	localReader: {
		user:'ce-api-reader', 
		password: 'uOk7RHfYzonYnf1tuENuXKgajzJieX',
		charset: 'utf8mb4_unicode_ci', 
	},
	localWriter: {
		user:'ce-api-writer', 
		password: 'hiKB-vx2SDAuN7K--s_Sl6P4QW5m7A',
		charset: 'utf8mb4_unicode_ci', 
	},
	remote: {
		user: 'super',
		password: 'JwsvITBoH3JClaILDlzIomw8MqhfSE',
		host: 'cityecho2.cxv7uvqo0pde.us-west-2.rds.amazonaws.com',
		charset: 'utf8mb4_unicode_ci', 
	},
	credentials: developmentMode ? {
		database: 'CityEcho',
		user:'ce-api-writer', 
		password: 'hiKB-vx2SDAuN7K--s_Sl6P4QW5m7A',
		charset: 'utf8mb4_unicode_ci', 
		queryFormat: dbFormatQuery,
	} : {
		database: 'CityEcho',
		user: 'super',
		password: 'JwsvITBoH3JClaILDlzIomw8MqhfSE',
		host: 'cityecho2.cxv7uvqo0pde.us-west-2.rds.amazonaws.com',
		charset: 'utf8mb4_unicode_ci', 
		queryFormat: dbFormatQuery,
	},
};

conf.jwtSecret = '6T;57U3Q4EOhLr#+:W)0oQX|SSK_N]';

conf.scrypt = {};
conf.scrypt.executionTime = 0.10;
conf.scrypt.paramsObj = scrypt.paramsSync(conf.scrypt.executionTime);

conf.awsConfigPath = '/home/ubuntu/.aws/config';

conf.mailgen = {
	theme: 'default',
	body: {
		signature: `Cheers`, //note: Defaults are on the per-object level, not the per-attribute level.
	},
	product: { //Appears in header and footer of e-mails.
		name: `Your Citeyecho team`,
		link: 'https://cityecho.ca',
		//logo: 'https://cityecho.ca/images/temp-icon-black.png',
		copyright: ` `,
	}
};

//Note: qbo is currently running in SANDBOX MODE, set in the main app in getQbo().
conf.qbo = developmentMode ? {
	accessKey: 'zp{hKQ)R8_pfD}X`l(Y|_>A4n', //This goes in the key field on /qbo, where it says "QuickBooks Key".
	callbackKey: `D/KEWaLeAD{'=c*%dQ9}K' '~`, //This is for internal use, for the callback.
	consumerKey: 'qyprdC4vLf1vanTSW046HIT17gXOoX', //from https://developer.intuit.com/v2/ui#/app/appdetail/b7rrkf8bfm/b7rrkf8bj2/development?anchor=development.keys
	consumerSecret: 'FDTXgshYNIHU9GxaoTaIpldAuxalf2nDi1JU4II7', //' ' '
	devPrefix: conf.devPrefix,
	sandbox: true,
	debugging: true,
} : {
	accessKey: ',:@W4>v1E#1f$su{75T6',
	callbackKey: 'p;mV.)|uV+mUsU#@EJ-6',
	consumerKey: 'qyprdKkioSmEVx1GPxXaegqK1xIX7N', //from https://developer.intuit.com/v2/ui#/app/appdetail/b7rrkf8bfm/b7rrkf8bj2/production
	consumerSecret: 'pyCEgTIvg1z96nCcospjFVJ7VoD6b2xHWA5WT4CN', //' ' '
	devPrefix: conf.devPrefix,
	sandbox: false,
	debugging: false,
};

conf.scraperKey = 'kYquo Q1LV kGPttb_a1fCqal';

conf.moneris = {};
conf.moneris.credentials = developmentMode ? { //HPPtoken/index.php?id=… needs to be filled in too, in the JS.
	store_id: 'store2',
	api_token: 'yesguy',
	test: true,
	debug_xml: true,
} : {
	store_id: 'monca89803',
	api_token: 'd1BAYvQ9s1JatJC2wvCK', //from https://www3.moneris.com/mpg/admin/storeinfo/index.php
	country_code: 'CA',
	test: false,
	debug_xml: true,
};

conf.adminIds = developmentMode ? [
	'9jkufp3q65di56uxzm0o', //info+dylanlin2008@cityecho.ca
] : [
	'5p7g0s278b4o2g8u7y', //david
	'e3iok04qdr41ffw15c', //dylan
	'mdccoee3sdwyp1mzcp', //katty
	'bz1qkqo4qluqb88ogb', //michael
];



conf.individuallySettableFields = { //proto must be null or else built-in objects would be allowed to be looked up
	__proto__: null,
	'account': {
		__proto__: null,
		'name':  'accounts',
		'email': 'accounts',
	},
	'listing': {
		__proto__: null,
		'3rd_party_source':            'listing_primary_info',
		'creation_date':               'listing_primary_info',
		'listing_title':               'listing_primary_info',
		'listing_description_summary': 'listing_primary_info',
		'monthly_rent':                'listing_primary_info',
		'monthly_rent_currency':       'listing_primary_info',
		'location':                    'listing_primary_info',
		'type_of_rental':              'listing_primary_info',
		'type_of_space':               'listing_primary_info',
		'available_not_taken':         'listing_primary_info',
		'available_on':                'listing_primary_info',
		'available_until':             'listing_primary_info',
		'for_sale':                    'listing_primary_info',
		'status_change_date':          'listing_primary_info',
		'status_change_target':        'listing_primary_info',
		'management_type':             'listing_primary_info',
		'floor_number':                'listing_primary_info',
		'unit_number':                 'listing_primary_info',
		'showing_times':               'listing_primary_info',
		'listing_description_full':    'listing_desc',
		'square_feet':                 'listing_desc',
		'square_feet_breakdown':       'listing_desc',
		'year_built':                  'listing_desc',
		'listing_condition':           'listing_desc',
		'smart_home':                  'listing_desc',
		'green_building':              'listing_desc',
		'near':                        'listing_desc',
		'address':                     'listing_address',
		'city':                        'listing_address',
		'province':                    'listing_address',
		'postal_code':                 'listing_address',
		'furnishings':                 'listing_amenities',
		'laundry':                     'listing_amenities',
		'parking_spots':               'listing_amenities',
		'parking_type':                'listing_amenities',
		'storage':                     'listing_amenities',
		'heating_type':                'listing_amenities',
		'cooling_type':                'listing_amenities',
		'kitchen_type':                'listing_amenities',
		'bedrooms':                    'listing_amenities',
		'home_office':                 'listing_amenities',
		'full_bathrooms':              'listing_amenities',
		'half_bathrooms':              'listing_amenities',
		'shared_bathroom':             'listing_amenities',
		'bathtub':                     'listing_amenities',
		'fireplace':                   'listing_amenities',
		'dishwasher':                  'listing_amenities',
		'gym':                         'listing_amenities',
		'pool':                        'listing_amenities',
		'hot_tub':                     'listing_amenities',
		'yard':                        'listing_amenities',
		'patio':                       'listing_amenities',
		'balcony':                     'listing_amenities',
		'wheelchair_accessible':       'listing_amenities',
		'other_amenities':             'listing_amenities',
		'lease_length_months_min':     'listing_lease_terms',
		'lease_length_months_max':     'listing_lease_terms',
		'utility':                     'listing_lease_terms',
		'included_in_rent':            'listing_lease_terms',
		'included_in_rent_other':      'listing_lease_terms',
		'security_deposit':            'listing_lease_terms',
		'security_deposit_currency':   'listing_lease_terms',
		'pet_deposit':                 'listing_lease_terms',
		'pet_deposit_currency':        'listing_lease_terms',
		'move_in_fee':                 'listing_lease_terms',
		'move_in_fee_currency':        'listing_lease_terms',
		'other_fees':                  'listing_lease_terms',
		'other_fees_currency':         'listing_lease_terms',
		'other_fees_description':      'listing_lease_terms',
		'payment_echopay':             'listing_lease_terms',
		'payment_manual':              'listing_lease_terms',
		'payment_echopay_id':          'listing_lease_terms',
		'coapply':                     'listing_lease_terms',
		'telecom_wifi':                'listing_lease_terms',
		'telecom_cable':               'listing_lease_terms',
		'special_discount':            'listing_lease_terms',
		'special_discount_expires':    'listing_lease_terms',
		'pets_allowed':                'listing_house_rules',
		'smoking_allowed_inside':      'listing_house_rules',
		'roommate_ok':                 'listing_house_rules',
		'sublease_ok':                 'listing_house_rules',
		'airbnb_ok':                   'listing_house_rules',
		'parties_ok':                  'listing_house_rules',
		'noise_level':                 'listing_house_rules',
		'seniors_only':                'listing_house_rules',
		'tenant_resume':               'listing_application_documents',
		'id_copy':                     'listing_application_documents',
		'personal_references':         'listing_application_documents',
		'credit_report':               'listing_application_documents',
		'letter_of_employment':        'listing_application_documents',
		'pay_stub':                    'listing_application_documents',
		'tenant_insurance':            'listing_application_documents',
	},
	'property_search': {
		__proto__: null,
		'name':                      'property_searches',
		'start_date':                'property_searches',
		'end_date':                  'property_searches',
		'bedrooms':                  'property_searches',
		'full_bathrooms':            'property_searches',
		'half_bathrooms':            'property_searches',
		'space_house':               'property_searches',
		'space_apartment':           'property_searches',
		'space_townhouse':           'property_searches',
		'min_monthly_rent':          'property_searches',
		'min_monthly_rent_currency': 'property_searches',
		'max_monthly_rent':          'property_searches',
		'max_monthly_rent_currency': 'property_searches',
		'bldg_apartment':            'property_searches',
		'bldg_townhouse':            'property_searches',
		'bldg_house':                'property_searches',
		'unfurnished':               'property_searches',
		'partly_furnished':          'property_searches',
		'fully_furnished':           'property_searches',
		'near':                      'property_searches',
		'parking_spots':             'property_searches',
		'parking_type':              'property_searches',
		'laundry':                   'property_searches',
		'dishwasher':                'property_searches',
		'yard':                      'property_searches',
		'kitchen':                   'property_searches',
		'fireplace':                 'property_searches',
		'gym':                       'property_searches',
		'pool':                      'property_searches',
		'hot_tub':                   'property_searches',
		'patio_or_balcony':          'property_searches',
		'pets_allowed':              'property_searches',
		'home_office':               'property_searches',
		'roommate_ok':               'property_searches',
		'wheelchair_accessible':     'property_searches',
		'telecom_wifi':              'property_searches',
		'airbnb_ok':                 'property_searches',
		'parties_ok':                'property_searches',
		'smart_home':                'property_searches',
		'green_building':            'property_searches',
		'professional_manager':      'property_searches',
		'professional_caretaker':    'property_searches',
		'seniors_only':              'property_searches',
		'lease_length_months':       'property_searches',
		'payment_mode':              'property_searches',
		'self_managed_utilities':    'property_searches',
		'all_inclusive_rent':        'property_searches',
		'split_rent_payment':        'property_searches',
		'special_discount':          'property_searches',
		'rent_includes_wifi':        'property_searches',
		'rent_includes_hot_water':   'property_searches',
		'rent_includes_heating':     'property_searches',
		'rent_includes_gas':         'property_searches',
		'rent_includes_electricity': 'property_searches',
	},
};



conf.moneris.financialResponseCodes = { //{royalBankCode: {"description", [isoCodes]}
	"null":{description:"logic error, not sent for approval",                isoCodes:[]},
	"000": {description:"Approved, account balances included",               isoCodes:["00"]},
	"001": {description:"Approved, account balances not included",           isoCodes:["00", "10"]},
	"002": {description:"Approved, country club",                            isoCodes:["00"]},
	"003": {description:"Approved, maybe more ID",                           isoCodes:["00"]},
	"004": {description:"Approved, pending ID (sign paper draft)",           isoCodes:["00", "08"]},
	"005": {description:"Approved, blind",                                   isoCodes:["00"]},
	"006": {description:"Approved, VIP",                                     isoCodes:["00"]},
	"007": {description:"Approved, administrative transaction",              isoCodes:["00"]},
	"008": {description:"Approved, national NEG file hit",                   isoCodes:["00"]},
	"009": {description:"Approved, commercial",                              isoCodes:["00"]},
	"023": {description:"Amex - credit approval",                            isoCodes:["43"]},
	"024": {description:"Amex 77 - credit approval",                         isoCodes:["77"]},
	"025": {description:"Amex - credit approval",                            isoCodes:["00"]},
	"026": {description:"Amex - credit approval",                            isoCodes:["03"]},
	"027": {description:"Credit card approval",                              isoCodes:["00", "01", "85"]},
	"028": {description:"VIP Credit Approved",                               isoCodes:["04", "11"]},
	"029": {description:"Credit Response Acknowledgement",                   isoCodes:["21", "76", "77"]},
	"050": {description:"Decline",                                           isoCodes:["06", "84", "96"]},
	"051": {description:"Expired Card",                                      isoCodes:["54"]},
	"052": {description:"PIN retries exceeded",                              isoCodes:["75"]},
	"053": {description:"No sharing",                                        isoCodes:["58"]},
	"054": {description:"No security module",                                isoCodes:["96"]},
	"055": {description:"Invalid transaction",                               isoCodes:["40"]},
	"056": {description:"No Support",                                        isoCodes:["40"]},
	"057": {description:"Lost or stolen card",                               isoCodes:["62"]},
	"058": {description:"Invalid status",                                    isoCodes:["62"]},
	"059": {description:"Restricted Card",                                   isoCodes:["62"]},
	"060": {description:"No Chequing/Savings account",                       isoCodes:["52", "53", "78"]},
	"061": {description:"No PBF",                                            isoCodes:["56"]},
	"062": {description:"PBF update error",                                  isoCodes:["96"]},
	"063": {description:"Invalid authorization type",                        isoCodes:["96"]},
	"064": {description:"Bad Track 2",                                       isoCodes:["14"]},
	"065": {description:"Adjustment not allowed",                            isoCodes:["RA"]},
	"066": {description:"Invalid credit card advance increment",             isoCodes:["96"]},
	"067": {description:"Invalid transaction date",                          isoCodes:["77"]},
	"068": {description:"PTLF error",                                        isoCodes:["96"]},
	"069": {description:"Bad message error",                                 isoCodes:["06"]},
	"070": {description:"No IDF",                                            isoCodes:["92"]},
	"071": {description:"Invalid route authorization",                       isoCodes:["92"]},
	"072": {description:"Card on National NEG file",                         isoCodes:["96"]},
	"073": {description:"Invalid route service (destination)",               isoCodes:["92"]},
	"074": {description:"Unable to authorize",                               isoCodes:["63", "83", "86", "91"]},
	"075": {description:"Invalid PAN length",                                isoCodes:["14"]},
	"076": {description:"Low funds",                                         isoCodes:["51"]},
	"077": {description:"Pre-auth full",                                     isoCodes:["61"]},
	"078": {description:"Duplicate transaction",                             isoCodes:["09", "94"]},
	"079": {description:"Maximum online refund reached",                     isoCodes:["61"]},
	"080": {description:"Maximum offline refund reached",                    isoCodes:["61"]},
	"081": {description:"Maximum credit per refund reached",                 isoCodes:["61"]},
	"082": {description:"Number of times used exceeded",                     isoCodes:["65"]},
	"083": {description:"Maximum refund credit reached",                     isoCodes:["61"]},
	"084": {description:"Duplicate transaction",                             isoCodes:["96"]},
	"085": {description:"Inquiry not allowed",                               isoCodes:["40"]},
	"086": {description:"Over floor limit",                                  isoCodes:["96"]},
	"087": {description:"Maximum number of refund credit by retailer",       isoCodes:["Q7"]},
	"088": {description:"Place call",                                        isoCodes:["96"]},
	"089": {description:"CAF status inactive or closed",                     isoCodes:["62"]},
	"090": {description:"Referral file full",                                isoCodes:["96"]},
	"091": {description:"NEG file problem",                                  isoCodes:["96"]},
	"092": {description:"Advance less than minimum",                         isoCodes:["Q7"]},
	"093": {description:"Delinquent",                                        isoCodes:["96"]},
	"094": {description:"Over table limit",                                  isoCodes:["96"]},
	"095": {description:"Amount over maximum",                               isoCodes:["61"]},
	"096": {description:"PIN required",                                      isoCodes:["82"]},
	"097": {description:"Mod 10 check failure",                              isoCodes:["14"]},
	"098": {description:"Force Post",                                        isoCodes:["96"]},
	"099": {description:"Bad PBF",                                           isoCodes:["14"]},
	"100": {description:"Unable to process transaction",                     isoCodes:["91"]},
	"101": {description:"Place call",                                        isoCodes:["102", "96"]},
	"103": {description:"NEG file problem",                                  isoCodes:["96"]},
	"104": {description:"CAF problem",                                       isoCodes:["96"]},
	"105": {description:"Card not supported",                                isoCodes:["57"]},
	"106": {description:"Amount over maximum",                               isoCodes:["Q7"]},
	"107": {description:"Over daily limit",                                  isoCodes:["65"]},
	"108": {description:"CAF Problem",                                       isoCodes:["96"]},
	"109": {description:"Advance less than minimum",                         isoCodes:["Q7"]},
	"110": {description:"Number of times used exceeded",                     isoCodes:["65"]},
	"111": {description:"Delinquent",                                        isoCodes:["96"]},
	"112": {description:"Over table limit",                                  isoCodes:["96"]},
	"113": {description:"Timeout",                                           isoCodes:["68", "96"]},
	"115": {description:"PTLF error",                                        isoCodes:["96"]},
	"121": {description:"Administration file problem",                       isoCodes:["96"]},
	"122": {description:"Unable to validate PIN: security module down",      isoCodes:["81"]},
	"150": {description:"Merchant not on file",                              isoCodes:["06"]},
	"200": {description:"Invalid account",                                   isoCodes:["06", "52", "53"]},
	"201": {description:"Incorrect",                                         isoCodes:["55"]},
	"202": {description:"Advance less than minimum",                         isoCodes:["13"]},
	"203": {description:"Administrative card needed",                        isoCodes:["96"]},
	"204": {description:"Amount over maximum",                               isoCodes:["Q7"]},
	"205": {description:"Invalid Advance amount",                            isoCodes:["13"]},
	"206": {description:"CAF not found",                                     isoCodes:["56"]},
	"207": {description:"Invalid transaction date",                          isoCodes:["77"]},
	"208": {description:"Invalid expiration date",                           isoCodes:["06"]},
	"209": {description:"Invalid transaction code",                          isoCodes:["12"]},
	"210": {description:"PIN key sync error",                                isoCodes:["87"]},
	"212": {description:"Destination not available",                         isoCodes:["91"]},
	"251": {description:"Error on cash amount",                              isoCodes:["13"]},
	"252": {description:"Debit not supported",                               isoCodes:["40"]},
	"426": {description:"AMEX - Denial",                                     isoCodes:["02"]},
	"427": {description:"AMEX - Invalid merchant",                           isoCodes:["07"]},
	"429": {description:"AMEX - Account error",                              isoCodes:["09"]},
	"430": {description:"AMEX - Expired card",                               isoCodes:["10"]},
	"431": {description:"AMEX - Call Amex",                                  isoCodes:["11"]},
	"434": {description:"AMEX - Call 03 (Note: Invalid CVD)",                isoCodes:["15"]},
	"435": {description:"AMEX - System down",                                isoCodes:["16"]},
	"436": {description:"AMEX - Call 05",                                    isoCodes:["19"]},
	"437": {description:"AMEX - Declined",                                   isoCodes:["42"]},
	"438": {description:"AMEX - Declined",                                   isoCodes:["50"]},
	"439": {description:"AMEX - Service error",                              isoCodes:["51"]},
	"440": {description:"AMEX - Call Amex",                                  isoCodes:["53"]},
	"441": {description:"AMEX - Amount error",                               isoCodes:["0A"]},
	"475": {description:"CREDIT CARD - Invalid expiration date",             isoCodes:["06"]},
	"476": {description:"CREDIT CARD - Invalid transaction, rejected",       isoCodes:["03", "12", "13", "15", "19", "77", "91", "96"]},
	"477": {description:"CREDIT CARD - Refer Call",                          isoCodes:["14"]},
	"478": {description:"CREDIT CARD - Decline, Pick up card",               isoCodes:["41"]},
	"479": {description:"CREDIT CARD - Decline, Pick up card",               isoCodes:["04", "42"]},
	"480": {description:"CREDIT CARD - Decline, Pick up card",               isoCodes:["07", "43"]},
	"481": {description:"CREDIT CARD - Decline",                             isoCodes:["05", "50", "51", "57", "58", "62", "65", "80", "93"]},
	"482": {description:"CREDIT CARD - Expired Card",                        isoCodes:["54"]},
	"483": {description:"CREDIT CARD - Refer",                               isoCodes:["01", "60", "61"]},
	"484": {description:"CREDIT CARD - Expired card - refer",                isoCodes:["02", "69"]},
	"485": {description:"CREDIT CARD - Not authorized",                      isoCodes:["78"]},
	"486": {description:"CREDIT CARD - CVV Cryptographic error",             isoCodes:["81"]},
	"487": {description:"CREDIT CARD - Invalid CVV",                         isoCodes:["82"]},
	"489": {description:"CREDIT CARD - Invalid CVV",                         isoCodes:["84"]},
	"490": {description:"CREDIT CARD - Invalid CVV",                         isoCodes:["85"]},
	"800": {description:"Bad format",                                        isoCodes:["06"]},
	"801": {description:"Bad data",                                          isoCodes:["06"]},
	"802": {description:"Invalid Clerk ID",                                  isoCodes:["06"]},
	"809": {description:"Bad close",                                         isoCodes:["57"]},
	"810": {description:"System timeout",                                    isoCodes:["68"]},
	"811": {description:"System error",                                      isoCodes:["96"]},
	"821": {description:"Bad response length",                               isoCodes:["58"]},
	"877": {description:"Invalid PIN block",                                 isoCodes:["81"]},
	"878": {description:"PIN length error",                                  isoCodes:["82"]},
	"880": {description:"Final packet of a multi-packet transaction",        isoCodes:[]},
	"881": {description:"Intermediate packet of a multi-packet transaction", isoCodes:[]},
	"889": {description:"MAC key sync error",                                isoCodes:["88"]},
	"898": {description:"Bad MAC value",                                     isoCodes:["63"]},
	"899": {description:"Bad sequence number - resend transaction",          isoCodes:["84"]},
	"900": {description:"Capture - PIN Tries Exceeded",                      isoCodes:["75"]},
	"901": {description:"Capture - Expired Card",                            isoCodes:["54"]},
	"902": {description:"Capture - NEG Capture",                             isoCodes:["05"]},
	"903": {description:"Capture - CAF Status 3",                            isoCodes:["05"]},
	"904": {description:"Capture - Advance < Minimum",                       isoCodes:["05"]},
	"905": {description:"Capture - Num Times Used",                          isoCodes:["05"]},
	"906": {description:"Capture - Delinquent",                              isoCodes:["05"]},
	"907": {description:"Capture - Over Limit Table",                        isoCodes:["05"]},
	"908": {description:"Capture - Amount Over Maximum",                     isoCodes:["05"]},
	"909": {description:"Capture - Capture",                                 isoCodes:["05"]},
	"960": {description:"Initialization failure - merchant number mismatch", isoCodes:["00"]},
	"961": {description:"Initialization failure -pinpad mismatch",           isoCodes:["00"]},
	"963": {description:"No match on Poll code",                             isoCodes:["05"]},
	"964": {description:"No match on Concentrator ID",                       isoCodes:["05"]},
	"965": {description:"Invalid software version number",                   isoCodes:["05"]},
	"966": {description:"Duplicate terminal name",                           isoCodes:[]},
	"970": {description:"Terminal/Clerk table full",                         isoCodes:[]},
};



Object.freeze(conf);