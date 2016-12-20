/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";

DOMContentLoadedPromise.then( () => {
	if(!loggedIn()) { return; } //can't chat if not logged in
	
	const joinChat = () => ce.socket.emit('subscribe', { group:'chat' });
	joinChat(), ce.socket.on('connect', joinChat);
	
	var anchor = document.createElement('div');
	anchor.setAttribute('id', 'quick-chat'); //#quick-chat
	document.body.appendChild(anchor);
	ReactDOM.render(<ChatOverlay/>, anchor);
});



class ChatOverlay extends React.Component {
	static propTypes = {
	}
	
	constructor(props) {
		super(props);
		this.state = { 
			chats: [],
			activatedChats: [],
			chatHistories: {
				//chat_id: [messages]
			},
		};
		
		ce.socket.on('load_subscribed_chats', chats => this.setState({
			activatedChats: ["28r537gei7ntny4esxuv", "9jkufp3q65di56uxzm0o"],
			chats: ce.base.mergeArrays(this.state.chats, chats, 'chat_id')
				.sort(ce.base.sortBy('creation_date')),
		}));
		ce.socket.on('load_chat_history', history => this.setState({
			chatHistories: ce.base.updateMap(
				this.state.chatHistories, 
				history.chat_id, 
				ce.base.mergeArrays(
					(this.state.chatHistories[history.chat_id]||{}).messages||[],
					history.messages,
					'message_id' ) ),
		}));
	}
	
	activateChat = chat_id => 
		this.setState({
			activatedChats: ce.base.mergeArrays([chat_id], this.state.activatedChats),
		})
	deactivateChat = chat_id => 
		this.setState({
			activatedChats: this.state.activatedChats.filter(ac => ac != chat_id),
		});
	
	render = ()=>
		<div>
			{this.state.activatedChats.map((chat_id, chatNum) => 
				<ChatWindow 
					key={chat_id}
					history={this.state.chatHistories[chat_id]} 
					chat={this.state.chats.find(chats => chats.chat_id === chat_id)}
					deactivateChat={this.deactivateChat.bind(0,chat_id)}
					num={chatNum} />
			).reverse()}
			<AllChats 
				chats={this.state.chats}
				activateChat={this.activateChat} />
		</div>
		//{JSON.stringify(this.state.chats.map(c=>c.topic))}
		//{JSON.stringify(this.state.chatHistories)}
}



class AllChats extends React.Component {
	static propTypes = {
		chats: React.PropTypes.array.isRequired,
		activateChat: React.PropTypes.func.isRequired,
	}
	
	constructor(props) {
		super(props);
		this.state = {
			seachString: "",
		};
	}
	
	render = ()=>
		<div>
			<div>
				{this.props.chats.map(chat => 
					<AllChats.Chat 
						key={chat.chat_id} 
						chat={chat} 
						activateChat={this.props.activateChat.bind(0,chat.chat_id)} /> 
				)}
			</div>
			<div className="search">
				<textarea 
					value={this.state.searchString} 
					onChange={event => this.setState({searchString: event.target.value})} />
			</div>
		</div>
	
	static Chat = class Chat extends React.Component {
		static propTypes = {
			chat: React.PropTypes.object.isRequired,
			activateChat: React.PropTypes.func.isRequired,
		}
		
		render = ()=>
			<div style={{backgroundColor:'#'+this.props.chat.colour}} onClick={this.props.activateChat}>
				{this.props.chat.topic}
			</div>
	}
}



class ChatWindow extends React.Component {
	static propTypes = {
		history: React.PropTypes.array,
		chat: React.PropTypes.object.isRequired,
		deactivateChat: React.PropTypes.func.isRequired,
		num: React.PropTypes.number.isRequired,
	}
	
	constructor(props) {
		super(props);
		this.state = {
			textToSend: "",
		};
	}
	
	render = ()=>
		<div className="activeChat" style={{backgroundColor:'#'+this.props.chat.colour}} is num={this.props.num}>{/*"is" technically is suppose to define a custom element, but it has the side-effect of allowing us to set non-dom properties on a dom element. (In this case, for a CSS selector.) React allows custom elements, but it can't know enough to check their properties so it doesn't when it sees the property. Of course, this disables *all* property checking, so it's not a good thing to use heavily.*/}
			<div className="header" >
				<h2>{this.props.chat.topic}</h2>
				<button onClick={this.props.deactivateChat}>×</button>
			</div>
			<div className="history">
				{this.props.history
					? this.props.history.map(message =>
						<ChatWindow.Message 
							key={message.message_id}
							message={message} /> )
					: <ChatWindow.Message message={{
						type: 'temporary',
						text: 'loading…',
					}} />
				}
			</div>
			<div className="compose">
				<span className="feedback" />
				<textarea 
					style={(this.state.textToSend.slice(0,1)==='/' || this.state.textToSend.length>2 && this.state.textToSend.slice(0,1)==='*' && this.state.textToSend.slice(-1)==='*')
							? { fontStyle:'italic' }
							: {} }
					value={this.state.textToSend} 
					onChange={event => this.setState({textToSend: event.target.value})} />
			</div>
		</div>
		
	static Message = class Message extends React.Component {
		static propTypes = {
			message: React.PropTypes.shape({
				type: React.PropTypes.string,
				text: React.PropTypes.string,
			}).isRequired,
		}
		
		render = ()=>
			<div>
				{this.props.message.text}
			</div>
	}
}