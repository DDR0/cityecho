/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";

var unicodeRegex = ''; //DDR 1017-01-01: Set to the regex unicode support flag, if available. Support is bad.
try { unicodeRegex = /./u.test('a') ? 'u' : ''; } catch(e) {}

DOMContentLoadedPromise.then( () => {
	if(!loggedIn()) { return; } //can't chat if not logged in
	
	var joinChat = () => ce.socket.emit('subscribe', { group:'chat' });
	joinChat(), ce.socket.on('connect', joinChat);
	
	var anchor = document.createElement('div');
	anchor.setAttribute('id', 'quick-chat'); //#quick-chat
	document.body.appendChild(anchor);
	ReactDOM.render(<ChatOverlay/>, anchor);
});



function sortCriteriaAlphabetical(a,b) {
	a=a||'', b=b||'';
	return (a>=b)-(a<=b);
}



class ChatOverlay extends React.Component {
	static propTypes = {
	}
	
	constructor(props) {
		super(props);
		this.state = { 
			chats: [],
			activatedChats: [],
			chatHistories: {
				//chat_id: [messages],
			},
			chatDrafts: {
				//chat_id: [str draft],
			}
		};
		
		ce.socket.on('loadSubscribedChats', chats => this.setState({
			activatedChats: ["28r537gei7ntny4esxuv", "9jkufp3q65di56uxzm0o"],
			chats: ce.base.mergeArrays(this.state.chats, chats, 'chat_id')
				.sort(ce.base.sortBy('creation_date')),
		}));
		
		ce.socket.on('loadChatHistory', history => this.setState({
			chatHistories: ce.base.updateMap(
				this.state.chatHistories, 
				history.chat_id, 
				ce.base.mergeArrays(
					this.state.chatHistories[history.chat_id]||[],
					history.messages,
					'message_id' ) ),
		}));
		
		ce.socket.on('newChatMessage', message => this.setState({
			chatHistories: ce.base.updateMap(
				this.state.chatHistories, 
				message.chat_id, 
				ce.base.mergeArrays(
					this.state.chatHistories[message.chat_id]||[],
					[message],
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
		})
	setDraft = (id, event) =>
		this.setState(ce.base.updateMap(this.state.chatDrafts, id, event.target.value))
	
	publishDraft = (id, event) => {
		if(event.keyCode === 13 && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey) {
			event.preventDefault();
			if(!(this.state.chatDrafts[id]||'').trim()) { return; }
			
			ce.socket.emit('publishChat', {
				chat_id: id,
				msg: this.state.chatDrafts[id],
			});
			
			this.setState(ce.base.updateMap(this.state.chatDrafts, id, ''));
		}
	}
	
	render = () => this.state.chats[0]
		? <div>
			{this.state.activatedChats.slice(0,2).map((chat_id) => 
				<ChatWindow 
					key={chat_id}
					history={this.state.chatHistories[chat_id]} 
					chat={this.state.chats.find(chats => chats.chat_id === chat_id)}
					deactivateChat={this.deactivateChat.bind(0,chat_id)}
					draft={this.state.chatDrafts[chat_id]||''}
					setDraft={this.setDraft.bind(this, chat_id)}
					publishDraft={this.publishDraft.bind(this, chat_id)} />
			).reverse()}
			<AllChats 
				chats={this.state.chats}
				activateChat={this.activateChat}
				chatHistories={this.state.chatHistories} />
		</div>
		: null
}



class AllChats extends React.Component {
	static propTypes = {
		chats: React.PropTypes.array.isRequired,
		activateChat: React.PropTypes.func.isRequired,
		chatHistories: React.PropTypes.object.isRequired,
	}
	
	constructor(props) {
		super(props);
		this.state = {
			searchString: "",
		};
	}
	
	matchChatWith = needle => chat => {
		var regexNeedle; //If we can't interpret it as regex, just escape everything so it works like a plain text search.
		try {
			regexNeedle = new RegExp(needle, 'gi'+unicodeRegex);
		} catch(e) {
			regexNeedle = new RegExp(needle.replace(/(.)/g, '\\$0'), 'gi'+unicodeRegex);
		}
		
		var matchRegions = []; //Find all the matches in the string.
		var inMessage = false;
		function findAllMatches(str) {
			var match;
			var iter = 0;
			do {
				iter++; //don't iterate to death on 0-length matches, eg., ^ or .
				match = regexNeedle.exec(str);
				match && matchRegions.push(match);
			} while (match && iter < 5);
		}
		findAllMatches(chat.topic);
		if(!matchRegions[0]) {
			inMessage = true;
			findAllMatches(this.lastChatMessage(chat.chat_id).text);
		}
		
		return { //ranking, 0 = "doesn't match". Lower rankings are worse. Rankings are negative, usually in the neighbourhood of -1.5 to -10, though they can be arbitrarily large.
			score: !needle ? -1 : ce.dump(matchRegions.length && -matchRegions[0][0].length - 1 - 1 / (matchRegions[0].index+2)),
			chat: chat,
			matchingMessage: this.lastChatMessage(chat.chat_id), //we don't search lines yet.
			matchRegions: matchRegions
				.filter(region => region[0][0]) //get rid of empty matches
				.map(region => 
					({ start: region.index, end:region.index+region[0].length }) ),
			inMessage:inMessage,
		};
	}
		
	lastChatMessage = chat_id =>
		(this.props.chatHistories[chat_id]||[{}]).slice(-1)[0]
	
	render = ()=>{
		var searchedChats = this.props.chats
			.map(this.matchChatWith(this.state.searchString))
			.filter(ranking=>ranking.score)
			.sort((a,b) => //Sort by search rank, then by last chat message date, then by chat topic.
				   a.score - b.score
				|| sortCriteriaAlphabetical(this.lastChatMessage(b.chat.chat_id).modification_date || this.lastChatMessage(b.chat.chat_id).creation_date, this.lastChatMessage(a.chat.chat_id).modification_date || this.lastChatMessage(a.chat.chat_id).creation_date)
				|| sortCriteriaAlphabetical(a.chat.topic, b.chat.topic) );
		
		return <div>
			<div>
				{searchedChats[0]
					? searchedChats.map(ranking =>
						<AllChats.Chat 
							key={ranking.chat.chat_id} 
							ranking={ranking} 
							activateChat={this.props.activateChat.bind(0,ranking.chat.chat_id)} />
					)
					: <div className="noResults" style={{backgroundColor:'white'}}>No matches.</div>
				}
			</div>
			<div className="search">
				<input 
					value={this.state.searchString} 
					placeholder="search titles"
					onChange={event => this.setState({searchString: event.target.value})} />
			</div>
		</div>;
	}
	
	static Chat = class Chat extends React.Component {
		static propTypes = {
			ranking: React.PropTypes.object.isRequired,
			activateChat: React.PropTypes.func.isRequired,
		}
		
		highlightMatches = (str, matchRegions) => {
			var out = [];
			var lastMatchEnd = 0;
			matchRegions.forEach((region, i) => {
				out.push(str.slice(lastMatchEnd, region.start));
				out.push(<strong key={i + '-' + str.slice(region.start, region.end)}>{str.slice(region.start, region.end)}</strong>);
				lastMatchEnd = region.end;
			});
			out.push(matchRegions[0] 
				? str.slice(matchRegions.slice(-1)[0].end)
				: str );
			return <div>{out}</div>;
		}
		
		render = ()=>
			<div
				className="chat"
				style={{backgroundColor:'#'+this.props.ranking.chat.colour}} 
				onClick={this.props.activateChat}
			>
				{this.props.ranking.inMessage
					? <div>{this.props.ranking.chat.topic}</div>
					: this.highlightMatches(this.props.ranking.chat.topic, this.props.ranking.matchRegions)}
				{this.props.ranking.inMessage
					? this.highlightMatches(this.props.ranking.matchingMessage.text||'', this.props.ranking.matchRegions)
					: <div>{this.props.ranking.matchingMessage.text}</div>}
			</div>
	}
}



class ChatWindow extends React.Component {
	static propTypes = {
		history: React.PropTypes.array,
		chat: React.PropTypes.object.isRequired,
		deactivateChat: React.PropTypes.func.isRequired,
		draft: React.PropTypes.string.isRequired,
		setDraft:  React.PropTypes.func.isRequired,
		publishDraft:  React.PropTypes.func.isRequired,
	}
	
	constructor(props) {
		super(props);
	}
	
	
	//From http://blog.vjeux.com/2013/javascript/scroll-position-with-react.html
	historyPane = null;
	shouldScrollBottom = true;
	componentWillUpdate() {
		this.shouldScrollBottom = Math.abs(this.historyPane.scrollTop + this.historyPane.offsetHeight - this.historyPane.scrollHeight) < 10;
	}
	componentDidUpdate() {
		if (this.shouldScrollBottom) {
			this.historyPane.scrollTop = this.historyPane.scrollHeight; }
	}
	
	
	render = ()=>
		<div className="activeChat" style={{backgroundColor:'#'+this.props.chat.colour}} >{/*"is" technically is suppose to define a custom element (ie., id="button" or something), but it has the side-effect of allowing us to set non-dom properties on a dom element. (In this case, for a CSS selector.) React allows custom elements, but it can't know enough to check their properties so it doesn't when it sees the property. Of course, this disables *all* property checking, so it's not a good thing to use heavily.*/}
			<div className="header" >
				<h2>{this.props.chat.topic}</h2>
				<button onClick={this.props.deactivateChat}>×</button>
			</div>
			<div className="history" ref={h=>this.historyPane=h}>
				{this.props.history
					? this.props.history
						.sort((a,b) =>
						   sortCriteriaAlphabetical(a.modification_date || a.creation_date, b.modification_date || b.creation_date)
						|| sortCriteriaAlphabetical(a.text, b.text) )
						.map(message =>
							<ChatWindow.Message 
								key={message.message_id}
								message={message} /> )
					: <ChatWindow.Message message={{
						type: 'temporary',
						text: 'recollecting…',
					}} />
				}
			</div>
			<div className="compose">
				<span className="feedback" />
				<textarea 
					style={(this.props.draft.slice(0,1)==='/' || this.props.draft.length>2 && this.props.draft.slice(0,1)==='*' && this.props.draft.slice(-1)==='*')
							? { fontStyle:'italic' }
							: {} }
					value={this.props.draft} 
					onChange={this.props.setDraft} 
					onKeyDown={this.props.publishDraft} />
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