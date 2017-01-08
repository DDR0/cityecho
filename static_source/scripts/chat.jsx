/* eslint-env browser */
/* global ce, Promise, google, moment, DOMContentLoadedPromise, loggedIn, loggedInAs, Pikaday, React, ReactDOM */
"use strict";

var unicodeRegex = ''; //DDR 1017-01-01: Set to the regex unicode support flag, if available. Support is bad.
try { unicodeRegex = /./u.test('a') ? 'u' : ''; } catch(e) {}



function sortCriteriaAlphabetical(a,b) {
	a=a||'', b=b||'';
	return (a>=b)-(a<=b);
}



class ChatOverlay extends React.Component {
	static propTypes = {
	}
	
	
	loadSubscribedChats = null;
	loadChatHistory = null;
	newChatMessage = null;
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
			},
			knownSpeakers: {
				//user_id: { name }
			}
		};
		
		ce.socket.on('loadSubscribedChats', this.loadSubscribedChats = chats => this.setState({
			chats: ce.base.mergeArrays(this.state.chats, chats, 'chat_id')
				.sort(ce.base.sortBy('creation_date')),
		}));
		
		ce.socket.on('loadChatHistory', this.loadChatHistory = history => this.setState({
			chatHistories: ce.base.updateMap(
				this.state.chatHistories, 
				history.chat_id, 
				ce.base.mergeArrays(
					this.state.chatHistories[history.chat_id]||[],
					history.messages,
					'message_id' ) ),
			knownSpeakers: ce.base.mergeMaps(
				this.state.knownSpeakers, 
				ce.base.arrayToMap(history.speakers, 'id') ),
		}));
		
		ce.socket.on('newChatMessage', this.newChatMessage = message => this.setState({
			chatHistories: ce.base.updateMap(
				this.state.chatHistories, 
				message.chat_id, 
				ce.base.mergeArrays(
					this.state.chatHistories[message.chat_id]||[],
					[message],
					'message_id' ) ),
		}));
	}
	
	componentWillUnmount() {
		ce.socket.off('loadSubscribedChats', this.loadSubscribedChats);
		ce.socket.off('loadChatHistory', this.loadChatHistory);
		ce.socket.off('newChatMessage', this.newChatMessage);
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
					knownSpeakers={this.state.knownSpeakers}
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
				|| sortCriteriaAlphabetical(this.lastChatMessage(b.chat.chat_id).creation_date, this.lastChatMessage(a.chat.chat_id).creation_date)
				|| sortCriteriaAlphabetical(a.chat.topic, b.chat.topic) );
		
		return <div className="allChats">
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
		knownSpeakers: React.PropTypes.objectOf(
			React.PropTypes.shape({
				name: React.PropTypes.string.isRequired,
			}).isRequired
		).isRequired,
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
	componentDidMount() {
		this.historyPane.scrollTop = this.historyPane.scrollHeight;
	}
	componentWillUpdate() {
		this.shouldScrollBottom = Math.abs(this.historyPane.scrollTop + this.historyPane.offsetHeight - this.historyPane.scrollHeight) < 10;
	}
	componentDidUpdate() {
		if (this.shouldScrollBottom) {
			this.historyPane.scrollTop = this.historyPane.scrollHeight; }
	}
	
	
	render = ()=>
		<div className="activeChat" style={{backgroundColor:'#'+this.props.chat.colour}} >
			<div className="header" >
				<h2>{this.props.chat.topic}</h2>
				<button onClick={this.props.deactivateChat}>×</button>
			</div>
			<div className="history" ref={h=>this.historyPane=h}>
				{this.props.history
					? this.props.history
						// .sort((a,b) =>
						//    sortCriteriaAlphabetical(a.creation_date, b.creation_date)
						// || sortCriteriaAlphabetical(a.text, b.text) )
						.map(message =>
							<ChatWindow.Message 
								key={message.message_id}
								message={message}
								knownSpeakers={this.props.knownSpeakers} /> )
					: <ChatWindow.Message message={{
						type: 'temporary',
						text: '',
					}} />
				}
			</div>
			<div className="compose">
				<span className="feedback" />
				<textarea 
					className={(
						( (this.props.draft.slice(0,1)==='/' || this.props.draft.length>2 && this.props.draft.slice(0,1)==='*' && this.props.draft.slice(-1)==='*')
							? ' hasCommand' : '' ) +
						( this.props.draft.indexOf('\n')+1
							? ' hasMultilines' : '' )
					).trim()}
					value={this.props.draft} 
					onChange={this.props.setDraft} 
					onKeyDown={this.props.publishDraft} />
			</div>
		</div>
		
	static Message = class Message extends React.Component {
		static propTypes = {
			message: React.PropTypes.shape({
				type: React.PropTypes.string.isRequired,
				text: React.PropTypes.string.isRequired,
				user_id: React.PropTypes.string, //null if system message
			}).isRequired,
			knownSpeakers: ChatWindow.propTypes.knownSpeakers,
		}
		
		render = ()=>
			//"is" technically is suppose to define a custom element (ie., id="button" or something), but it has the side-effect of allowing us to set non-dom properties on a dom element. (In this case, for a CSS selector.) React allows custom elements, but it can't know enough to check their properties so it doesn't when it sees the property. Of course, this disables *all* property checking, so it's not a good thing to use heavily.
			<div is 
				msgType={this.props.message.type}
				isOwnMessage={ce.auth.loggedInAs(this.props.message.user_id)?'':null} >
				{(this.props.knownSpeakers[this.props.message.user_id]||{name:'Unknown'}).name}
				: {this.props.message.text}
			</div>
	}
}




DOMContentLoadedPromise.then(setUpChatOverlay);
document.addEventListener('ceGeneralUpdate', setUpChatOverlay);
function joinChat() { ce.socket.emit('subscribe', { group:'chat' }); }
function setUpChatOverlay() {
	var anchor = document.querySelector('#quick-chat');
	if(!anchor) { 
		anchor = document.createElement('div');
		anchor.setAttribute('id', 'quick-chat'); //#quick-chat
		document.body.appendChild(anchor);
	}
	
	if(!loggedIn()) { //can't chat if not logged in
		return ReactDOM.render(<div/>, anchor); }
	
	
	joinChat(), 
	ce.socket.off('connect', joinChat);
	ce.socket.on ('connect', joinChat);
	
	
	ReactDOM.render(<ChatOverlay/>, anchor);
}