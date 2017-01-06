/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";

action = ()=>(Promise.resolve(`
`)).then(()=>psExec(`
	CREATE TABLE chats (
		chat_id CHAR(20) NOT NULL,
		created_by CHAR(20),
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		colour CHAR(6) NOT NULL DEFAULT 'ffffff',
		topic VARCHAR(255) NOT NULL,
		picture VARCHAR(255),
		
		PRIMARY KEY (chat_id),
		CONSTRAINT fk_chats_1
			FOREIGN KEY (created_by) REFERENCES accounts(id) ON DELETE SET NULL
	);
`)).then(()=>psExec(`
	CREATE TABLE chat_subscriptions (
		chat_id CHAR(20) NOT NULL,
		user_id CHAR(20) NOT NULL,
		invite_issued_by CHAR(20),
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		accepted BOOL,
		notes TEXT(16384) NOT NULL,
		
		CONSTRAINT fk_chat_subscriptions_1
			FOREIGN KEY (chat_id) REFERENCES chats(chat_id) ON DELETE CASCADE,
		CONSTRAINT fk_chat_subscriptions_2
			FOREIGN KEY (user_id) REFERENCES accounts(id) ON DELETE CASCADE,
		CONSTRAINT fk_chat_subscriptions_3
			FOREIGN KEY (invite_issued_by) REFERENCES accounts(id) ON DELETE SET NULL
	);
`)).then(()=>psExec(`
	CREATE TABLE chat_messages (
		message_id CHAR(20) NOT NULL,
		user_id CHAR(20),
		chat_id CHAR(20) NOT NULL,
		creation_date DATETIME NOT NULL DEFAULT current_timestamp,
		modification_date DATETIME,
		type VARCHAR(45) NOT NULL DEFAULT 'user text',
		viewed_by JSON NOT NULL, #a json list of user_ids who've viewed this message.
		text VARCHAR(2048) NOT NULL,
		
		PRIMARY KEY (message_id),
		CONSTRAINT fk_chat_messages_1
			FOREIGN KEY (chat_id) REFERENCES chats(chat_id) ON DELETE CASCADE,
		CONSTRAINT fk_chat_messages_2
			FOREIGN KEY (user_id) REFERENCES accounts(id) ON DELETE CASCADE,
		FULLTEXT INDEX message_1_idx (text)
		#add indicies for creation_date and creation_date+chat_id?
	);
`))



.then(()=>!conf.developmentMode?Promise.resolve():psQuery(`
	insert into chats
		(chat_id,            created_by,             colour, topic)
	values
		('${dbId('chat0')}', '9jkufp3q65di56uxzm0o', 'ffffff', 'topic 0 🍬'),
		('${dbId('chat1')}', 'jsdw4916bmlobakdet3s', 'ffffff', 'topic 1 🍬'),
		('${dbId('chat2')}', '9jkufp3q65di56uxzm0o', '8ecff1', 'topic 2 🍬'),
		('${dbId('chat3')}', NULL,                   'ffffff', 'topic 3 🍬');
	
	insert into chat_subscriptions
		(chat_id,            user_id,                invite_issued_by,       accepted, notes)
	values
		('${dbId('chat0')}', '9jkufp3q65di56uxzm0o', NULL,                   1,        ''), #user info+dylanlin2008@cityecho.ca
		('${dbId('chat1')}', '9jkufp3q65di56uxzm0o', 'jsdw4916bmlobakdet3s', 1,        'This is a test chat.\nDoes it work?\n🍬'),
		('${dbId('chat2')}', '9jkufp3q65di56uxzm0o', 'jsdw4916bmlobakdet3s', NULL,     ''),
		('${dbId('chat1')}', 'jsdw4916bmlobakdet3s', NULL,                   1,        ''), #user info+michaellee@cityecho.ca
		('${dbId('chat2')}', 'jsdw4916bmlobakdet3s', '9jkufp3q65di56uxzm0o', NULL,     'Long notes are long. Long notes are long. Long notes are long.\nLong notes are long. Long notes are long. Long notes are long.\nLong notes are long. Long notes are long. Long notes are long.\nLong notes are long. Long notes are long. Long notes are long.\nLong notes are long. Long notes are long. Long notes are long.\nLong notes are long. Long notes are long. Long notes are long.\nLong notes are long. Long notes are long. Long notes are long.'),
		('${dbId('chat3')}', 'jsdw4916bmlobakdet3s', '9jkufp3q65di56uxzm0o', 0,        '');
	
	insert into chat_messages
		(message_id,        user_id,                chat_id,            type,           viewed_by,                                         text)
	values
		('${dbId('msg0')}', '9jkufp3q65di56uxzm0o', '${dbId('chat0')}', 'user message', '["9jkufp3q65di56uxzm0o"]',                        "message 0"),
		('${dbId('msg1')}', null                  , '${dbId('chat1')}', 'system info',  '["9jkufp3q65di56uxzm0o","jsdw4916bmlobakdet3s"]', "message 1"),
		('${dbId('msg2')}', '9jkufp3q65di56uxzm0o', '${dbId('chat2')}', 'user message', '["jsdw4916bmlobakdet3s"]',                        "message 2 - what's up? Chatty chatty chat. Lorem ipsum si dolor amet. ☺ Etc."),
		('${dbId('msg3')}', '9jkufp3q65di56uxzm0o', '${dbId('chat3')}', 'system info',  '[]',                                              "message 3"),
		('${dbId('msg4')}', 'jsdw4916bmlobakdet3s', '${dbId('chat2')}', 'user message', '["jsdw4916bmlobakdet3s"]',                        "just some 🍬 testing…");
`, {
	now: new Date(),
	pass1: scrypt.kdfSync('ce1-test', scryptParams),
	pass2: scrypt.kdfSync('ce2-test', scryptParams),
}).catch(e=>
	psExec(`DROP TABLE IF EXISTS chat_messages, chat_subscriptions, chats`)
	.then(()=>{throw e;})
));