/* eslint-env node, es6 */
//Config options for the cityecho API.

"use strict";

const conf = exports;
const bunyan = require('bunyan');
const scrypt = require('scrypt');

conf.version = '0.1';

const developmentMode = !!((process.env.CE_ENV||'').indexOf('development')+1);
conf.developmentMode = developmentMode;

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

conf.db = {
	logQueries: false,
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
	}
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

conf.qbo = {
	accessKey: 'zp{hKQ)R8_pfD}X`l(Y|_>A4n', //This goes in the key field on /qbo, where it says "QuickBooks Key".
	callbackKey: `D/KEWaLeAD{'=c*%dQ9}K' '~`, //This is for internal use, for the callback.
	consumerKey: 'qyprdC4vLf1vanTSW046HIT17gXOoX', //Copied from https://developer.intuit.com/v2/ui#/app/appdetail/b7rrkf8bfm/b7rrkf8bj2/development?anchor=development.keys
	consumerSecret: 'FDTXgshYNIHU9GxaoTaIpldAuxalf2nDi1JU4II7', //' ' '
};

conf.scraperKey = 'kYquo Q1LV kGPttb_a1fCqal';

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



conf.adminIds = developmentMode ? [
	'9jkufp3q65di56uxzm0o', //info+dylanlin2008@cityecho.ca
] : [
	'5p7g0s278b4o2g8u7y', //david
	'e3iok04qdr41ffw15c', //dylan
	'mdccoee3sdwyp1mzcp', //katty
	'bz1qkqo4qluqb88ogb', //michael
];



Object.freeze(conf);