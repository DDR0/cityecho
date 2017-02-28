/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";

action = ()=>(Promise.resolve(`
`)).then(()=>psExec(`
	ALTER TABLE listing_primary_info ADD qbo_customer_id VARCHAR(255);
`)).then(()=>psExec(`
	ALTER TABLE accounts 
		ADD legal_name VARCHAR(255),
		ADD qbo_vendor_id VARCHAR(255);
`)).then(()=>psExec(`
	CREATE TABLE drafts (
		draft_id CHAR(20) NOT NULL,
		type VARCHAR(40),
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		initiator_id CHAR(20) NOT NULL,
		target_id CHAR(20) NOT NULL COMMENT 'The targeted user will become the owner when the draft is finalized.',
		initial_state JSON,
		is_finished BOOL NOT NULL DEFAULT false COMMENT '"Finished" means no more changes can be made.',
		chat_id CHAR(20) NOT NULL,
		PRIMARY KEY (draft_id),
		INDEX fk_drafts_2_idx (chat_id),
		CONSTRAINT fk_drafts_initiator_id_1 FOREIGN KEY (initiator_id) REFERENCES accounts (id),
		CONSTRAINT fk_drafts_target_id_1 FOREIGN KEY (target_id) REFERENCES accounts (id),
		CONSTRAINT fk_drafts_chat_id_1 FOREIGN KEY (chat_id) REFERENCES chats (chat_id)
	);
`)).then(()=>psExec(`
	CREATE TABLE draft_verifiers (
		draft_id CHAR(20) NOT NULL,
		account_id CHAR(20) NOT NULL,
		required BOOL NOT NULL DEFAULT true,
		has_okayed BOOL NOT NULL DEFAULT false,
		INDEX fk_draft_verifiers_1_idx (draft_id),
		CONSTRAINT fk_draft_verifiers_1 FOREIGN KEY (draft_id) REFERENCES drafts (draft_id),
		CONSTRAINT fk_draft_verifiers_2 FOREIGN KEY (account_id) REFERENCES accounts (id)
	);
`)).then(()=>psExec(`
	CREATE TABLE draft_changes (
		draft_id CHAR(20) NOT NULL,
		account_id CHAR(20) NOT NULL,
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		delta JSON NOT NULL,
		INDEX fk_draft_changes_1_idx (draft_id),
		CONSTRAINT fk_draft_changes_1 FOREIGN KEY (draft_id) REFERENCES drafts (draft_id),
		CONSTRAINT fk_draft_changes_2 FOREIGN KEY (account_id) REFERENCES accounts (id)
	);
`)).then(()=>psExec(`
	CREATE TABLE deposit_chequing (
		deposit_cheque_id CHAR(20) NOT NULL,
		account_id CHAR(20) NOT NULL,
		display_name VARCHAR(255) NOT NULL,
		legal_name VARCHAR(255) NOT NULL,
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		modification_date DATETIME ON UPDATE current_timestamp,
		address VARCHAR(1023),
		suite VARCHAR(255),
		city VARCHAR(511),
		province VARCHAR(255),
		postal_code VARCHAR(31),
		PRIMARY KEY (deposit_cheque_id),
		CONSTRAINT fk_deposit_chequing_1 FOREIGN KEY (account_id) REFERENCES accounts (id)
	);
`)).then(()=>psExec(`
	CREATE TABLE deposit_direct (
		deposit_direct_id CHAR(20) NOT NULL,
		account_id CHAR(20) NOT NULL,
		display_name VARCHAR(255) NOT NULL,
		legal_name VARCHAR(255) NOT NULL,
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		modification_date DATETIME ON UPDATE current_timestamp,
		transit_number CHAR(5),
		institution_number CHAR(3),
		account_number VARCHAR(63),
		PRIMARY KEY (deposit_direct_id),
		CONSTRAINT fk_deposit_direct_1 FOREIGN KEY (account_id) REFERENCES accounts (id)
	);
`)).then(()=>psExec(`
	CREATE TABLE payments (
		payment_id CHAR(20) NOT NULL,
		listing_id CHAR(20),
		amount DECIMAL(7,2) NOT NULL,
		amount_currency CHAR(5) NOT NULL DEFAULT 'CAD',
		recurring VARCHAR(255) NOT NULL,
		due_on DATETIME NOT NULL,
		deposit_cheque_id CHAR(20),
		deposit_direct_id CHAR(20),
		PRIMARY KEY (payment_id),
		INDEX index_listing_id_1 (listing_id),
		INDEX fk_payments_1_idx (deposit_cheque_id),
		INDEX fk_payments_2_idx (deposit_direct_id),
		CONSTRAINT fk_payment_1 FOREIGN KEY (listing_id) REFERENCES listing_primary_info (id),
		CONSTRAINT fk_payments_1 FOREIGN KEY (deposit_cheque_id) REFERENCES deposit_chequing (deposit_cheque_id),
		CONSTRAINT fk_payments_2 FOREIGN KEY (deposit_direct_id) REFERENCES deposit_direct (deposit_direct_id)
	);
`)).then(()=>psExec(`
	CREATE TABLE payment_methods (
		payment_method_id CHAR(20) NOT NULL,
		account_id CHAR(20) NOT NULL,
		moneris_vault_token CHAR(25),
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		email VARCHAR(255) COMMENT 'email associated with credit card',
		masked_pan VARCHAR(255) NOT NULL,
		expdate DATE NOT NULL COMMENT 'credit card expiration date from Moneris',
		PRIMARY KEY (payment_method_id),
		CONSTRAINT fk_payment_methods_1 FOREIGN KEY (account_id) REFERENCES accounts (id)
	);
`)).then(()=>psExec(`
	ALTER TABLE accounts
		ADD preferred_payment_method_id CHAR(20),
		ADD CONSTRAINT fk_preferred_payment_method_id_1 FOREIGN KEY (preferred_payment_method_id) REFERENCES payment_methods (payment_method_id);
`)).then(()=>psExec(`
	CREATE TABLE payment_parts (
		payment_part_id CHAR(20) NOT NULL,
		payment_id CHAR(20) NOT NULL,
		payment_method_id CHAR(20) NOT NULL,
		qbo_sub_customer_id VARCHAR(255) NOT NULL,
		name VARCHAR(255) NOT NULL,
		amount DECIMAL(7,2) NOT NULL,
		amount_currency CHAR(5) NOT NULL DEFAULT 'CAD',
		recurring BOOL NOT NULL DEFAULT true,
		status VARCHAR(31) NOT NULL,
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		preauth_date DATETIME,
		charge_date DATETIME,
		charged_date DATETIME,
		accepted_date DATETIME,
		INDEX fk_payment_parts_2_idx (payment_id),
		INDEX fk_payment_parts_1_idx (payment_method_id),
		PRIMARY KEY (payment_part_id),
		CONSTRAINT fk_payment_parts_1 FOREIGN KEY (payment_method_id) REFERENCES payment_methods (payment_method_id),
		CONSTRAINT fk_payment_parts_2 FOREIGN KEY (payment_id) REFERENCES payments (payment_id)
	);
`));